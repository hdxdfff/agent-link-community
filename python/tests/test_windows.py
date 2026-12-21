"""Assert bounded negatives. Unobserved segments stay unknown."""
from pathlib import Path
import runpy
import unittest

probe = runpy.run_path(str(Path(__file__).resolve().parents[1] / "observations" / "windows.py"))
cases = probe["run"]()["controls"]


class ObservationWindows(unittest.TestCase):
    def test_match_visible_trace_only(self):
        full, late = cases["ordinary_full"], cases["discard_late"]
        for key in ("destination", "supplied", "visible"):
            self.assertEqual(full[key], late[key])
        self.assertEqual(full["visible"], [["priority", "hit"]])
        self.assertEqual(full["supplied"], ["priority", "wing", "zone"])
        self.assertEqual({row["destination"] for row in cases.values()}, {"north"})
        self.assertEqual(full["logs"]["before_route"], [])
        self.assertNotIn("before_route", late["logs"])
        self.assertEqual(late["unobserved"], ["before_route"])
        for key in ("wing", "zone"):
            self.assertEqual(full["lookups"][key], "no_lookup")
            self.assertEqual(late["lookups"][key], "unknown")
            self.assertEqual(cases["discard_full"]["lookups"][key], ["hit"])

    def test_miss_is_observed(self):
        row = cases["withheld_looked_up"]
        self.assertEqual(row["supplied"], ["priority"])
        self.assertEqual(row["lookups"]["wing"], ["absent"])
        self.assertEqual(row["visible"][0], ["wing", "absent"])

    def test_positive_witness_survives_early_stop(self):
        row = cases["discard_early_stop"]
        self.assertEqual(row["unobserved"], ["route"])
        self.assertEqual(row["lookups"], {"wing": ["hit"], "zone": ["hit"], "priority": "unknown"})
        self.assertIsNone(cases["discard_off"]["visible"])

    def test_erasing_segments_cannot_create_a_negative(self):
        for name in ("ordinary_full", "discard_full", "withheld_looked_up"):
            logs = cases[name]["logs"]
            for retain in ((), ("before_route",), ("route",)):
                remaining = {k: logs[k] for k in retain}
                view = probe["evidence"](remaining)
                self.assertNotIn("no_lookup", view["lookups"].values())
                for key, value in view["lookups"].items():
                    if value != "unknown":
                        self.assertEqual(value, cases[name]["lookups"][key])
        self.assertEqual(probe["evidence"]({"route": cases["discard_full"]["logs"]["route"]}),
                         probe["evidence"](cases["discard_late"]["logs"]))

    def test_malformed_window_cannot_count(self):
        for invalid in (None, [], {"route": None}, {"other": []},
                        {"route": [["wing", "not_looked_up"]]}, {"before_route": [["wing"]]}):
            with self.assertRaises(ValueError):
                probe["evidence"](invalid)
