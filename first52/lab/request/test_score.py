"""Regression checks for the scorer itself. No third-party packages required."""
import importlib.util
import json
from pathlib import Path
import unittest

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("score", HERE / "score.py")
score = importlib.util.module_from_spec(spec)
spec.loader.exec_module(score)


def sample(os="ubuntu"):
    return score.parse((HERE / "runs" / (os + ".json")).read_text(encoding="utf-8"))


class Scorer(unittest.TestCase):
    def test_frozen_runs(self):
        for os in ("windows", "ubuntu"):
            self.assertEqual(score.assess(sample(os)), [])

    def test_no_first_or_last_record_wins(self):
        for index in (0, 1):
            data = sample()
            rows = data["results"]
            for name in rows:
                if "+" in name:
                    rows[name] = rows[name.split("+")[index]]
            # Six conflicts and one bad second/first record per reader.
            self.assertEqual(len(score.assess(data)), 14)

    def test_no_accept_all(self):
        data = sample()
        rows = data["results"]
        for key in rows:
            rows[key] = rows["accept"]
        self.assertEqual(len(score.assess(data)), 30)

    def test_two_readers_can_agree_and_both_be_wrong(self):
        for key, value in (("state", "verified"), ("verified", True), ("signatures", 8),
                           ("costStopped", True), ("executionStopped", True),
                           ("authorization", "execute"), ("inferenceChecked", True),
                           ("signaturesVerified", 1), ("historyOnly", False)):
            data = sample()
            for item in data["results"]["accept+stop"].values():
                original = json.loads(item["stdout"])
                original[key] = value
                item["stdout"] = json.dumps(original) + "\n"
            self.assertEqual(score.assess(data), ["accept+stop/node", "accept+stop/python"])

    def test_malformed_is_not_a_negative_verdict(self):
        data = sample()
        data["results"]["changed"]["node"]["stderr"] = "crash\n"
        self.assertEqual(score.assess(data), ["changed/node"])
        data["results"]["changed"]["python"]["exit"] = True
        self.assertEqual(len(score.assess(data)), 2)

    def test_omissions_relabels_and_duplicate_keys(self):
        for key in ("changed", "stop+accept", "wrong-pair-anchor"):
            data = sample()
            data["results"].pop(key)
            with self.assertRaises(ValueError):
                score.assess(data)
        data = sample()
        del data["results"]["accept"]["python"]
        with self.assertRaises(ValueError):
            score.assess(data)
        with self.assertRaises(ValueError):
            score.parse('{"results":1,"results":2}')
        data = sample()
        row = data["results"]["stop"]["python"]
        row["stdout"] = row["stdout"].replace("{", '{"verified":false,')
        self.assertEqual(score.assess(data), ["stop/python"])

    def test_pins_are_checked(self):
        for key in ("zip", "inputs", "capture"):
            data = sample()
            data[key] = None
            with self.assertRaises(ValueError):
                score.assess(data)


if __name__ == "__main__":
    unittest.main()
