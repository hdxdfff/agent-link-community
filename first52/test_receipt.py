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
DATA = json.loads((HERE / "example.json").read_text(encoding="utf-8"))
PROOF = DATA["input"]["proof"]


class BrowserReceipts(unittest.TestCase):
    def test_local_only_no_body_or_authorization(self):
        with patch.object(fl, "_post", side_effect=AssertionError("offline")):
            value = fl.verify_receipt(PROOF)
            self.assertEqual((value["signatures"], value["service"], value["resultVerified"]), (8, None, False))
            service = fl.verify_service(DATA)
            pair = fl.verify_receipt(PROOF, DATA)
        self.assertEqual(pair, dict(service, scope="paired"))
        self.assertEqual(pair["exchange"], value["exchange"])
        self.assertEqual(pair["signatures"], 10)
        self.assertEqual(pair["serviceReceipt"], fl.verify_trial(DATA)["receipt"])
        self.assertEqual(pair["authorization"], "none")
        self.assertNotIn("delivered", str(pair))

    def test_explicit_null_does_not_skip_companion(self):
        for companion in [None, False, "", PROOF, [], {"input": DATA["input"]}]:
            with self.assertRaises(ValueError):
                fl.verify_receipt(PROOF, companion)
        with self.assertRaises(ValueError):
            fl.verify_trial(PROOF)

    def test_all_eight_signatures_required(self):
        for step in PROOF:
            t = copy.deepcopy(PROOF)
            sig = t[step]["sig"]
            t[step]["sig"] = ("B" if sig.startswith("A") else "A") + sig[1:]
            for args in [(t,), (t, DATA)]:
                with self.assertRaises((ValueError, InvalidSignature)):
                    fl.verify_receipt(*args)

    def test_companion_proof_answer_and_service(self):
        for path in [("input", "text"), ("response", "output"),
                     ("input", "call", "p", "id"), ("response", "answer", "p", "request")]:
            other = copy.deepcopy(DATA)
            parent = other
            for key in path[:-1]:
                parent = parent[key]
            parent[path[-1]] += "!"
            with self.assertRaises((ValueError, InvalidSignature)):
                fl.verify_receipt(PROOF, other)

    def test_millisecond_boundaries_and_p95(self):
        self.assertEqual(fl._compute("latency", "0.001，0.002"),
                         '{"samples":2,"medianMs":0.0015,"p95Ms":0.002,"maxMs":0.002}')
        self.assertEqual(json.loads(fl._compute("latency", ",".join(map(str, range(1, 21))))),
                         {"samples": 20, "medianMs": 10.5, "p95Ms": 19, "maxMs": 20})
        self.assertEqual(fl._compute("latency", "00000000.000 99999999.999"),
                         '{"samples":2,"medianMs":49999999.9995,"p95Ms":99999999.999,"maxMs":99999999.999}')
        for invalid in [",1", "1,", "1.0001", "+1", "1e2", "-0", "1，", "", "１２"]:
            with self.assertRaises(ValueError):
                fl._compute("latency", invalid)

    def test_line_order_and_javascript_trimming(self):
        text = "\ufeff甲 \r\n 乙 \n甲\r 丙 \n\u0085丁\u0085"
        self.assertEqual(fl._compute("unique", text), "甲\n乙\n丙\n\u0085丁\u0085")
        self.assertEqual(json.loads(fl._compute("counts", text)), [["甲", 2], ["乙", 1], ["丙", 1], ["\u0085丁\u0085", 1]])
        for invalid in ["", "\t \u2002", "a\x00b", "a\v", "中" * 683]:
            with self.assertRaises(ValueError):
                fl._compute("counts", invalid)
        with self.assertRaises(ValueError):
            fl._compute("unknown", "text")


if __name__ == "__main__":
    unittest.main()
