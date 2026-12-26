import copy
import importlib.util
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from cryptography.exceptions import InvalidSignature

HERE = Path(__file__).parent
SPEC = importlib.util.spec_from_file_location("first_link", HERE / "first_link.py")
fl = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(fl)


class Trial(unittest.TestCase):
    def setUp(self):
        self.sample = json.loads((HERE / "example.json").read_text())

    def test_cross_language(self):
        v = fl.verify_trial(self.sample)
        self.assertEqual(v["signatures"], 10)
        self.assertEqual(v["counts"], [["delivered", 2], ["retry", 1], ["read", 1]])

    def test_all_signatures_and_binding(self):
        for i in range(10):
            data = copy.deepcopy(self.sample)
            msg = [*data["input"]["proof"].values(), data["input"]["call"], data["response"]["answer"]][i]
            msg["sig"] = ("A" if msg["sig"][0] != "A" else "B") + msg["sig"][1:]
            with self.assertRaises((ValueError, InvalidSignature)):
                fl.verify_trial(data)
        for path in (("input", "text"), ("response", "output")):
            data = copy.deepcopy(self.sample)
            data[path[0]][path[1]] += "!"
            with self.assertRaises(ValueError):
                fl.verify_trial(data)

    def test_replay_does_not_reach_callback(self):
        calls = []
        start = {k: self.sample["input"]["proof"][k] for k in ("q", "f", "r", "w")}
        with patch.object(fl, "_post", return_value=start) as post:
            with self.assertRaises(ValueError):
                fl.run_trial(calls.append)
            post.assert_called_once()
        self.assertEqual(calls, [])

    def test_only_expected_fields_are_sent(self):
        with patch.object(fl, "_post", side_effect=TimeoutError()) as post:
            with self.assertRaises(TimeoutError):
                fl.run_trial(draft=dict(role="research", login="test"))
            post.assert_called_once()
            url, v = post.call_args.args
            self.assertEqual(url, fl.EAST + "open")
            self.assertEqual(list(v), ["q"])
            self.assertNotRegex(json.dumps(v), "login|private|secret|token")

    def test_invalid_draft_makes_no_request(self):
        with patch.object(fl, "_post") as post:
            with self.assertRaises(ValueError):
                fl.run_trial(draft=dict(role="operations", login="a/b"))
            post.assert_not_called()


if __name__ == "__main__":
    unittest.main()
