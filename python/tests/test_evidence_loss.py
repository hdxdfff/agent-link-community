"""Withholding examples proposed by José María Garbini in A2A #2434."""
import hashlib
import itertools
from pathlib import Path
import runpy
import unittest

EXAMPLE = Path(__file__).resolve().parents[1] / "examples" / "observe_late.py"
tools = runpy.run_path(str(EXAMPLE))
view = tools["view"]
observe = tools["observations"]
events = tools["read_fixture"]()


class EvidenceLoss(unittest.TestCase):
    def keep(self, *hidden):
        return view(events, hidden)["observed_with_sources"]

    def test_three_reduced_views(self):
        full = self.keep()
        self.assertEqual(full["B.writes_refused"], [11, 17])
        self.assertEqual(full["C.delivery_refused"], [13, 15])
        self.assertEqual(full["C.writes_refused"], [18])
        self.assertEqual(full["B.in_memory_after_revocation"], [8, 10])
        for hidden, missing in [
                ((10,), {"B.in_memory", "B.in_memory_after_revocation"}),
                ((15,), {"C.refused_after_new_grant"}),
                ((5, 10), {"B.delivered", "A.delivered", "B.in_memory", "B.in_memory_after_revocation"})]:
            current = self.keep(*hidden)
            expected = {key:value for key, value in full.items() if key not in missing}
            if hidden == (15,):
                expected["C.delivery_refused"] = [13]
            self.assertEqual(current, expected)
            self.assertEqual(current["counter.report_only_A"], [19])
            self.assertEqual(current["counter.report_zero_later"], [19])
            self.assertNotIn("C.delivered", current)
            self.assertNotIn("B.erased", current)
            self.assertNotIn("B.reused", current)

    def test_symmetric_and_reverse_controls(self):
        self.assertEqual(self.keep(5)["B.in_memory_after_revocation"], [8, 10])
        self.assertNotIn("B.delivered", self.keep(5))
        self.assertEqual(self.keep(8)["B.in_memory"], [10])
        self.assertNotIn("B.in_memory_after_revocation", self.keep(8))
        self.assertEqual(self.keep(14)["C.delivery_refused"], [13, 15])
        self.assertNotIn("C.refused_after_new_grant", self.keep(14))
        self.assertEqual(self.keep(6)["counter.report_only_A"], [19])
        self.assertNotIn("A.increment", self.keep(6))
        self.assertEqual(self.keep(19)["A.increment"], [6])
        self.assertNotIn("counter.report_zero_later", self.keep(19))
        self.assertEqual(observe([]), {})
        for k in ("A", "B", "C"):
            self.assertNotIn(k+".delivered", observe([events[3], events[8], events[16]]))

    def test_every_single_and_double_omission(self):
        full = self.keep()
        for n in (1, 2):
            for hidden in itertools.combinations(range(1, 20), n):
                current = self.keep(*hidden)
                self.assertLessEqual(current.keys(), full.keys())
                for key, refs in full.items():
                    if key.endswith((".delivery_refused", ".writes_refused")):
                        expected = [i for i in refs if i not in hidden]
                    else:
                        expected = [] if set(refs).intersection(hidden) else refs
                    self.assertEqual(current.get(key), expected or None, (key, hidden))
        self.assertEqual(hashlib.sha256(tools["TRACE"].read_bytes().replace(b"\r\n", b"\n")).hexdigest(),
                         tools["DIGEST"])

    def test_invalid_requests_and_empty_view(self):
        for hidden in ([True], [0], [19,19], [-1], [20]):
            with self.assertRaises(ValueError):
                self.keep(*hidden)
        empty = view(events, list(range(1, 20)))
        self.assertEqual(empty["observed_with_sources"], {})
        self.assertIn("B.erasure", empty["unobserved"])
        self.assertIn("B.reuse", empty["unobserved"])
