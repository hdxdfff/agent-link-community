import base64
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from request_check import review, compact, DOMAIN

HERE = Path(__file__).resolve().parent
CASES = HERE / "request-cases"
PIN = (CASES / "code.txt").read_text().strip()
YES, NO, STOP = (CASES / (name + ".json") for name in ("accept", "dispute", "stop"))


class RequestReceiptTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "记录 with spaces.json"

    def write(self, data):
        self.path.write_bytes(data if type(data) is bytes else compact(data))
        return self.path

    def test_example_integrity(self):
        rows = (CASES / "SHA256SUMS").read_text().splitlines()
        self.assertEqual(len(rows), 4)
        for row in rows:
            checksum, name = row.split("  ")
            self.assertIn(name, ("accept.json", "dispute.json", "stop.json", "code.txt"))
            self.assertEqual(hashlib.sha256((CASES / name).read_bytes()).hexdigest(), checksum)

    def test_single_and_identical(self):
        for path, state, count in ((STOP, "provider_saw_stop", 3),
                                   (YES, "caller_accepted", 5), (NO, "caller_disputed", 5)):
            result = review(PIN, path)
            self.assertTrue(result["verified"])
            self.assertEqual(result["outcome"], state)
            self.assertEqual(result["signatures"], count)
            self.assertEqual(result, review(PIN, path, path))
            self.assertEqual(result["authorization"], "none")
            self.assertTrue(result["historyOnly"])
            self.assertFalse(result["inferenceChecked"])
            self.assertIsNone(result["costStopped"])
            self.assertIsNone(result["executionStopped"])

    def test_conflicting_alternatives(self):
        for first, second, count in ((YES, NO, 6), (YES, STOP, 7), (NO, STOP, 7)):
            result = review(PIN, first, second)
            self.assertEqual(result, review(PIN, second, first))
            self.assertTrue(result["signaturesVerified"])
            self.assertFalse(result["verified"])
            self.assertEqual(result["state"], "review_required")
            self.assertEqual(result["outcome"], "conflict")
            self.assertEqual(result["signatures"], count)

    def test_stamps_and_role_substitution(self):
        for path in (YES, STOP):
            for k in json.loads(path.read_bytes()):
                if k == "format":
                    continue
                for field in ("sig", "key", "aud", "time", "missing", "extra"):
                    doc = json.loads(path.read_bytes())
                    v = doc[k]
                    if field == "missing":
                        del doc[k]
                    elif field == "time":
                        v["p"]["at"] += 1
                    elif field == "sig":
                        v["sig"] = ("A" if v["sig"][0] != "A" else "B") + v["sig"][1:]
                    elif field == "key":
                        v["p"]["key"] = "a" * 43
                    else:
                        v["p"][field] = "other"
                    with self.assertRaises((ValueError, InvalidSignature)):
                        review(PIN, self.write(doc))

    def test_wrong_pin_and_bad_second_file(self):
        for code in ("", "0" * 64, PIN[:63], PIN.upper(), PIN + "\n", "a" * 100):
            with self.assertRaises(ValueError):
                review(code, STOP)
        with self.assertRaises(ValueError):
            review(PIN, YES, self.write({}))

    def test_binding_survives_json_member_order(self):
        first = json.loads(YES.read_bytes())
        for envelope in first.values():
            envelope["p"] = dict(reversed(list(envelope["p"].items())))
        second = json.dumps(first, indent=2).encode()
        self.assertEqual(review(PIN, YES), review(PIN, YES, self.write(second)))

    def test_future_notices(self):
        with patch("request_check.time.time", return_value=1):
            with self.assertRaises(ValueError):
                review(PIN, STOP)

    def test_underlying_sealed_shape(self):
        key = Ed25519PrivateKey.generate()
        doc = json.loads(YES.read_bytes())
        for text in ("plaintext", "AL49:AA", "AL49:" + "A" * 2000):
            p = doc["call"]["p"]
            p["text"] = text
            p["key"] = base64.urlsafe_b64encode(key.public_key().public_bytes_raw()).rstrip(b"=").decode()
            msg = DOMAIN + compact(dict(sorted(p.items())))
            doc["call"]["sig"] = base64.urlsafe_b64encode(key.sign(msg)).rstrip(b"=").decode()
            with self.assertRaises(ValueError):
                review(PIN, self.write(doc))

    def test_canonical_encoding(self):
        body = STOP.read_bytes()
        for data in (body + b" {}", b"\xef\xbb\xbf" + body, b"\xff", body + b" " * 16384,
                     body.replace(b'"job"', b'"\\u006aob"', 1),
                     body.replace(b'"format":', b'"format":"other","format":', 1)):
            self.assertNotEqual(data, body)
            with self.assertRaises(ValueError):
                review(PIN, self.write(data))

    def test_paths(self):
        with self.assertRaises(ValueError):
            review(PIN, CASES)
        file = self.write(STOP.read_bytes())
        os.link(file, str(file) + ".dup")
        with self.assertRaises(ValueError):
            review(PIN, file)
        if os.name != "nt":
            os.symlink(STOP, str(file) + ".symlink")
            with self.assertRaises(ValueError):
                review(PIN, str(file) + ".symlink")

    def test_cli_errors_do_not_repeat_input(self):
        for args in ((PIN, self.write(b"secret sample")), (PIN, NO, YES, STOP)):
            p = subprocess.run([sys.executable, "-IB", HERE / "request_check.py", *args],
                               capture_output=True, timeout=15)
            self.assertEqual(p.returncode, 1)
            self.assertEqual(p.stdout, b"")
            self.assertTrue(p.stderr.startswith(b"No verdict."))
            self.assertNotIn(PIN.encode(), p.stderr)
            self.assertNotIn(b"secret", p.stderr)

    def test_compare_node(self):
        combinations = ((x, y) for x in (YES, NO, STOP) for y in (None, YES, NO, STOP))
        for first, second in combinations:
            files = [first] if second is None else [first, second]
            p = subprocess.run(["node", HERE / "agent-link-mcp.mjs", "check", "request", PIN, *files],
                               timeout=25, capture_output=True, check=True)
            self.assertEqual(json.loads(p.stdout), review(PIN, *files))
            self.assertNotIn(PIN.encode(), p.stdout)
            self.assertNotIn(b"AL49:", p.stdout)
            self.assertEqual(p.stderr, b"")


if __name__ == "__main__":
    unittest.main()
