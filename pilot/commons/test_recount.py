"""Local tests for recount.py. Uses synthetic values only."""

import json
import os
import runpy
import subprocess
import sys
import tempfile
import unittest
from hashlib import sha256
from pathlib import Path

PROGRAM = Path(__file__).resolve().with_name("recount.py")
RECOUNT = runpy.run_path(str(PROGRAM))["recount"]
ROUND = "010100020100aabb"
EVENTS = ["delivered A", "delivered B", "delivered C", "delivered C", "read A", "read B"]
TEXT = '{"delivered":3,"duplicates":1,"read":2,"round":"010100020100aabb"}'
PIN = "f43a919707f20ad6c672928b93200d72e2a3e1793192142427ce343e8c4d30b4"


def wire(obj):
    return json.dumps(obj, separators=(",", ":")).encode()


def check(events=EVENTS, text=TEXT, pin=PIN, round_id=ROUND):
    return RECOUNT(wire({"round": round_id, "events": events}), wire({"result_text": text}), pin)


def digest(text):
    return sha256(text.encode()).hexdigest()


class TestRecount(unittest.TestCase):
    def test_example(self):
        self.assertEqual(digest(TEXT), PIN)
        row = check()
        self.assertEqual(row["status"], "matched")
        self.assertTrue(all(row["checks"].values()))
        self.assertFalse(row["receiptAuthenticated"])
        self.assertFalse(row["operatorIndependenceVerified"])

    def test_permutations_and_limits(self):
        # Independent enumeration of every combination of permitted counts.
        total = 0
        for n in (2, 3, 4):
            for r in range(1, n + 1):
                for d in (1, 2, 3):
                    seed = bytes([n - 2, r - 1, d - 1, 255, 135, 254, 0, 0])
                    ids = "ABCD"[:n]
                    seq = list(ids) + [ids[x % n] for x in (255, 135, 254)[:d]]
                    events = ["delivered " + x for x in seq] + ["read " + x for x in ids[:r]]
                    result = {"round": seed.hex(), "read": r, "duplicates": d, "delivered": n}
                    for sorted_names in (True, False):
                        text = json.dumps(result, sort_keys=sorted_names, separators=(",", ":"))
                        row = check(events, text, digest(text), seed.hex())
                        self.assertEqual(row["status"], "matched")
                        total += 1
        self.assertEqual(total, 54)

    def test_different_order_same_counts(self):
        events = list(EVENTS)
        events[1], events[2] = events[2], events[1]
        row = check(events)
        self.assertTrue(row["checks"]["countsMatch"])
        self.assertFalse(row["checks"]["eventsMatchRound"])
        self.assertEqual(row["status"], "mismatch")

    def test_different_duplicate_same_counts(self):
        events = list(EVENTS)
        events[3] = "delivered B"
        row = check(events)
        self.assertTrue(row["checks"]["countsMatch"])
        self.assertFalse(row["checks"]["eventsMatchRound"])

    def test_repeated_reads_and_read_outside_delivery_set(self):
        events = ["delivered A", "delivered A", "read A", "read A", "delivered B", "read C"]
        row = check(events, TEXT.replace(":3", ":2"))
        self.assertEqual(row["counts"], {"delivered": 2, "duplicates": 1, "read": 2})
        self.assertTrue(row["checks"]["countsMatch"])
        self.assertEqual(row["readsWithoutDelivery"], 1)
        self.assertFalse(row["checks"]["eventsMatchRound"])

    def test_wrong_arithmetic_even_with_true_digest(self):
        text = TEXT.replace(":3", ":2")
        row = check(text=text, pin=digest(text))
        self.assertTrue(row["checks"]["resultDigestMatches"])
        self.assertFalse(row["checks"]["countsMatch"])
        self.assertEqual(row["status"], "mismatch")

    def test_same_counts_other_round(self):
        row = check(round_id=ROUND[:-1] + "c")
        self.assertTrue(row["checks"]["eventsMatchRound"])
        self.assertFalse(row["checks"]["roundMatches"])
        self.assertEqual(row["status"], "mismatch")

    def test_wrong_digest(self):
        row = check(pin="0" * 64)
        self.assertTrue(row["checks"]["countsMatch"])
        self.assertFalse(row["checks"]["resultDigestMatches"])
        self.assertEqual(row["status"], "mismatch")

    def test_whitespace_and_order(self):
        for edited in [
            TEXT + "\n",
            TEXT + "\r\n",
            TEXT.replace(":", ": "),
            TEXT.replace('"duplicates":1,"read":2', '"read":2,"duplicates":1'),
        ]:
            row = check(text=edited)
            self.assertTrue(row["checks"]["countsMatch"])
            self.assertFalse(row["checks"]["workerFormatMatches"])
            self.assertFalse(row["checks"]["resultDigestMatches"])
            self.assertEqual(check(text=edited, pin=digest(edited))["status"], "mismatch")

    def test_object_confusion(self):
        for value in [
            "true",
            "false",
            "1.0",
            "1e0",
            "NaN",
            "Infinity",
            '"1"',
            "-1",
            "12",
            "null",
            "[]",
            "{}",
            '1,"duplicates":1',
            '1,"unexpected":1',
        ]:
            with self.subTest(value=value), self.assertRaises(ValueError):
                check(text=TEXT.replace(":1,", ":" + value + ","))
        for event in [
            None,
            ["read A\n"],
            [],
            ["read A"] * 12,
            ["read a"],
            ["sent A"],
            ["delivered AA"],
            [123],
            ["read X"],
        ]:
            with self.assertRaises(ValueError):
                check(events=event)
        for pin in [None, PIN + "\n", PIN.upper(), PIN[:63]]:
            with self.assertRaises(ValueError):
                check(pin=pin)

    def test_duplicate_or_extra_wrapper_fields(self):
        t = wire({"round": ROUND, "events": EVENTS})
        r = wire({"result_text": TEXT})
        for trace, reply in [
            (t[:-1] + b',"events":[]}', r),
            (t, r[:-1] + b',"result_text":""}'),
            (t, r[:-1] + b',"extra":null}'),
            (t + b"\xef", r),
            (t, wire({"result_text": " " * 513})),
        ]:
            with self.assertRaises(ValueError):
                RECOUNT(trace, reply, PIN)


