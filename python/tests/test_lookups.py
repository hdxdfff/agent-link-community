"""Test expected accesses without relying on outputs from the previous exercise."""
import json
from pathlib import Path
import runpy
import unittest

ROOT = Path(__file__).resolve().parents[1] / "observations"
reader = runpy.run_path(str(ROOT / "lookups.py"))


class Lookups(unittest.TestCase):
    def test_field_boundaries(self):
        output = reader["run"]()
        self.assertEqual(output["assignment_authority"], "unknown")
        self.assertTrue(output["fictional"] and not output["live"])
        seen = set()
        for row in output["records"]:
            p, f, r = row["priority"], row["projection"], row["room"]
            seen.add((p, f, r))
            zone, flag = f != "flag", f != "zone"
            uses_flag = flag and p == "urgent"
            direction = "north" if r.startswith("1") else "south"
            expected = "north" if uses_flag else direction if zone else "hold"
            keys = (["priority"] if flag else []) + (["wing", "zone"] if zone else [])
            self.assertEqual(row["supplied"], keys)
            observed = row["observations"]
            self.assertEqual(set(observed), {"unobserved", "ordinary_code", "read_and_discard"})
            self.assertEqual({x["destination"] for x in observed.values()}, {expected})
            self.assertIsNone(observed["unobserved"]["lookups"])
            ordinary = [["priority", "hit" if flag else "absent"]]
            if not uses_flag:
                ordinary += [["zone", "hit" if zone else "absent"]]
            self.assertEqual(observed["ordinary_code"]["lookups"], ordinary)
            discarded = [[name, "hit" if zone else "absent"] for name in ["wing", "zone"]]
            self.assertEqual(observed["read_and_discard"]["lookups"], discarded + ordinary)
        self.assertEqual(len(output["records"]), 36)
        self.assertEqual(seen, {(p, f, r) for p in ["urgent", "ordinary"]
                                for f in ["zone", "flag", "both"]
                                for r in ["101", "102", "103", "201", "202", "203"]})

    def test_unknown_is_not_zero(self):
        read = reader["sample"]
        self.assertEqual(read(lambda _: "hold", {}, "ordinary_code")["lookups"], [])
        self.assertIsNone(read(lambda _: "hold", {}, "unobserved")["lookups"])
        with self.assertRaises(TypeError):
            read(lambda x: list(x), {}, "ordinary_code")
        with self.assertRaises(TypeError):
            read(lambda x: len(x), {}, "ordinary_code")

    def test_published_results(self):
        output = reader["run"]()
        for platform in ("windows", "ubuntu"):
            self.assertEqual(output, json.loads((ROOT / ("lookups-" + platform + ".json")).read_bytes()))
