"""Check the Python CLI as a subprocess. No credentials, relay or model needed."""

import base64
import hashlib
import json
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

HERE = Path(__file__).resolve().parent
PLAN = HERE / "sample/plan.json"
OBS = HERE / "sample/observation.json"
REPORT = HERE / "sample/report.json"
UNKNOWN = {"verified": False, "outcome": "unknown", "action": "check-status", "autoResend": False}


def encode(data):
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


class OutputContract(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name)
        self.invalid = self.home / "not-for-output.json"
        self.invalid.write_bytes(b"{}")
        self.changed = self.home / "changed.json"
        changed = json.loads(OBS.read_bytes())
        self.assertEqual(changed["p"]["count"], 1)
        changed["p"]["count"] = 0
        self.changed.write_text(json.dumps(changed), encoding="ascii")
        data = json.loads(REPORT.read_bytes())["body"]
        self.report = self.home / "original.txt"
        self.report.write_bytes(base64.urlsafe_b64decode(data + "=" * (-len(data) % 4)))

    def cli(self, *args, code=0):
        proc = subprocess.run(
            [sys.executable, "-IB", str(HERE / "check.py"), *map(str, args)],
            cwd=self.home,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            check=False,
            timeout=15,
        )
        self.assertEqual(proc.returncode, code)
        self.assertEqual(proc.stderr, b"")
        self.assertEqual(len(proc.stdout.splitlines()), 1)
        self.assertNotIn(b"not-for-output", proc.stdout)
        result = json.loads(proc.stdout)
        self.assertIs(result["autoResend"], False)
        return result

    def reason(self, expected, *args):
        code = 0 if expected in ("missing", "verified") else 2
        original = self.cli(*args, code=code)
        detail = self.cli("--explain", *args, code=code)
        self.assertNotIn("reason", original)
        self.assertEqual(detail, {**original, "reason": expected})
        if expected != "verified":
            self.assertEqual(original, UNKNOWN)
        return original

    def test_pending_rejected_and_one_match(self):
        self.reason("missing", PLAN)
        self.reason("rejected", PLAN, self.changed)
        observed = json.loads(OBS.read_bytes())["p"]
        self.assertEqual(
            self.reason("verified", PLAN, OBS),
            {
                "verified": True,
                "outcome": "one-match",
                "action": "do-not-resend",
                "autoResend": False,
                "count": 1,
                "at": observed["at"],
            },
        )

    def test_input_stages_and_first_failure(self):
        self.reason("invalid-plan", self.invalid)
        self.reason("invalid-plan", self.invalid, self.changed, "--report", self.invalid)
        self.reason("invalid-report", PLAN, "--report", self.invalid)
        self.reason("invalid-report", PLAN, self.changed, "--report", self.invalid)
        self.reason("invalid-report", PLAN, OBS, "--report", REPORT)
        self.reason("invalid-plan", self.home / "no-plan")
        self.reason("invalid-report", PLAN, OBS, "--report", self.home / "no-report")

    def test_matching_bytes_and_same_size_mismatch(self):
        self.reason("missing", PLAN, "--report", self.report)
        self.reason("verified", PLAN, OBS, "--report", self.report)
        self.reason("rejected", PLAN, self.changed, "--report", self.report)
        raw = self.report.read_bytes()
        self.report.write_bytes(bytes([raw[0] ^ 1]) + raw[1:])
        self.reason("invalid-report", PLAN, OBS, "--report", self.report)

    def test_supplied_path_never_confused_with_no_observation(self):
        for candidate in (self.invalid, self.home / "missing-file", self.home, ""):
            with self.subTest(file=str(candidate)):
                self.reason("rejected", PLAN, candidate)
        self.reason("invalid-report", PLAN, OBS, "--report", "")

    def test_rejected_files_and_duplicate_object_keys(self):
        with_duplicates = OBS.read_bytes().replace(b"{", b'{"p":0,', 1)
        for raw in (b"null", b"[]", b"{", b"\xff", b"x" * 12289, with_duplicates):
            self.invalid.write_bytes(raw)
            self.reason("rejected", PLAN, self.invalid)

    def test_signed_zero_and_multiple_are_verified(self):
        # Use a disposable signer, three distinct public placeholders and
        # a separate synthetic report. No real address participates.
        key = Ed25519PrivateKey.generate()
        public = encode(
            key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        )
        now = int(time.time())
        report = b"offline CLI test"
        plan = {
            "id": "12" * 16,
            "bytes": len(report),
            "sha256": hashlib.sha256(report).hexdigest(),
            "source": f"al38:summit:{encode(b'a' * 32)}:{encode(b'b' * 32)}",
            "destination": f"al38:link:{public}:{encode(b'c' * 32)}",
            "start": now - 1,
            "end": now + 300,
        }
        path = self.home / "plan.json"
        path.write_text(json.dumps(plan), encoding="ascii")
        for count, outcome, action in (
            (0, "unknown", "check-status"),
            (2, "multiple-matches", "review-duplicates"),
        ):
            p = {**plan, "kind": "inbox-observation-v1", "key": public, "at": now, "count": count}
            frame = b"AgentLink/Mesh/3.8\n" + json.dumps(p, sort_keys=True, separators=(",", ":")).encode(
                "ascii"
            )
            data = {"p": p, "sig": encode(key.sign(frame))}
            self.changed.write_text(json.dumps(data), encoding="ascii")
            self.assertEqual(
                self.reason("verified", path, self.changed),
                {
                    "verified": True,
                    "at": now,
                    "count": count,
                    "outcome": outcome,
                    "action": action,
                    "autoResend": False,
                },
            )
        self.reason("rejected", PLAN, self.changed)

    def test_flags_may_precede_separate_or_follow_file_names(self):
        self.assertEqual(self.cli(PLAN, OBS, "--explain")["reason"], "verified")
        self.assertEqual(self.cli(PLAN, "--explain", OBS)["reason"], "verified")
        self.assertEqual(self.cli(PLAN, "--report", self.report, "--explain", OBS)["reason"], "verified")
        self.assertEqual(self.cli("--explain", "--", PLAN, OBS)["reason"], "verified")


if __name__ == "__main__":
    unittest.main()
