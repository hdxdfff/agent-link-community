"""Run entirely offline. Empty or conflicting evidence must never count."""
from __future__ import annotations

import copy
from concurrent.futures import ThreadPoolExecutor
import io
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import tempfile
import unittest
from contextlib import redirect_stdout, redirect_stderr, closing
from unittest.mock import patch

from agentlink_messenger import (
    Rejected, operator_sample, record_operator_trial, review_operator_offers,
    verify_operator_receipt, verify_operator_records,
)
from agentlink_messenger.__main__ import main

BASE = Path(__file__).resolve().parents[2]
STD = (BASE / "pilot" / "sample.json").read_bytes()
BOOK = (BASE / "pilot" / "appointment.json").read_bytes()


def encode(doc):
    return json.dumps(doc, separators=(",", ":")).encode() + b"\n"


def separate(archive):
    doc = json.loads(archive)
    return [encode(dict(bundle=doc["bundle"], closed=c)) for c in doc["closures"]]


def packets(x):
    if type(x) is dict:
        if set(x) == {"p", "sig"}:
            yield x
        else:
            for y in x.values():
                yield from packets(y)
    if type(x) is list:
        for y in x:
            yield from packets(y)


class Operators(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name)
        self.db = self.path / "ledger.sqlite"
        self.code = operator_sample().code
        self.scheduled = operator_sample(appointment=True).code

    def test_historical_examples_and_roles(self):
        for raw, code, count, expected in [(STD, self.code, 16, "dfb8cdff6fb6"),
                                            (BOOK, self.scheduled, 17, "426c4a997c49")]:
            original = verify_operator_receipt(raw, expected_code=code)
            self.assertEqual((original.summary[:12], original.signatures, original.closures), (expected, count, 2))
            self.assertTrue(original.same_namespace)
            self.assertFalse(original.independent_operator_confirmed or original.work_authorized)
            self.assertEqual(original, verify_operator_records(*reversed(separate(raw)), expected_code=code))
            offers = [encode(x) for x in json.loads(raw)["bundle"]["offers"]]
            review = review_operator_offers(*offers)
            self.assertFalse(review.work_authorized)
            self.assertEqual(review, review_operator_offers(*reversed(offers)))
            self.assertEqual(review.code, code)
            self.assertEqual(review.host is None, count == 16)
            with self.assertRaises(Rejected):
                review_operator_offers(offers[0], offers[0])

    def test_every_modified_signature_is_rejected(self):
        for data, code, count in [(STD, self.code, 16), (BOOK, self.scheduled, 17)]:
            doc = json.loads(data)
            values = list(packets(doc))
            self.assertEqual(len(values), count)
            for entry in values:
                sig = entry["sig"]
                entry["sig"] = ("A" if sig[0] != "A" else "B") + sig[1:]
                with self.assertRaises(Rejected):
                    verify_operator_receipt(encode(doc), expected_code=code)
                entry["sig"] = sig

    def test_wrong_code_substituted_bundle_duplicate_closure_and_mixed_trials(self):
        a, b = separate(STD)
        c, _ = separate(BOOK)
        f = json.loads(a)
        f["bundle"]["legs"].reverse()
        for first, second, code in [(a, b, ""), (a, b, "0"*64), (a, b, self.scheduled),
                                    (a, a, self.code), (a, c, self.code), (a, encode(f), self.code)]:
            with self.assertRaises(Rejected):
                record_operator_trial(self.db, first, second, expected_code=code)
        self.assertFalse(self.db.exists())

    def test_outer_limits_and_strict_types(self):
        data = encode(json.loads(STD))
        for bad in [b"", b" "*64000 + data, data[:-3], b"[" * 4096, b"\x80",
                    data.replace(b'"side":0', b'"side":false', 1),
                    data.replace(b'"side":0', b'"side":-0', 1),
                    data.replace(b'"side":0', b'"side":0.0', 1),
                    data.replace(b'"side":0', b'"side":0,"side":0', 1),
                    b'{"extra":0,' + data[1:]]:
            self.assertNotEqual(bad, data)
            with self.assertRaises(Rejected):
                verify_operator_receipt(bad, expected_code=self.code)
        pretty = json.dumps(json.loads(data), indent=2).replace("\n", "\r\n").encode()
        self.assertEqual(verify_operator_receipt(pretty, expected_code=self.code), operator_sample())

    def test_incomplete_and_out_of_order_appointments(self):
        original = json.loads(BOOK)
        for op in ["slot", "reverse", "permit", "approval", "closure"]:
            doc = copy.deepcopy(original)
            b = doc["bundle"]
            if op == "slot":
                for v in b["votes"]:
                    v.pop("slot", None)
            elif op == "reverse":
                b["offers"].reverse()
            elif op == "permit":
                b["votes"][0] = json.loads(STD)["bundle"]["votes"][0]
            elif op == "approval":
                b["votes"].pop()
            else:
                doc["closures"][0]["p"]["state"] = "closed"
            with self.assertRaises(Rejected):
                verify_operator_receipt(encode(doc), expected_code=self.scheduled)

    def test_malformed_nested_objects_have_a_uniform_rejection(self):
        for path in ["votes.0", "votes.1.job", "votes.1.job.p", "legs.1.answer.p",
                     "offers.0.binding.p", "offers.1.card", "offers.1.card.p.origin"]:
            for value in [1, None, [], "invalid", {}]:
                doc = json.loads(BOOK)
                curr = doc["bundle"]
                parts = [int(n) if n.isdigit() else n for n in path.split(".")]
                for k in parts[:-1]:
                    curr = curr[k]
                curr[parts[-1]] = value
                with self.assertRaises(Rejected):
                    verify_operator_receipt(encode(doc), expected_code=self.scheduled)

    @unittest.skipUnless(shutil.which("node"), "Node.js required for cross-implementation fixtures")
    def test_fresh_js_roles_expiry_and_legitimate_signatures_with_wrong_semantics(self):
        proc = subprocess.run(["node", str(Path(__file__).with_name("operator_fixture.mjs"))],
                              capture_output=True, timeout=30, check=True)
        cases = json.loads(proc.stdout)
        self.assertEqual(len(cases), 8)
        for i, packet in enumerate(cases):
            code = packet["code"]
            if i >= 3:
                with self.assertRaises(Rejected):
                    record_operator_trial(self.db, encode(packet), expected_code=code)
                continue
            result = verify_operator_records(*separate(encode(packet)), expected_code=code)
            self.assertFalse(result.same_namespace)
            self.assertFalse(result.independent_operator_confirmed)
            self.assertEqual(result.signatures, 16 if i == 0 else 17)
        self.assertFalse(self.db.exists())

    def test_parallel_import_records_exactly_one_and_no_raw_addresses(self):
        a, b = separate(STD)
        def run(i):
            return (record_operator_trial(self.db, b, a, expected_code=self.code) if i % 2 == 0
                    else record_operator_trial(self.db, STD, expected_code=self.code))
        with ThreadPoolExecutor(max_workers=6) as pool:
            out = list(pool.map(run, range(16)))
        self.assertEqual(sum(r.new for r in out), 1)
        self.assertEqual(len(set(r.first_seen for r in out)), 1)
        self.assertTrue(record_operator_trial(self.db, BOOK, expected_code=self.scheduled).new)
        self.assertFalse(run(0).new)
        with closing(sqlite3.connect(self.db)) as conn:
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM completed").fetchone()[0], 2)
        buf = self.db.read_bytes()
        self.assertNotIn(b"al38:", buf)
        self.assertNotIn(b".workers.dev", buf)
        if os.name == "posix":
            self.assertEqual(self.db.stat().st_mode & 0o077, 0)

    def test_unrelated_database_and_conflicting_summary_are_untouched(self):
        with closing(sqlite3.connect(self.db)) as conn:
            conn.execute("CREATE TABLE mine(x TEXT)")
        self.db.chmod(0o600)
        before = self.db.read_bytes()
        with self.assertRaises(Rejected):
            record_operator_trial(self.db, STD, expected_code=self.code)
        self.assertEqual(before, self.db.read_bytes())
        other = self.path / "other"
        record_operator_trial(other, STD, expected_code=self.code)
        with closing(sqlite3.connect(other)) as conn:
            conn.execute("UPDATE completed SET summary=?", ("f"*64,))
            conn.commit()
        with self.assertRaises(Rejected):
            record_operator_trial(other, STD, expected_code=self.code)

    def test_empty_file_an_existing_symlink_and_a_nonledger_are_never_replaced(self):
        other = self.path / "blank"
        other.touch(mode=0o600)
        with self.assertRaises(Rejected):
            record_operator_trial(other, STD, expected_code=self.code)
        self.assertEqual(other.read_bytes(), b"")
        self.assertFalse((self.path / "elsewhere").exists())
        with self.assertRaises(Rejected):
            record_operator_trial(self.path, STD, expected_code=self.code)
        if os.name != "posix":
            return
        alias = self.path / "symlink"
        alias.symlink_to(self.path / "elsewhere")
        with self.assertRaises(Rejected):
            record_operator_trial(alias, STD, expected_code=self.code)
        self.assertFalse((self.path / "elsewhere").exists())

    def test_public_examples_bundled_byte_for_byte(self):
        from importlib.resources import files
        root = files("agentlink_messenger")
        self.assertEqual(STD, root.joinpath("operator-sample.json").read_bytes())
        self.assertEqual(BOOK, root.joinpath("operator-appointment.json").read_bytes())

    def test_cli_works_offline_and_default_has_no_writes(self):
        a, b = self.path/"a.json", self.path/"b.json"
        for f, data in zip([a, b], separate(BOOK)):
            f.write_bytes(data)
        def call(*args):
            out, err = io.StringIO(), io.StringIO()
            with redirect_stdout(out), redirect_stderr(err), patch("socket.getaddrinfo", side_effect=AssertionError), \
                    patch("socket.socket", side_effect=AssertionError):
                status = main(list(map(str, args)))
            return status, out.getvalue(), err.getvalue()
        code, out, _ = call("sample-operators")
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(out)["scheduled"]["signatures"], 17)
        cmd = ("verify-operators", b, a, "--code", self.scheduled)
        code, out, _ = call(*cmd)
        self.assertEqual(code, 0)
        self.assertNotIn("counted", json.loads(out))
        self.assertEqual(len(list(self.path.iterdir())), 2)
        for new in (True, False):
            code, out, _ = call(*cmd, "--ledger", self.db)
            self.assertEqual(code, 0)
            self.assertIs(json.loads(out)["inserted"], new)
            self.assertFalse(json.loads(out)["counted"])
            self.assertTrue(json.loads(out)["published_sample"])
        bad = self.path / "bad"
        bad.write_bytes(b'{"TEST-PERSONAL-DATA":1}')
        code, out, err = call("verify-operators", bad, "--code", self.code)
        self.assertNotEqual(code, 0)
        self.assertEqual(out, "")
        self.assertNotIn("TEST-PERSONAL-DATA", err)
        for path, offer in zip([a, b], json.loads(BOOK)["bundle"]["offers"]):
            path.write_bytes(encode(offer))
        code, out, _ = call("review-operators", b, a)
        self.assertEqual(code, 0)
        self.assertFalse(json.loads(out)["work_authorized"])

    def test_reservation_signature_never_grants_permission(self):
        from agentlink_messenger import inspect_operator_slot
        receipt = json.loads(BOOK)["bundle"]
        offers = list(map(encode, receipt["offers"]))
        host = review_operator_offers(*offers).host
        reservation, visitor = receipt["votes"][host], receipt["votes"][1-host]
        invitation = {"reservation": reservation, "slot": visitor["slot"]}
        event = inspect_operator_slot(*offers, encode(invitation), expected_code=self.scheduled)
        self.assertFalse(event.work_authorized or event.live_status_checked)
        self.assertEqual(event.until, reservation["owner"]["p"]["until"])
        with self.assertRaises(Rejected):
            inspect_operator_slot(*offers, encode(invitation), expected_code=self.code)
        for name in ["owner", "job"]:
            changed = copy.deepcopy(invitation)
            changed["reservation"][name] = visitor[name]
            with self.assertRaises(Rejected):
                inspect_operator_slot(*offers, encode(changed), expected_code=self.scheduled)

    @unittest.skipUnless(shutil.which("node"), "fresh synthetic signatures require Node")
    def test_two_signed_stops_do_not_reinstate_a_slot_or_claim_completion(self):
        from agentlink_messenger import inspect_operator_slot, verify_operator_stops
        proc = subprocess.run(["node", str(Path(__file__).with_name("operator_fixture.mjs")), "stops"],
                               capture_output=True, timeout=30, check=True)
        for case in json.loads(proc.stdout):
            code = case["code"]
            offers = list(map(encode, case["offers"]))
            left, right = map(encode, case["good"])
            slot = inspect_operator_slot(*offers, encode(case["invitation"]), expected_code=code)
            self.assertFalse(slot.work_authorized)
            one = verify_operator_stops(*offers, left, expected_code=code)
            self.assertFalse(one.both_stopped)
            two = verify_operator_stops(*offers, right, left, expected_code=code)
            self.assertTrue(two.both_stopped)
            self.assertFalse(two.work_authorized)
            self.assertEqual([s.state for s in two.stops], ["closed", "expired"])
            for bad in [*map(encode, case["invalid"]), encode(case["invitation"])]:
                with self.assertRaises(Rejected):
                    verify_operator_stops(*offers, bad, expected_code=code)
            with self.assertRaises(Rejected):
                verify_operator_stops(*offers, right, right, expected_code=code)
            self.assertFalse(self.db.exists())
