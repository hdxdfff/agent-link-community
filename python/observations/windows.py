"""Vary real observation windows in a fictional mapping. No live routing."""
from collections.abc import Mapping
from hashlib import sha256
import json
from pathlib import Path
import runpy


BASE = runpy.run_path(str(Path(__file__).with_name("lookups.py")))
PHASES = ("before_route", "route")
KEYS = ("wing", "zone", "priority")


class Probe(Mapping):
    """The test harness clocks two fixed code regions even if one does no work."""

    def __init__(self, fields, active):
        self._fields = dict(fields)
        self._active = frozenset(active)
        self._phase = None
        self.logs = {}

    def enter(self, phase):
        self._phase = phase
        if phase in self._active:
            self.logs[phase] = []

    def __getitem__(self, key):
        log = self.logs.get(self._phase)
        if log is not None:
            log.append([key, "hit" if key in self._fields else "absent"])
        return self._fields[key]

    def __iter__(self):
        raise TypeError("iteration is outside this experiment")

    def __len__(self):
        raise TypeError("length is outside this experiment")


def evidence(logs):
    """Read recorded segments only. Scenario names and fields are unavailable."""
    if not isinstance(logs, dict) or not set(logs) <= set(PHASES):
        raise ValueError("unexpected segment")
    if any(not isinstance(events, list) or any(
            not isinstance(e, list) or len(e) != 2 or e[0] not in KEYS or
            e[1] not in ("hit", "absent") for e in events) for events in logs.values()):
        raise ValueError("bad observation")
    visible = [item for p in PHASES for item in logs.get(p, ())]
    complete = set(logs) == set(PHASES)
    conclusions = {}
    for key in KEYS:
        observations = [status for field, status in visible if field == key]
        conclusions[key] = observations or ("no_lookup" if complete else "unknown")
    return {"logs": logs, "visible": visible if logs else None,
            "unobserved": [p for p in PHASES if p not in logs],
            "lookups": conclusions}


def observe(route, summary, discard, active):
    p = Probe(summary, active)
    p.enter("before_route")
    if discard:
        p.get("wing")
        p.get("zone")
    p.enter("route")
    destination = route(p)
    if destination != route(summary):
        raise ValueError("instrumented decision changed")
    return {"destination": destination, **evidence(p.logs)}


def run():
    router = BASE["ROUTER"]
    digest = sha256(router.read_bytes().replace(b"\r\n", b"\n")).hexdigest()
    if digest != BASE["EXPECTED"]:
        raise ValueError("unexpected router")
    m = runpy.run_path(str(router))
    data = m["load"]()
    table = {row["room"]: row for row in data["domain"]}
    source = {"room": "101", "priority": "urgent"}
    fields = m["write"](table, source, "both")
    partial = m["write"](table, source, "flag")

    def decision(discard, phases, values=fields):
        return {"supplied": sorted(values), **observe(m["route"], values, discard, phases)}

    return {"format": "agent-link/lookup-coverage/1", "fictional": True, "live": False,
            "authority": "unknown", "source": source, "router_sha256_lf": digest,
            "fixture": m["DIGEST"], "phases": list(PHASES),
            "controls": {
                "ordinary_full": decision(False, PHASES),
                "discard_full": decision(True, PHASES),
                "discard_late": decision(True, PHASES[1:]),
                "discard_early_stop": decision(True, PHASES[:1]),
                "discard_off": decision(True, ()),
                "withheld_looked_up": decision(True, PHASES, partial),
            }}


if __name__ == "__main__":
    print(json.dumps(run(), sort_keys=True, separators=(",", ":")))
