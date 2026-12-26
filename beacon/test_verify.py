import json
from pathlib import Path
import unittest
from unittest.mock import patch

from cryptography.exceptions import InvalidSignature
from verify import verify_receipt

SAMPLE = (Path(__file__).parent / "sample.json").read_bytes()
ID = "db9fd679-0571-4f48-b728-405074a2ea01"
TEXT = "Agent Link · Beacon 你好 🍃"


class TestBeacon(unittest.TestCase):

    def test_preagreed_window(self):
        when = json.loads(SAMPLE)["p"]["time"]
        result = verify_receipt(SAMPLE, ID, TEXT, window=(when, when+1))
        self.assertEqual(result["mode"], "window")
        for window in [(when-1, when), (when+1, when+2), (when, when), (False, when+1)]:
            with self.assertRaises(ValueError):
                verify_receipt(SAMPLE, ID, TEXT, window=window)
        with self.assertRaises(ValueError):
            verify_receipt(SAMPLE, ID, TEXT, window=(when, when+1), archive=True)
        with patch("verify.time.time", return_value=when-121), self.assertRaises(ValueError):
            verify_receipt(SAMPLE, ID, TEXT, window=(when, when+1))

    def test_detached_uses_only_the_preexisting_pin(self):
        obj = json.loads(SAMPLE)
        del obj["key"]
        raw = json.dumps(obj).encode()
        self.assertTrue(verify_receipt(raw, ID, TEXT, archive=True, detached=True)["verified"])
        for data, mode, expected, text in [(raw, False, ID, TEXT), (SAMPLE, True, ID, TEXT),
                                             (raw, True, "wrong", TEXT), (raw, True, ID, TEXT+" ")]:
            with self.assertRaises(ValueError):
                verify_receipt(data, expected, text, archive=True, detached=mode)
        obj["p"]["time"] += 1
        with self.assertRaises(InvalidSignature):
            verify_receipt(json.dumps(obj).encode(), ID, TEXT, archive=True, detached=True)

    def test_archive(self):
        result = verify_receipt(SAMPLE, ID, TEXT, archive=True)
        self.assertEqual(result["mode"], "archived")
        self.assertTrue(result["verified"])

    def test_time_window(self):
        when = json.loads(SAMPLE)["p"]["time"]
        for delta in (0, 120, -120, 121, -121):
            with self.subTest(delta=delta), patch("verify.time.time", return_value=when+delta):
                if abs(delta) == 121:
                    with self.assertRaises(ValueError):
                        verify_receipt(SAMPLE, ID, TEXT)
                else:
                    self.assertEqual(verify_receipt(SAMPLE, ID, TEXT)["mode"], "fresh")

    def test_exact_bytes_and_id(self):
        for request, marker in [(ID, TEXT + "\n"), (ID.lower()+"0", TEXT), (ID, ""), (ID, "a"*2049)]:
            with self.subTest(request=request), self.assertRaises(ValueError):
                verify_receipt(SAMPLE, request, marker, archive=True)

    def test_invalid_or_ambiguous_json(self):
        for raw in (b"{}", b"["*2000, b"\xff", SAMPLE+b" "*8192,
                    SAMPLE.replace(b'"op":', b'"op":"other","op":'),
                    SAMPLE.replace(b'"key":', b'"key":"other","key":')):
            with self.assertRaises((ValueError, RecursionError)):
                verify_receipt(raw, ID, TEXT, archive=True)

    def test_signature_binding(self):
        for field in ("time", "signature", "key", "other", "op", "bad-encoding", "outer", "time-type"):
            obj = json.loads(SAMPLE)
            p = obj["p"]
            if field == "time":
                p["time"] += 1
            elif field == "time-type":
                p["time"] = float(p["time"])
            elif field in ("signature", "key"):
                obj[field] = ("B" if obj[field][0] == "A" else "A") + obj[field][1:]
            elif field == "bad-encoding":
                obj["signature"] += "="
            elif field == "outer":
                obj["metadata"] = {}
            else:
                p[field] = "probe"
            with self.subTest(field=field), self.assertRaises((ValueError, InvalidSignature)):
                verify_receipt(json.dumps(obj).encode(), ID, TEXT, archive=True)


if __name__ == "__main__":
    unittest.main()
