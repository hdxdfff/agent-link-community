"""Offline parity and refusal tests for two independent service receipt readers."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from cryptography.exceptions import InvalidSignature
from service_check import review

HERE = Path(__file__).resolve().parent
SAMPLES = HERE / "services"
CODES, FIRST, RETURN, DISPUTE = [SAMPLES / n for n in ("codes.txt", "first.json", "return.json", "dispute.json")]
LEFT, RIGHT = CODES.read_text("ascii").splitlines()


class ServiceHistoryTests(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.temp = Path(d.name)
        self.count = 0

    def store(self, raw):
        self.count += 1
        path = self.temp / ("test 记录 " + str(self.count))
        path.write_bytes(raw if isinstance(raw, bytes) else raw.encode())
        return path

    def test_offline_samples(self):
        raw = (SAMPLES / "SHA256SUMS").read_bytes().replace(b"\r\n", b"\n")
        self.assertEqual(hashlib.sha256(raw).hexdigest(),
                         "7145386f846d46d2019357f2b16e3975d5bc570bd483abacbe38ab98c417bca0")
        for line in raw.decode("ascii").splitlines():
            expected, name = line.split("  ")
            data = (SAMPLES / name).read_bytes().replace(b"\r\n", b"\n")
            self.assertEqual(hashlib.sha256(data).hexdigest(), expected)
        result = review(CODES, FIRST, RETURN)
        self.assertTrue(result["verified"] and result["acceptedBothWays"])
        self.assertEqual(result, review(CODES, RETURN, FIRST))
        self.assertEqual(result["signatures"], 10)
        self.assertEqual(result["authorization"], "none")
        self.assertTrue(result["historyOnly"] and not result["inferenceChecked"])
        self.assertIsNone(result["independentOperators"])
        self.assertIsNone(result["currentRelationship"])
        summary = json.dumps(result)
        for value in (LEFT, RIGHT, str(SAMPLES), "AL49:", json.loads(FIRST.read_bytes())["offer"]["p"]["key"]):
            self.assertNotIn(value, summary)

    def test_duplicates_are_not_reciprocal(self):
        first = self.store(LEFT)
        copy = self.store(json.dumps(json.loads(FIRST.read_bytes()), indent=3))
        x = review(first, FIRST, FIRST, copy)
        self.assertFalse(x["acceptedBothWays"])
        self.assertEqual((x["requests"], x["distinctRecords"], x["signatures"], x["duplicates"]), (1, 1, 5, 2))
        y = review(CODES, RETURN, FIRST, copy)
        self.assertTrue(y["acceptedBothWays"])
        self.assertEqual((y["distinctRecords"], y["signatures"]), (2, 10))

    def test_disputes_and_contradictory_records(self):
        for extra in ([], [FIRST], [FIRST, FIRST]):
            s = review(CODES, RETURN, DISPUTE, *extra)
            self.assertTrue(s["signaturesVerified"])
            self.assertEqual(s["state"], "review_required")
            self.assertFalse(s["verified"])
            self.assertIsNone(s["acceptedBothWays"])
            self.assertEqual(s["signatures"], 11 if extra else 10)
            self.assertEqual(s["firstCaller"]["accepted"], 0)
            self.assertEqual(s["firstCaller"]["conflicting"], int(bool(extra)))

    def test_code_order_defines_caller_not_the_filenames(self):
        after = self.store("\ufeff" + RIGHT + "\r\n" + LEFT + "\r\n")
        s = review(after, DISPUTE, RETURN)
        self.assertEqual(s["firstCaller"]["accepted"], 1)
        self.assertEqual(s["otherCaller"]["disputed"], 1)

    def test_codes_are_independent_complete_and_unique(self):
        for text in ("", LEFT, LEFT + "\n" + LEFT, LEFT.upper() + "\n" + RIGHT, LEFT + "\r" + RIGHT,
                     LEFT + "\n\n" + RIGHT, LEFT + "\n" + RIGHT + "\n\n", "file.json", b"\x80", b"0"*5000):
            with self.assertRaises(ValueError):
                review(self.store(text), FIRST, RETURN)
        for inputs in ([], [FIRST], [FIRST, FIRST], [FIRST, RETURN]*49):
            with self.assertRaises(ValueError):
                review(CODES, *inputs)
        with self.assertRaises(ValueError):
            review(CODES, FIRST, RETURN, HERE / "request-cases" / "stop.json")

    def test_party_substitution_time_and_modification(self):
        with patch("service_check.time.time", return_value=1):
            with self.assertRaises(ValueError):
                review(CODES, FIRST, RETURN)
        for op in ("offer", "call", "claim", "answer", "confirm"):
            row = json.loads(RETURN.read_bytes())
            row[op]["p"]["at"] += 1
            with self.assertRaises((InvalidSignature, ValueError)):
                review(CODES, FIRST, self.store(json.dumps(row)))
        raw = FIRST.read_bytes()
        for wrong in (raw + b"{}", raw.replace(b'{"offer":', b'{"offer":null,"offer":', 1),
                      raw.replace(b'"offer"', b'"\\u006ffer"', 1), b"\x81", b"x"*16600):
            with self.assertRaises((ValueError, InvalidSignature)):
                review(CODES, self.store(wrong), RETURN)

    def test_linked_or_replaced_files_are_refused(self):
        f = self.store(FIRST.read_bytes())
        os.link(f, self.temp / "copy")
        with self.assertRaises(ValueError):
            review(CODES, f, RETURN)
        with self.assertRaises(ValueError):
            review(CODES, self.temp, RETURN)
        if os.name != "nt":
            link = self.temp / "symlink"
            link.symlink_to(CODES)
            with self.assertRaises(ValueError):
                review(link, FIRST, RETURN)

    def test_cli_failures_do_not_print_owner_data(self):
        for args in ([CODES, FIRST], [self.store(LEFT), RETURN], [FIRST, CODES, RETURN]):
            p = subprocess.run([sys.executable, "-IB", HERE / "service_check.py", *args],
                               cwd=self.temp, capture_output=True, check=False)
            self.assertNotEqual(p.returncode, 0)
            self.assertEqual(p.stdout, b"")
            self.assertIn(b"No verdict", p.stderr)
            self.assertNotIn(str(self.temp).encode(), p.stderr)
            self.assertNotIn(LEFT.encode(), p.stderr)

    @unittest.skipUnless(shutil.which("node"), "Node needed for cross-check")
    def test_cross_language_results(self):
        one = self.store(LEFT)
        for inputs in ([CODES, FIRST, RETURN], [CODES, DISPUTE, RETURN], [CODES, RETURN, FIRST, DISPUTE],
                       [one, FIRST, FIRST, FIRST], [CODES, RETURN, RETURN, DISPUTE, FIRST, FIRST]):
            p = subprocess.run(["node", HERE / "agent-link-mcp.mjs", "check", "services", *inputs],
                               cwd=self.temp, capture_output=True, check=True)
            self.assertEqual(review(*inputs), json.loads(p.stdout))


if __name__ == "__main__":
    unittest.main()
