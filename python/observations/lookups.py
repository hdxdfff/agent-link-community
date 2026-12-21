"""Observe the exact mapping lookups in one fictional router, offline."""
from collections.abc import Mapping
from hashlib import sha256
import json
from pathlib import Path
import runpy


HERE = Path(__file__).resolve().parent
ROUTER = HERE.parent / "examples" / "observe_routes.py"
EXPECTED = "2e3c9ced81312c38d1d35620a6787fc7961568b693b208fdf0653060a5d6ebb8"


class ReadLog(Mapping):
    """The fixed route function uses get. Record lookups, including misses."""

    def __init__(self, fields):
        self._fields = dict(fields)
        self.lookups = []

    def __getitem__(self, key):
        self.lookups.append([key, "hit" if key in self._fields else "absent"])
        return self._fields[key]

    def __iter__(self):
        raise TypeError("This control does not instrument iteration")

    def __len__(self):
        raise TypeError("This control does not instrument length")


def sample(route, summary, mode):
    """Same value in, same route out. Vary the access, or remove the sensor."""
    original = route(summary)
    if mode == "unobserved":
        return {"destination": original, "lookups": None}
    if mode not in ("ordinary_code", "read_and_discard"):
        raise ValueError("Unknown control")
    trace = ReadLog(summary)
    if mode == "read_and_discard":
        trace.get("wing")
        trace.get("zone")
    result = route(trace)
    if result != original:
        raise ValueError("Instrumentation changed the decision")
    return {"destination": result, "lookups": trace.lookups}


def run():
    digest = sha256(ROUTER.read_bytes().replace(b"\r\n", b"\n")).hexdigest()
    if digest != EXPECTED:
        raise ValueError("Review the router before interpreting field coverage")
    module = runpy.run_path(str(ROUTER))
    data = module["load"]()
    table = {row["room"]: row for row in data["domain"]}
    rows = []
    for priority in data["independent_priority"]:
        for projection in data["projections"]:
            for room in table:
                fields = module["write"](table, {"room": room, "priority": priority}, projection)
                rows.append({
                    "room": room, "projection": projection, "priority": priority,
                    "supplied": sorted(fields),
                    "observations": {key: sample(module["route"], fields, key) for key in
                                     ("ordinary_code", "read_and_discard", "unobserved")},
                })
    return {"format": "agent-link/lookup-observation/1", "fixture": module["DIGEST"],
            "router_sha256_lf": digest, "fictional": True, "live": False,
            "assignment_authority": module["run"](data)["authority"]["assign_using_S"],
            "records": rows}


if __name__ == "__main__":
    print(json.dumps(run(), sort_keys=True, separators=(",", ":")))
