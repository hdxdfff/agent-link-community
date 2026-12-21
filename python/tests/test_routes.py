"""Independent expected outcomes for the fictional H controls."""
from itertools import combinations
from pathlib import Path
import runpy
import unittest

m = runpy.run_path(str(Path(__file__).resolve().parents[1] / "examples" / "observe_routes.py"))
ROOMS = ("101", "102", "103", "201", "202", "203")
NORTH = set(ROOMS[:3])
AMBER = {"101", "103", "201", "203"}
MORNING = {"101", "102", "201", "202"}


def expected(room, projection, urgency):
    """Independent truth table. No calls to the writer, the router or the directory."""
    area = "north" if room in NORTH else "south"
    wing = "amber" if room in AMBER else "blue"
    if projection == "zone":
        return {"wing": wing, "zone": area}, area
    if projection == "flag":
        return {"priority": urgency}, ("hold" if urgency == "ordinary" else "north")
    return {"zone": area, "priority": urgency, "wing": wing}, ("north" if urgency == "urgent" else area)


class Routes(unittest.TestCase):
    def setUp(self):
        self.data = m["load"]()
        self.rows = m["run"](self.data, include_pairs=True)["cases"]
        self.directory = {r["room"]:r for r in self.data["domain"]}

    def test_all_36_rewrites_and_90_unordered_pairs(self):
        results = {(row["projection"], row["priority"]): row for row in self.rows}
        self.assertEqual(len(results), 6)
        pairs = 0
        for p in ("zone", "flag", "both"):
            for level in ("ordinary", "urgent"):
                row = results[p, level]
                oracle = {room: expected(room, p, level) for room in ROOMS}
                self.assertEqual(row["regenerated_summaries"], {k: v[0] for k,v in oracle.items()})
                self.assertEqual(row["without_summary"], "hold")
                self.assertEqual(row["x"], oracle["101"][1] != "hold")
                self.assertEqual(len(row["pairs"]), 15)
                for (a,b), record in zip(combinations(ROOMS, 2), row["pairs"]):
                    u, v = oracle[a], oracle[b]
                    self.assertEqual(record, {"from":a, "to":b, "before":u[1], "after":v[1],
                                              "summary_changed":u[0] != v[0], "route_changed":u[1] != v[1]})
                    pairs += 1
                expected_counts = {
                    "compared":15, "summary_changed":0 if p=="flag" else 13,
                    "route_changed":9 if p=="zone" or (p=="both" and level=="ordinary") else 0}
                self.assertEqual(row["pair_counts"], expected_counts)
        self.assertEqual(pairs, 90)

    def test_recovery_under_two_observer_models(self):
        for row in self.rows:
            self.assertEqual(row["erasure"], "unknown")
            for room in ROOMS:
                args = (self.directory, row["regenerated_summaries"][room], row["projection"], row["priority"])
                like = {r for r in ROOMS if (room in NORTH)==(r in NORTH) and (room in AMBER)==(r in AMBER)}
                if row["projection"] == "flag":
                    like = set(ROOMS)
                self.assertEqual(set(m["candidates"](*args)), like)
                known = "morning" if room in MORNING else "afternoon"
                match = {r for r in like if (room in MORNING)==(r in MORNING)}
                self.assertEqual(set(m["candidates"](*args, schedule=known)), match)
            self.assertEqual(row["possible_rooms"], list(ROOMS) if row["projection"]=="flag" else ["101","103"])
            self.assertEqual(row["with_known_schedule"]["possible_rooms"],
                             sorted(MORNING) if row["projection"]=="flag" else ["101"])

    def test_hold_priority_constant_then_change_only_priority(self):
        urgent, regular = self.rows[:3], self.rows[3:]
        for a,b in zip(urgent, regular):
            self.assertEqual((a["priority"], b["priority"]), ("urgent","ordinary"))
            self.assertEqual(a["projection"], b["projection"])
            self.assertEqual(a["route"], "north")
            for k,room in {"across":"201","same_side":"102","same_clue":"103"}.items():
                self.assertEqual(a["changes"][k]["to"], room)
                self.assertEqual(b["changes"][k]["to"], room)
        self.assertEqual([r["route"] for r in regular], ["north","hold","north"])
        self.assertEqual([r["changes"]["across"]["after"] for r in urgent], ["south","north","north"])
        self.assertEqual([r["changes"]["across"]["after"] for r in regular], ["south","hold","south"])

    def test_flag_path_works_without_any_room_or_directory(self):
        self.assertEqual(m["write"](None, {"priority": "urgent"}, "flag"), {"priority": "urgent"})
        self.assertEqual(m["write"](self.directory, {"room": "101"}, "zone"),
                         {"wing": "amber", "zone": "north"})
        with self.assertRaises(ValueError):
            m["write"](self.directory, {}, "unexpected")
        for row in self.rows:
            for summary in row["regenerated_summaries"].values():
                self.assertFalse({"schedule","room"} & summary.keys())
                self.assertFalse(set(ROOMS) & set(summary.values()))

    def test_access_evidence_is_orthogonal_to_the_route(self):
        baseline = m["run"](self.data)
        self.assertEqual(baseline["authority"], {"summarize_B":"allow","assign_using_S":"unknown"})
        policy = self.data["evidence"]
        use = dict(actor="router", input="S", operation="assign", purpose="route", effect="allow", start=19, end=20)
        for patch, expected_effect in (
                ({}, "allow"), (dict(effect="deny"), "deny"), (dict(actor="writer"), "unknown"),
                (dict(input="B"), "unknown"), (dict(operation="summarize"), "unknown"),
                (dict(purpose="count"), "unknown"), (dict(start=20), "unknown"), (dict(end=19), "unknown")):
            policy["router_grant"] = dict(use, **patch)
            other = m["run"](self.data)
            self.assertEqual(other["authority"]["assign_using_S"], expected_effect)
            self.assertEqual(other["cases"], baseline["cases"])
            self.assertFalse(other["actuator"])
        policy["router_grant"] = policy["writer"]
        self.assertEqual(m["run"](self.data)["authority"]["assign_using_S"], "unknown")

    def test_missing_summary_and_conflicting_auxiliary_information(self):
        self.assertEqual(m["route"](None), "hold")
        self.assertEqual(m["candidates"](self.directory, {"zone":"south","wing":"blue"},
                                          "zone","urgent",schedule="afternoon"), [])
        self.assertEqual(self.data["seed"], 0)
        self.assertEqual(m["run"](self.data)["random_draws"], 0)


if __name__ == "__main__":
    unittest.main()
