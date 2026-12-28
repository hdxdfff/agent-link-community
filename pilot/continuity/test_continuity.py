"""Local pilot DOs, real Choice verifier and contact handlers. Fresh test keys only."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path[:0] = [str(HERE), str(ROOT/"first52"/"choice"), str(ROOT/"python"/"tests")]
from agentlink_messenger._wire import Rejected
import test_comparison as histories
import check as c
import evidence as e


@unittest.skipUnless(shutil.which("node"), "Node runs both offline fixtures")
class Comparison(unittest.TestCase):
    def setUp(self):
        self.b = b = histories.Bilateral()
        self.addCleanup(b.doCleanups)
        b.setUp()
        self.rooms = b.two_rooms(gap="gap" in self._testMethodName)
        self.started = b.case.js(op="count")
        self.a, self.z, self.code = self.appointment()
        self.mapping = {self.a: 0, self.z: 1}

    def appointment(self, same=False, swap=False):
        proc = subprocess.Popen(["node", "--no-warnings", str(HERE/"fixture.mjs"),
                                 "same" if same else "separate", "swap" if swap else "normal"],
                                stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        def dispose():
            proc.stdin.close()
            proc.stdout.close()
            self.assertEqual(proc.wait(timeout=15), 0)
        self.addCleanup(dispose)
        result = json.loads(proc.stdout.readline())
        return Path(result["a"]), Path(result["b"]), result["code"]

    def tearDown(self):
        self.assertEqual(self.b.case.js(op="count"), self.started)

    def view(self, root):
        now = int(time.time())
        i = self.mapping[root]
        trial = e.appointment(root, self.code, now)
        return e.selection(trial, self.b.home[i], self.b.person[i], self.b.pin[i], self.rooms[i], now)

    def step(self, op, root, line=None, ok=True, **kwargs):
        self.output = []
        with c.trial_lock(root):
            return c.run(op, root, self.code, self.b.person[self.mapping[root]],
                         kwargs.pop("selected", lambda: self.view(root)), read=lambda _: line,
                         consent=kwargs.pop("consent", lambda action,s:ok), show=self.output.append, **kwargs)

    def share(self, root):
        self.step("show", root)
        line, = self.output
        self.assertEqual(len(line), 191)
        return line

    def complete(self):
        self.assertEqual(self.view(self.a).binding, self.view(self.z).binding)
        self.assertEqual(self.step("start", self.a)["comparisonSignatures"], 2)
        first = self.share(self.a)
        self.assertEqual(self.step("reply", self.z, first)["comparisonSignatures"], 4)
        last = self.share(self.z)
        self.assertEqual(self.step("finish", self.a, last)["phase"], "both-signed")
        self.assertEqual((self.a/e.PAIR).read_bytes(), (self.z/e.PAIR).read_bytes())
        self.assertEqual(self.step("finish", self.a, last), self.step("status", self.z) | {"side": "A"})
        return first, last

    def test_shares_both_pairs_of_signatures_without_reopening_permissions(self):
        self.complete()
        for root in self.mapping:
            x = self.step("status", root)
            self.assertTrue(x["sameContactKeys"] and x["adjacentGrants"])
            self.assertEqual(x["hostRole"], "requester")
            self.assertFalse(any(x[k] for k in ("currentGrantChecked", "independentOperatorsVerified",
                "humanReviewVerified", "modelVerified", "directoryEnrollment", "modelCalls",
                "networkRequests", "workAuthorized", "publicationAuthorized")))
            self.assertEqual((x["trialSignatures"], x["operatorReviews"], x["sessions"]), (17, 2, 2))

    def test_gap_and_reversed_local_mapping_are_explicit(self):
        self.mapping = {self.a: 1, self.z: 0}
        self.complete()
        out = self.step("status", self.z)
        self.assertFalse(out["adjacentGrants"])
        self.assertEqual(out["hostRole"], "responder")

    def test_drop_output_reopen_and_only_recover_the_original_attestation(self):
        self.step("start", self.a)
        first = self.share(self.a)
        with self.assertRaises(Rejected):
            self.step("start", self.a)
        with patch.object(e, "countersign", side_effect=AssertionError):
            self.assertEqual(self.share(self.a), first)
            self.assertEqual(self.step("status", self.a)["phase"], "started")
        self.step("reply", self.z, first)
        last = self.share(self.z)
        with self.assertRaises(Rejected):
            self.step("reply", self.z, first)
        with patch.object(e, "countersign", side_effect=AssertionError):
            self.assertEqual(self.share(self.z), last)
            self.step("finish", self.a, last)
            self.step("finish", self.a, last)

    def test_decline_and_role_confusion_cannot_sign(self):
        with patch.object(e, "countersign", side_effect=AssertionError):
            self.assertTrue(self.step("start", self.a, ok=False)["declined"])
            self.assertTrue(self.step("stop", self.z, ok=False)["declined"])
            for op, root in (("start", self.z), ("reply", self.a), ("show", self.z),
                             ("finish", self.a), ("finish", self.z), ("other", self.a)):
                with self.subTest(op=op), self.assertRaises(Rejected):
                    self.step(op, root)
            self.assertFalse(any((root/name).exists() for root in self.mapping
                                 for name in (e.FIRST, e.PAIR, e.STOP)))

    def test_local_stop_blocks_even_a_valid_late_reply_and_show(self):
        self.step("start", self.a)
        first = self.share(self.a)
        self.step("reply", self.z, first)
        last = self.share(self.z)
        self.assertEqual(self.step("stop", self.a)["phase"], "stopped")
        for op in ("finish", "show", "start", "reply", "stop"):
            with self.subTest(op=op), self.assertRaises(Rejected):
                self.step(op, self.a, last)
        self.assertFalse((self.a/e.PAIR).exists())
        self.assertEqual(self.step("status", self.z)["phase"], "both-signed")

    def test_tamper_each_signature_and_splice_roles(self):
        first, last = self.complete()
        s = self.view(self.a)
        for item, prior in ((first,None), (last,first)):
            parts = item.split(".")
            for i in range(5):
                f = parts[i]
                bad = parts.copy()
                bad[i] = ("C" if f[0] == "B" else "B")+f[1:] if i != 2 else str(int(f)+1)
                with self.subTest(i=i, role=parts[1]), self.assertRaises(Rejected):
                    e.check_line(s, ".".join(bad), prior, int(time.time())+2)
        for wrong in (last, first+" ", first+"\n", "", None, first[:-1], "A"*500):
            with self.assertRaises(Rejected):
                e.check_line(s, wrong, None, int(time.time()))
        with self.assertRaises(Rejected):
            e.check_line(s, last, last, int(time.time()))
        with self.assertRaises(Rejected):
            self.step("finish", self.a, first)

    def test_a_valid_line_cannot_move_to_another_signed_appointment(self):
        self.step("start", self.a)
        first = self.share(self.a)
        self.a, self.z, self.code = self.appointment(same=True, swap=True)
        self.mapping = {self.a: 0, self.z: 1}
        with patch.object(e, "countersign", side_effect=AssertionError), self.assertRaises(Rejected):
            self.step("reply", self.z, first)
        self.assertFalse((self.z/e.PAIR).exists())
        self.complete()
        x = self.step("status", self.z)
        self.assertTrue(x["sameNamespace"])
        self.assertFalse(x["independentOperatorsVerified"])

    def test_wrong_sessions_omissions_and_order_are_rejected_by_both_sides(self):
        for root, i in self.mapping.items():
            x, y = self.rooms[i]
            for wrong in ([], [x], [x,x], [y,x], [x]*17, [x,self.rooms[1-i][1]]):
                self.rooms[i] = wrong
                with self.assertRaises((Rejected, e.choice.Halt)):
                    self.view(root)
            self.rooms[i] = (x,y)
        self.step("start", self.a)
        first = self.share(self.a)
        self.b.rooms = tuple(r.with_name(r.name+"-3") for r in self.b.rooms)
        self.b.next_turn(3)
        self.b.joint()
        self.started = self.b.case.js(op="count")
        self.rooms[1] = [self.rooms[1][0], self.b.rooms[1]]
        with patch.object(e, "countersign", side_effect=AssertionError), self.assertRaises(Rejected):
            self.step("reply", self.z, first)

    def test_pending_review_wrong_code_or_mismatched_operator_files(self):
        with self.assertRaises(Rejected):
            e.appointment(self.a, "0"*64, int(time.time()))
        for name in ("review-pair.json", "approval.json", "record.json", "closure.json", "offer.json"):
            p = self.a/name
            saved = p.read_bytes()
            try:
                p.write_bytes(b'{"x":1,"x":2}')
                with self.subTest(name=name), self.assertRaises(Rejected):
                    self.view(self.a)
            finally:
                p.write_bytes(saved)
        (self.a/"review-start.json").unlink()
        with self.assertRaises(FileNotFoundError):
            self.view(self.a)

    def test_approval_rechecks_original_evidence_and_races(self):
        p = self.a/"review-pair.json"
        raw = p.read_bytes()
        def alter(*args):
            p.write_bytes(b"{}")
            return True
        with patch.object(e, "countersign", side_effect=AssertionError), self.assertRaises(Rejected):
            self.step("start", self.a, consent=alter)
        p.write_bytes(raw)
        def changed(*args):
            (self.a/e.STOP).write_bytes(b"null")
            return True
        with patch.object(e, "countersign", side_effect=AssertionError), self.assertRaises(Rejected):
            self.step("start", self.a, consent=changed)
        self.assertFalse((self.a/e.FIRST).exists())

    def test_rejected_agent_key_and_wrong_binding_never_produce_a_line(self):
        from dataclasses import replace
        t = self.view(self.a)
        with self.assertRaises(Rejected):
            e.sign(self.a, t, self.code, self.b.person[1], None, int(time.time()))
        for changed in (replace(t, history="b"*64), replace(t, binding="4"*64)):
            with self.assertRaises(subprocess.CalledProcessError):
                e.sign(self.a, changed, self.code, self.b.person[0], None, int(time.time()))
        self.assertFalse((self.a/e.FIRST).exists())

    def test_expired_signing_and_private_show_do_not_invalidate_historical_verification(self):
        s = self.view(self.a)
        with patch.object(e, "countersign", side_effect=AssertionError), self.assertRaises(Rejected):
            self.step("start", self.a, clock=lambda:s.expires)
        first, last = self.complete()
        clock = lambda: s.expires+9
        old = self.step("status", self.z, clock=clock)
        self.assertEqual(old["phase"], "both-signed")
        self.assertTrue(old["historical"])
        for root in self.mapping:
            with self.assertRaises(Rejected):
                self.step("show", root, clock=clock)
        with self.assertRaises(Rejected):
            e.check_line(s, first, None, int(first.split(".")[2])-31)

    def test_signed_first_expires_before_the_whole_history(self):
        self.step("start", self.a)
        first = self.share(self.a)
        too_late = lambda:int(first.split(".")[2])+86400
        with patch.object(e, "countersign", side_effect=AssertionError), self.assertRaises(Rejected):
            self.step("reply", self.z, first, clock=too_late)
        self.assertEqual(self.step("status", self.a, clock=too_late)["phase"], "window-closed")

    def test_exclusive_lock_link_substitution_and_unreadable_operator_key(self):
        import sqlite3
        with c.trial_lock(self.a), self.assertRaises(sqlite3.OperationalError):
            self.step("status", self.a)
        self.step("start", self.a)
        original = self.a/e.FIRST
        joined = self.a/"more"
        os.link(original, joined)
        with self.assertRaises(e.choice.Halt):
            self.step("status", self.a)
        joined.unlink()
        # Removing a *test* key must not prevent readback, and the other
        # operator must not sign a reply without their own original key.
        (self.a.parent/"operator.key").unlink()
        first = self.share(self.a)
        (self.z.parent/"operator.key").unlink()
        with self.assertRaises(subprocess.CalledProcessError):
            self.step("reply", self.z, first)

    def test_changed_approval_cannot_replace_existing_files(self):
        target = self.a/e.FIRST
        deliver = e.choice.deliver
        def race(path, value):
            self.assertEqual(path, target)
            deliver(path, {"invalid":"preserve"})
            deliver(path, value)
        with patch.object(e.choice, "deliver", side_effect=race), self.assertRaises(FileExistsError):
            self.step("start", self.a)
        self.assertEqual(json.loads(target.read_bytes()), {"invalid":"preserve"})
        with self.assertRaises(Rejected):
            self.step("show", self.a)


class Arguments(unittest.TestCase):
    def test_hidden_values_are_not_accepted_as_arguments_or_from_stdin_pipes(self):
        for args in (["start", "op", "me", "one"],
                     ["reply", "op", "me", "one", "two", "--code", "private"],
                     ["sign", "op", "me", "one", "two"]):
            with self.assertRaises(SystemExit) as exc:
                c.main(args)
            self.assertNotIn("private", str(exc.exception))
        with patch.object(sys.stdin, "isatty", return_value=False), \
             patch("getpass.getpass", side_effect=AssertionError), self.assertRaises(Rejected):
            c.hidden("test")

    def test_a_mismatched_peer_comparison_cannot_reach_signing_prompt(self):
        from types import SimpleNamespace
        with patch.object(c, "hidden", return_value="a"*64), patch("builtins.input", side_effect=AssertionError):
            with self.assertRaises(Rejected):
                c.confirm("start", SimpleNamespace(binding="b"*64))


class Archive(unittest.TestCase):
    def test_build_twice_and_verify_exact_offline_payload(self):
        from hashlib import sha256
        from io import BytesIO
        from zipfile import ZipFile, ZIP_STORED
        import pack
        data = pack.assemble()
        self.assertEqual(data, pack.assemble())
        with ZipFile(BytesIO(data)) as z:
            entries = z.namelist()
            self.assertEqual(len(set(entries)), len(entries))
            self.assertTrue(all(n.startswith(pack.NAME + "/") and ".." not in n for n in entries))
            self.assertTrue(all(i.compress_type == ZIP_STORED for i in z.infolist()))
            local = {n.partition("/")[2]:z.read(n) for n in entries}
            manifest = local.pop("CONTENTS.sha256").decode()
            self.assertEqual(set(local), set(pack.FILES) | {"README.md"})
            self.assertEqual(len(local), 14)
            self.assertEqual(manifest, "".join(sha256(local[k]).hexdigest()+"  "+k+"\n" for k in sorted(local)))
            for k,v in local.items():
                self.assertNotIn(b"\r", v)
                self.assertEqual(v, (HERE / k if k == "README.md" else ROOT / k).read_text(encoding="utf-8").encode())

    def test_runtime_never_starts_from_a_relative_search_directory(self):
        with patch.object(e.os, "get_exec_path", return_value=[".", "arbitrary", ""]):
            with self.assertRaises(Rejected):
                e.runtime(HERE)
