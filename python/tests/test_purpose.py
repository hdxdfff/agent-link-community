"""Independent expected dependency sets for every view of the D-I examples."""
from importlib.util import module_from_spec, spec_from_file_location
from itertools import combinations
from pathlib import Path
import unittest

f = Path(__file__).resolve().parents[1] / "examples" / "observe_purpose.py"
spec = spec_from_file_location("purpose_projection", f)
demo = module_from_spec(spec)
spec.loader.exec_module(demo)

EXPECTED = {
    "transport_revoked": ["8"], "B.present": ["10"],
    "B.present_after_revocation": ["8", "10"],
    "writer.reports_use": ["a"], "B.consumed": ["c"],
    "B.consumed_after_revocation": ["8", "c"], "B.purpose_changed": ["p", "c"],
    "B.reuse.deny": ["d", "c"], "B.reuse.allow": ["g", "c"],
    "S.created_from_B": ["s"], "S.linked_to_use": ["c", "s"],
    "S.room_recovered": ["f"], "S.protected_field_observed": ["p", "f"],
    "B.deleted_in_M": ["b"], "S.present": ["r"],
    "S.present_after_B_deletion": ["b", "r"], "S.decision_input": ["u"],
    "S.decision_input_after_B_deletion": ["b", "u"],
    "B.derivative_used_for_decision": ["s", "u"],
    "S.changed_fixture_decision": ["u", "x"],
    "S.deleted_in_M": ["z"], "M.checked_absent": ["t"],
    "M.deletion_within_inventory_at_22": ["b", "i", "z", "t"],
}


class Derivatives(unittest.TestCase):
    def setUp(self):
        self.rows = demo.load()

    def test_all_subsets_of_each_case(self):
        count = 0
        for rows in self.rows.values():
            for n in range(len(rows)+1):
                for selected in combinations(rows, n):
                    ids = {row["id"] for row in selected}
                    expected = {k: v for k, v in EXPECTED.items() if set(v) <= ids}
                    authority = ("denied" if {"d", "c"} <= ids else
                                 "allowed" if {"g", "c"} <= ids else "unknown")
                    self.assertEqual(demo.observe(selected), dict(findings=expected,
                                     reuse_authority=authority, decision_authority="unknown",
                                     global_erasure="unknown"))
                    count += 1
        self.assertEqual(count, 3912)

    def test_unknown_and_denied(self):
        hidden = demo.view(self.rows["E-deny"], ["d"])
        self.assertEqual(hidden, demo.observe(self.rows["E-unknown"]))
        self.assertIn("B.consumed", hidden["findings"])
        actor = demo.view(self.rows["E-deny"], ["c"])
        self.assertIn("writer.reports_use", actor["findings"])
        self.assertNotIn("B.consumed", actor["findings"])
        self.assertEqual(actor["reuse_authority"], "unknown")

    def test_grant_must_cover_the_operation(self):
        for k, v in (("who","writer"), ("purpose","count"), ("actor","router"), ("at",13),
                     ("ref","u"), ("operation","assign"), ("object","S"), ("start",13),
                     ("end",12), ("effect","deny")):
            events = [dict(e, **{k:v}) if e["id"] == "g" else e for e in self.rows["F"]]
            self.assertEqual(demo.observe(events)["reuse_authority"], "unknown")

    def test_input_alone_and_uncontrolled_differences_cannot_prove_influence(self):
        for k, v in (("all_other_inputs_fixed",False), ("ref","a"), ("without_summary","north"),
                     ("with_summary","south"), ("at",18)):
            events = [dict(e, **{k:v}) if e["id"] == "x" else e for e in self.rows["H"]]
            result = demo.observe(events)["findings"]
            self.assertIn("S.decision_input", result)
            self.assertNotIn("S.changed_fixture_decision", result)

    def test_scope_and_timing_of_deletion_matter(self):
        for key, edit in (("i",dict(end=21)), ("i",dict(objects=["B"])), ("z",dict(store="backup")),
                          ("z",dict(at=23)), ("t",dict(absent=["B"]))):
            events = [dict(e, **edit) if e["id"] == key else e for e in self.rows["I"]]
            self.assertNotIn("M.deletion_within_inventory_at_22", demo.observe(events)["findings"])

    def test_conflicting_or_duplicate_records_do_not_pick_a_winner(self):
        with self.assertRaises(ValueError):
            demo.observe(self.rows["D"]*2)
        with self.assertRaises(ValueError):
            demo.observe(self.rows["E-deny"]+[r for r in self.rows["F"] if r["id"] == "g"])
        with self.assertRaises(ValueError):
            demo.view(self.rows["D"], ["z"])


if __name__ == "__main__":
    unittest.main()
