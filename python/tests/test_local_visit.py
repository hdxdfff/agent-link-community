"""Cross-language evidence checks. Only ephemeral local identities are used."""
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from agentlink_messenger import Rejected, operator_sample, record_operator_trial, review_operator_offers, verify_operator_receipt
from agentlink_messenger.operator_trial import review_local_visit, verify_local_visit

ROOT = Path(__file__).resolve().parents[2]


def encode(obj):
    return json.dumps(obj, separators=(",", ":")).encode()


class LocalVisit(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.items = json.loads(subprocess.check_output(
            ["node", ROOT / "python/tests/operator_fixture.mjs", "local"], timeout=30))

    def test_cli_does_not_reflect_records_or_separate_code(self):
        item = dict(self.items[0])
        code = item.pop("code")
        with TemporaryDirectory() as place:
            f = Path(place) / "receipt.json"
            f.write_bytes(encode(item))
            for value in (code, "1"*64, ""):
                p = subprocess.run([sys.executable, "-I", "-B", ROOT / "pilot/check/verify_visit.py", f],
                                   input=value + "\n", text=True, capture_output=True, cwd=place, timeout=15)
                self.assertNotIn(code, p.stdout+p.stderr)
                self.assertNotIn("sig\"", p.stdout+p.stderr)
                if value == code:
                    self.assertEqual(p.returncode, 0, p.stderr)
                    v = json.loads(p.stdout)
                    self.assertEqual((v["publicRelays"], v["signatures"], v["closures"]), (1, 17, 2))
                    self.assertFalse(v["independentOperatorConfirmed"] or v["workAuthorized"])
                else:
                    self.assertEqual(p.returncode, 1)
                    self.assertEqual(p.stdout, "")

    def test_only_the_explicit_local_reader_accepts_either_hostname_order(self):
        for i, data in enumerate(self.items[:2]):
            item = dict(data)
            code = item.pop("code")
            offers = list(map(encode, item["bundle"]["offers"]))
            review = review_local_visit(*reversed(offers))
            self.assertEqual((review.code, review.public_relays, review.host), (code, 1, i))
            self.assertIsNone(review.same_namespace)
            self.assertFalse(review.work_authorized)
            receipt = encode(item)
            v = verify_local_visit(receipt, expected_code=code)
            self.assertEqual(v.protocol, "AgentLink/LocalVisit/1")
            self.assertEqual((v.signatures, v.closures, v.public_relays), (17, 2, 1))
            self.assertIsNone(v.same_namespace)
            self.assertFalse(v.independent_operator_confirmed or v.work_authorized)
            with self.assertRaises(Rejected):
                review_operator_offers(*offers)
            with self.assertRaises(Rejected):
                verify_operator_receipt(receipt, expected_code=code)
            with TemporaryDirectory() as tmp:
                ledger = Path(tmp) / "history.sqlite"
                with self.assertRaises(Rejected):
                    record_operator_trial(ledger, receipt, expected_code=code)
                self.assertFalse(ledger.exists())

    def test_signed_cancellation_wrong_output_mixed_grant_or_late_ack_is_not_a_visit(self):
        for data in self.items[2:]:
            item = dict(data)
            code = item.pop("code")
            with self.assertRaises(Rejected):
                verify_local_visit(encode(item), expected_code=code)

    def test_reordered_duplicated_substituted_and_malformed_evidence(self):
        item = dict(self.items[0])
        code = item.pop("code")
        blob = encode(item)
        for r in (blob, encode(self.items[0])):
            with self.assertRaises(Rejected):
                verify_local_visit(r, expected_code=self.items[1]["code"])
        for r in (encode(self.items[0]), b'{"bundle":{},' + blob[1:], blob + b"\x00",
                  encode({**item, "closures": item["closures"][::-1]}),
                  encode({**item, "closures": self.items[1]["closures"]}),
                  blob.replace(b"urn:agentlink:local:", b"https://test.other.workers.dev/", 1)):
            with self.assertRaises(Rejected):
                verify_local_visit(r, expected_code=code)
        public = json.loads((ROOT / "pilot/appointment.json").read_bytes())
        pub_code = operator_sample(appointment=True).code
        with self.assertRaises(Rejected):
            verify_local_visit(encode(public), expected_code=pub_code)
        self.assertEqual(verify_operator_receipt(encode(public), expected_code=pub_code).public_relays, 2)
