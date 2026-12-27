"""Run with python -IB pilot/reconcile/test_records.py or unittest discover."""
from copy import deepcopy
import hashlib
import importlib.util
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from cryptography.exceptions import InvalidSignature

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("appointment_reader", HERE / "read.py")
reader = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reader)
KEYS = ("34895e99337b44a96e125718b1422aeb7883d109df8361d873a5fbbbc8f1d620",
        "6aa76718da442cdf46196f47f9ca5cb7bdf2ec62c8dd9f0ac3dd511c38257ac1")
TRACES = ("143e658022eacaa6b414f1dfd7dc026d1c808e0516e9ec7be74d223d8c0a6ffb",
          "7645e4831fa626077a26f88a31cb5c15b08136e8cadf92fffc751effce066759")


def cases():
    return [[KEYS[i], reader.load(HERE / "cases" / (label+"-record.json")),
             reader.load(HERE / "cases" / (label+"-closure.json"))]
            for i, label in enumerate(["stop", "recover"])]


def vectors():
    items = cases()
    for i, (code, r, extra) in enumerate(items):
        yield [code, r], "visitor-only"
        yield [code, r, extra], "complete" if i else "cancelled"
        yield [KEYS[1-i], r, extra], None
        yield [code, r, items[1-i][2]], None
        yield [code, items[1-i][1], extra], None
        yield [code, r, {"closed": r["closed"]}], None
        yield [code, r, None], None
        yield [code, r, {"closed": None}], None
        yield [code, r, {**extra, "extra": "ignore"}], None
        swaps = [extra["closed"], r["closed"]]
        yield [code, {"bundle": r["bundle"], "closures": swaps}], None
        yield [code, {"bundle": r["bundle"], "closures": swaps[::-1]}], "complete" if i else None
        with_host = {"bundle": r["bundle"], "closed": extra["closed"]}
        yield [code, with_host], "host-only" if i else None
        yield [code, with_host, {"closed": r["closed"]}], "complete" if i else None
        for section in ["offers", "votes", "legs"]:
            for index in [0, 1]:
                swapped = deepcopy(r)
                swapped["bundle"][section][index] = items[1-i][1]["bundle"][section][index]
                yield [code, swapped, extra], None
        working = deepcopy([code, r, extra])
        b = working[1]["bundle"]
        envelopes = [envelope for section in ("offers", "votes", "legs")
                     for obj in b[section] for envelope in obj.values()]
        envelopes.extend([working[1]["closed"], working[2]["closed"]])
        reader.need(len(envelopes) == 17)
        for envelope in envelopes:
            for field in ("sig", "at", "unknown"):
                before = deepcopy(envelope)
                if field == "sig":
                    envelope["sig"] = ("A" if envelope["sig"][0] != "A" else "B") + envelope["sig"][1:]
                elif field == "at":
                    envelope["p"]["at"] += 1
                else:
                    envelope["p"]["extra"] = 1
                yield deepcopy(working), None
                envelope.clear()
                envelope.update(before)


class TestRecords(unittest.TestCase):
    def test_manifest(self):
        entries = (HERE / "cases" / "SHA256SUMS").read_text("ascii").splitlines()
        self.assertEqual(len(entries), 6)
        for line in entries:
            digest, name = line.split("  ")
            self.assertRegex(name, r"^(stop|recover)-(closure|record|observation)\.json$")
            self.assertEqual(hashlib.sha256((HERE / "cases" / name).read_bytes()).hexdigest(), digest)

    def test_both_terminal_records(self):
        for i, case in enumerate(cases()):
            v = reader.classify(*case)
            self.assertEqual((v["host"], v["visitor"]), (("closed", "complete")[i], "complete"))
            self.assertEqual(v["signatures"], 17)
            self.assertEqual(v["completionClosures"], i+1)
            self.assertEqual(v["jointCompletion"], bool(i))
            self.assertEqual(v["transcript"], TRACES[i])

    def test_missing_stop(self):
        for i, case in enumerate(cases()):
            v = reader.classify(*case[:2])
            self.assertEqual(v["status"], "visitor-only")
            self.assertEqual(v["host"], "unknown")
            self.assertEqual(v["signatures"], 16)
            self.assertFalse(v["jointCompletion"])
            self.assertEqual(v["transcript"], TRACES[i])

    def test_matrix(self):
        for i, (args, expected) in enumerate(vectors()):
            with self.subTest(case=i):
                if expected is None:
                    with self.assertRaises((InvalidSignature, ValueError, TypeError, KeyError)):
                        reader.classify(*args)
                else:
                    v = reader.classify(*args)
                    self.assertEqual(v["status"], expected)
                    self.assertEqual(v["action"], "none")
                    self.assertFalse(v["workAuthorized"] or v["independentOperatorConfirmed"])

    def test_wire_encoding(self):
        b = reader.compact(cases()[0][2])
        with TemporaryDirectory() as tmp:
            path = Path(tmp)/"closure.json"
            for bad in ['{"closed":null,'+b[1:], b.replace('"closed"', '"\\u0063losed"'),
                        b.replace('"side":0', '"side":-0'), "\ufeff"+b, " "*32768+b]:
                path.write_bytes(bad.encode("utf-8"))
                with self.assertRaises(ValueError):
                    reader.load(path)

    def test_original_public_appointment(self):
        v = reader.classify("1d35a9d9d2be603cfe0dbaa286d2dc80c34a3adccff4db5a9de4db0927b32193",
                            reader.load(HERE.parent / "appointment.json"))
        self.assertTrue(v["jointCompletion"])
        self.assertEqual(v["transcript"], "426c4a997c49d0cb2e84537332796426bd275269fef6ead69ac97a77f05b63db")


if __name__ == "__main__":
    unittest.main()