class FileEntry(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.trace = Path(d.name, "trace.json")
        self.reply = Path(d.name, "reply.json")
        self.trace.write_bytes(wire({"round": ROUND, "events": EVENTS}) + b"\r\n")
        self.reply.write_bytes(wire({"result_text": TEXT}) + b"\n")

    def invoke(self, code=1):
        result = subprocess.run(
            [
                sys.executable,
                "-IB",
                str(PROGRAM),
                str(self.trace),
                str(self.reply),
                "--result-sha256",
                PIN,
            ],
            capture_output=True,
            timeout=10,
            check=False,
        )
        self.assertEqual(result.returncode, code)
        self.assertNotIn(b"DO_NOT_ECHO", result.stdout)
        self.assertNotIn(b"DO_NOT_ECHO", result.stderr)
        self.assertEqual(result.stderr, b"")
        return json.loads(result.stdout)

    def test_cli_and_empty_input(self):
        self.assertEqual(self.invoke(0)["status"], "matched")
        self.trace.write_bytes(b"")
        self.assertEqual(self.invoke()["status"], "rejected")

    def test_large_malformed_or_secret_input_not_echoed(self):
        for b in (
            b"DO_NOT_ECHO" * 500,
            b"\xffDO_NOT_ECHO",
            b"[" * 1800 + b"DO_NOT_ECHO",
            b'{"unexpected":"DO_NOT_ECHO"}',
            b'{"result_text":"DO_NOT_ECHO"}',
        ):
            self.reply.write_bytes(b)
            self.assertEqual(self.invoke()["status"], "rejected")

    def test_linked_input(self):
        other = self.trace.with_suffix(".alias")
        try:
            os.link(self.trace, other)
        except OSError:
            self.skipTest("Hard links unavailable")
        self.assertEqual(self.invoke()["reason"], "regular_file_required")

    @unittest.skipIf(
        os.name == "nt",
        "Creating filesystem links requires separate privileges on some Windows systems",
    )
    def test_symlink_and_fifo(self):
        original = self.trace
        self.trace = original.with_suffix(".link")
        self.trace.symlink_to(original)
        self.assertEqual(self.invoke()["reason"], "regular_file_required")
        self.trace = original.with_suffix(".fifo")
        os.mkfifo(self.trace)
        self.assertEqual(self.invoke()["reason"], "regular_file_required")


if __name__ == "__main__":
    unittest.main()
