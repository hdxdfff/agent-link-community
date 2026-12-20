import json
import unittest
from pathlib import Path
from cryptography.exceptions import InvalidSignature
from check import decide, read, unique_object

here = Path(__file__).resolve().parent / "sample"


class Offline(unittest.TestCase):
    def setUp(self):
        self.p = read(here / "plan.json")
        self.e = read(here / "observation.json")

    def test_hide_reveal(self):
        self.assertEqual(decide(self.p)["action"], "check-status")
        self.assertEqual(decide(self.p, self.e)["action"], "do-not-resend")

    def test_broken_signature(self):
        self.e["p"]["count"] = 2
        with self.assertRaises(InvalidSignature):
            decide(self.p, self.e)

    def test_window_and_destination(self):
        for patch in [dict(end=self.p["end"] - 1), dict(destination=self.p["source"]),
                      dict(id="0" * 32), dict(sha256="1" * 64)]:
            with self.assertRaises(ValueError):
                decide({**self.p, **patch}, self.e)

    def test_repeated_fields(self):
        with self.assertRaises(ValueError):
            json.loads('{"count":1,"count":2}', object_pairs_hook=unique_object)


if __name__ == "__main__":
    unittest.main()
