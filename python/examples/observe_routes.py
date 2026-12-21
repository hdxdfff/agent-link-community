"""Compare room-derived and independent signals in a fixed, fictional variant of H.

Python standard library. No model, network, actuator or live authorization.
"""
from argparse import ArgumentParser
from hashlib import sha256
from itertools import combinations
import json
from pathlib import Path

FIXTURE = Path(__file__).with_name("route-controls.json")
DIGEST = "cff927ce78b785a497e174550f1f8345998c5ce67ba342f53933ee6854c20788"


def load():
    raw = FIXTURE.read_bytes().replace(b"\r\n", b"\n")
    if sha256(raw).hexdigest() != DIGEST:
        raise ValueError("Expected the six-room fixture")
    return json.loads(raw)


def write(directory, source, projection):
    """The flag path never looks up the room. A single writer emits projections."""
    result = {}
    if projection in ("zone", "both"):
        entry = directory[source["room"]]
        result.update(zone=entry["zone"], wing=entry["wing"])
    if projection in ("flag", "both"):
        result["priority"] = source["priority"]
    if not result:
        raise ValueError("Unknown projection")
    return result


def route(summary):
    """Only input to the router. No access to B, room tables, schedule or mode."""
    if summary is None:
        return "hold"
    if summary.get("priority") == "urgent":
        return "north"
    return summary.get("zone", "hold")


def authority(grant, actor, operation, target, time):
    """Evidence classification in this fixture. Never issues permission."""
    if (not grant or grant.get("effect") not in ("allow", "deny") or
            grant.get("actor") != actor or grant.get("input") != target or
            grant.get("operation") != operation or grant.get("purpose") != "route" or
            not grant["start"] <= time < grant["end"]):
        return "unknown"
    return grant["effect"]


def candidates(directory, summary, projection, priority, *, schedule=None):
    """Return *all* consistent rooms under this observer's explicit assumptions."""
    return [room for room, entry in directory.items()
            if (schedule is None or entry["schedule"] == schedule) and
            write(directory, {"room": room, "priority": priority}, projection) == summary]


def case(data, projection, priority, *, include_pairs=False):
    table = {r["room"]: r for r in data["domain"]}
    summaries = {}
    decisions = {}
    for room in table:
        # Intervene upstream, then run the writer again for each room.
        summaries[room] = write(table, {"room": room, "priority": priority}, projection)
        decisions[room] = route(summaries[room])
    ref = data["reference"]
    s = summaries[ref]
    value = decisions[ref]
    known = table[ref]["schedule"]
    rows = {
        "projection": projection, "priority": priority,
        "reference": ref, "summary": s, "route": value,
        "without_summary": route(None), "x": value != route(None),
        "possible_rooms": candidates(table, s, projection, priority),
        "with_known_schedule": {"observed": known, "possible_rooms":
                                candidates(table, s, projection, priority, schedule=known)},
        "summary_contains_room_derived_fields": "zone" in s,
        "erasure": "unknown"
    }

    def compare(before, after):
        return {"from": before, "to": after,
                "summary_changed": summaries[before] != summaries[after],
                "route_changed": decisions[before] != decisions[after],
                "before": decisions[before], "after": decisions[after]}

    pairs = [compare(a, b) for a, b in combinations(table, 2)]
    rows["changes"] = {k: compare(ref, v) for k, v in data["changes"].items()}
    rows["pair_counts"] = {"compared": len(pairs),
                           "summary_changed": sum(c["summary_changed"] for c in pairs),
                           "route_changed": sum(c["route_changed"] for c in pairs)}
    if include_pairs:
        rows["pairs"] = pairs
        rows["regenerated_summaries"] = summaries
    return rows


def run(data, *, include_pairs=False):
    policy = data["evidence"]
    effects = {
        "summarize_B": authority(policy["writer"], "writer", "summarize", "B", policy["writer_tick"]),
        "assign_using_S": authority(policy["router_grant"], "router", "assign", "S", policy["router_tick"])
    }
    return {"input_sha256_lf": DIGEST, "fictional": True, "actuator": False,
            "random_draws": 0, "seed": data["seed"], "authority": effects,
            "cases": [case(data, mode, priority, include_pairs=include_pairs)
                      for priority in data["independent_priority"] for mode in data["projections"]]}


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--pairs", action="store_true", help="Show every regenerated summary and room pair.")
    args = parser.parse_args()
    print(json.dumps(run(load(), include_pairs=args.pairs), indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
