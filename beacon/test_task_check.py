"""Independent reader checks against a project-owned, deleted workspace."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from cryptography.exceptions import InvalidSignature
from task_check import URI, CANCEL, COMPLETE, one, pin, bounded, review, verify_outcome

SAMPLE = Path(__file__).parent / "sample-tasks"
CODES = bounded(SAMPLE / "original.json")
BAD = (ValueError, InvalidSignature, KeyError, TypeError)


class Outcomes(unittest.TestCase):
    def test_four_signatures_grant_nothing(self):
        a = review(SAMPLE)
        self.assertTrue(a["verified"] and a["historyOnly"])
        self.assertEqual(a["states"], [COMPLETE, CANCEL])
        self.assertEqual((a["signatures"], a["workspaces"], a["authorization"]), (4, 1, "none"))
        self.assertFalse(a["independentOwnerVerified"])
        self.assertFalse(a["inferenceChecked"])
        self.assertIsNone(a["executionStopped"])
        self.assertIsNone(a["costStopped"])

    def test_each_file_needs_its_original_code(self):
        for n, other in (("complete", "cancel"), ("cancel", "complete")):
            f = SAMPLE / (n+".json")
            self.assertEqual(one(CODES[n], f)["signatures"], 2)
            with self.assertRaises(BAD):
                one(CODES[other], f)
            with self.assertRaises(BAD):
                verify_outcome(bounded(f), pin(), CODES[n], 1)
            with self.assertRaises(BAD):
                verify_outcome(bounded(f), "invalid", CODES[n])

    def test_changed_record_cannot_be_reviewed(self):
        for n in ("complete", "cancel"):
            f = SAMPLE / (n+".json")
            for fields, value in [
                (("input",), "agentlink.check."+"f"*32),
                (("task", "id"), "0"*32),
                (("task", "contextId"), "f"*32),
                (("task", "extra"), True),
                (("task", "status", "state"), "TASK_STATE_SUBMITTED"),
                (("task", "status", "timestamp"), "2001-01-01T00:00:00.000Z"),
                (("task", "metadata", URI, "terminal", "sig"), "x"),
                (("task", "metadata", URI, "request", "sig"), "x"),
                (("task", "metadata", URI, "request", "p", "issuer"), "x"),
                (("task", "artifacts"), []),
            ]:
                changed = bounded(f)
                target = changed
                for field in fields[:-1]:
                    target = target[field]
                target[fields[-1]] = value
                with self.subTest(n=n, field=fields), self.assertRaises(BAD):
                    verify_outcome(changed, pin(), CODES[n])

    def test_no_ambiguous_or_oversized_files(self):
        with TemporaryDirectory() as tmp:
            p = Path(tmp)/"test.json"
            for k in ["complete", "cancel"]:
                body = json.dumps(bounded(SAMPLE/(k+".json"))).encode()
                for v in [b"\xff", b" "*32800+body, body.replace(b'"input":', b'"inp\\u0075t":"else","input":')]:
                    p.write_bytes(v)
                    with self.assertRaises(BAD):
                        one(CODES[k], p)


if __name__ == "__main__":
    unittest.main()
