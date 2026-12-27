"""Offline comparison tests. The only input is the repository example."""
import base64
import importlib.util
import io
import json
import stat
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import zipfile

ROOT = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("local_compare", ROOT / "check_pair.py")
api = importlib.util.module_from_spec(spec)
spec.loader.exec_module(api)


def alter(row, transform):
    b = api.decode(row["bytes"], 4096)
    row["bytes"] = base64.urlsafe_b64encode(transform(b)).rstrip(b"=").decode("ascii")


class ApplicationLogs(unittest.TestCase):
    def setUp(self):
        self.raw = [api.read_file(ROOT / "example" / n) for n in api.NAMES]
        self.plan, self.left, self.right = map(api.document, self.raw)
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.zip = self.root / "review.zip"

    def pack(self, names=api.NAMES, inputs=None):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            for name, raw in zip(names, inputs or self.raw):
                z.writestr(name, raw)
        self.zip.write_bytes(buf.getvalue())
        return ["--archive", api.sha(buf.getvalue()), api.EXAMPLE, str(self.zip)]

    def run_case(self):
        p, l, r = map(api.compact, (self.plan, self.left, self.right))
        return api.compare(api.sha(p), p, l, r)

    def test_files_and_zip_produce_the_same_observations(self):
        example = api.main(["--example"])
        self.assertEqual(example, api.main([api.EXAMPLE, *(ROOT / "example" / n for n in api.NAMES)]))
        self.assertEqual(example, api.main(self.pack()))
        self.assertEqual(example["verdict"], "match")
        self.assertEqual(example["networkReceipts"], "not-evaluated")
        self.assertEqual(list(self.root.iterdir()), [self.zip])
        self.assertEqual(len(example["checks"]), 4)
        self.assertTrue(all(c["bytesMatch"] and c["applicationVerified"] and c["observedOnce"] for c in example["checks"]))

    def test_both_pins_checked_before_parsing(self):
        args = self.pack()
        with patch.object(api.zipfile, "ZipFile", side_effect=AssertionError("parsed before pin")):
            with self.assertRaises(ValueError):
                api.main([args[0], "0" * 64, *args[2:]])
        with patch.object(api, "document", side_effect=AssertionError("parsed before pin")):
            with self.assertRaises(ValueError):
                api.main([*args[:2], "0" * 64, args[-1]])

    def test_only_three_bounded_regular_entries(self):
        link = zipfile.ZipInfo("left.json")
        link.create_system = 3
        link.external_attr = (stat.S_IFLNK | 0o777) << 16
        for name in ("../left.json", "/left.json", "extra.json", link):
            with self.assertRaises(ValueError):
                api.main(self.pack(["plan.json", name, "right.json"]))
        with self.assertRaises(ValueError):
            api.main(self.pack(inputs=[self.raw[0], b" " * (api.MAX_FILE + 1) + self.raw[1], self.raw[2]]))
        with self.assertRaises(ValueError):
            api.main(self.pack(inputs=self.raw[:2]))
        self.assertEqual(list(self.root.iterdir()), [self.zip])

    def test_wrong_side_coverage_and_unplanned_events_are_rejected(self):
        for change in ({"complete": 1}, {"side": "right"}, {"run": "other"}, {"extra": 3},
                       {"events": self.left["events"] * 5}):
            with patch.dict(self.left, change), self.assertRaises(ValueError):
                self.run_case()
        for change in ({"edge": "deliver"}, {"id": "not-in-plan"}, {"kind": "task"}, {"bytes": "AB"}):
            with patch.dict(self.left["events"][0], change), self.assertRaises(ValueError):
                self.run_case()

    def test_duplicate_json_keys_do_not_silently_replace_originals(self):
        raw = self.raw[1].replace(b"{", b'{"complete":true,', 1)
        with self.assertRaises(ValueError):
            api.compare(api.EXAMPLE, self.raw[0], raw, self.raw[2])
        for log in (self.left, self.right):
            alter(log["events"][0], lambda b: b.replace(b"{", b'{"jsonrpc":"2.0",', 1))
        record = self.run_case()
        self.assertFalse(record["checks"][0]["applicationVerified"])
        self.assertEqual(record["verdict"], "mismatch")

    def test_unsupported_key_reuse_routes_and_repeated_directions(self):
        for change in ({"run": "al-ipvx-20261226-01"}, {"left": self.plan["right"]}, {"gateway": "both"},
                       {"requests": [self.plan["requests"][0]] * 2}, {"path": "internet"}):
            with patch.dict(self.plan, change), self.assertRaises(ValueError):
                self.run_case()
        for key in api.CLOSED_KEYS:
            with patch.dict(self.plan["left"], publicKey=key), self.assertRaises(ValueError):
                self.run_case()

    def test_signed_bytes_are_not_a_packet_route_attestation(self):
        self.plan.update(path="isolated-ipvx", gateway="right")
        result = self.run_case()
        self.assertEqual((result["verdict"], result["httpsGatewayAsReported"], result["networkReceipts"]),
                         ("match", "right", "not-evaluated"))
        alter(self.right["events"][0], lambda b: b + b" ")
        result = self.run_case()
        self.assertEqual(result["verdict"], "mismatch")
        row = result["checks"][0]
        self.assertTrue(row["applicationVerified"])
        self.assertFalse(row["bytesMatch"])

    def test_wrong_key_fails_even_if_ends_match(self):
        x, y = self.plan["left"], self.plan["right"]
        x["publicKey"], y["publicKey"] = y["publicKey"], x["publicKey"]
        result = self.run_case()
        self.assertEqual(result["verdict"], "mismatch")
        self.assertTrue(all(c["bytesMatch"] and not c["applicationVerified"] for c in result["checks"]))

    def test_coverage_lack_is_inconclusive_but_an_observed_duplicate_is_decisive(self):
        events = self.right["events"]
        events.pop(0)
        self.assertEqual(self.run_case()["verdict"], "mismatch")
        self.right["complete"] = False
        result = self.run_case()
        self.assertEqual(result["verdict"], "incomplete")
        for k in ["bytesMatch", "applicationVerified", "observedOnce"]:
            self.assertIsNone(result["checks"][0][k])
        events.append(events[-1])
        result = self.run_case()
        self.assertEqual(result["verdict"], "mismatch")
        self.assertFalse(result["checks"][-1]["observedOnce"])

    def test_local_order_is_checked_per_request(self):
        self.left["events"][:2] = self.left["events"][:2][::-1]
        result = self.run_case()
        self.assertEqual(result["verdict"], "mismatch")
        self.assertEqual(result["checks"][1]["requestBeforeReceipt"], {"left": False, "right": True})
        self.assertTrue(all(c["bytesMatch"] for c in result["checks"]))

    def test_one_direction_cannot_include_an_unplanned_return_request(self):
        self.plan["requests"].pop()
        with self.assertRaises(ValueError):
            self.run_case()
        for log in (self.left, self.right):
            del log["events"][2:]
        self.assertEqual(self.run_case()["verdict"], "match")


if __name__ == "__main__":
    unittest.main()
