"""One crash-safe, non-resumable owner run per journal. No conversation text."""
from __future__ import annotations

from dataclasses import dataclass
import re

from nacl.exceptions import CryptoError

from ._wire import (Denied, Rejected, clock, dumps, hex_id, loads, observed_utc, require, tag)
from .conversation import _actors, _chain, verify_conversation


@dataclass(frozen=True)
class ServiceState:
    """Latest local checkpoint. An intent alone is not a remote acknowledgement."""
    name: str
    operator_id: str
    session: str
    phase: str
    approved: int
    confirmed: int
    until: int
    active: bool
    question_id: str | None
    reply_id: str | None
    booking: str | None
    stopped: bool
    confirmations: tuple[str, ...]
    events: tuple[tuple[str, int], ...]
    release: str


def _state(row):
    plan = row["plan"]
    return ServiceState(row["name"], plan["p"]["id"], tag(plan), row["phase"], plan["p"]["turns"],
                        len(row["rounds"]), row["until"], row["end"] is None,
                        row.get("question"), row.get("reply"),
                        tag(row["reservation"]) if row.get("reservation") else None,
                        row["stop"], tuple(row["codes"]), tuple(map(tuple, row["events"])),
                        row.get("release_state", "none"))


_LIMIT = 96000
_NEXT = {
    "authorized": {"reserving"}, "reserving": {"offering"}, "offering": {"listening"},
    "listening": {"claiming"}, "claiming": {"claimed"}, "claimed": {"invoking"},
    "invoking": {"submitting"}, "submitting": {"submitted"}, "submitted": {"read"},
    "read": {"reserving"},
}


class RunLog:
    def __init__(self, contact, key):
        require(contact._mask == 1 and contact._db.persistent,
                "Use a text-only contact with a private persistent journal")
        require(type(key) is str and re.fullmatch(r"[a-zA-Z0-9][-a-zA-Z0-9_.]{0,63}", key),
                "Use a stable, non-secret run name (1–64 ASCII letters, digits, dot, dash or underscore)")
        self.c, self.db = contact, contact._db
        self.scope = self.db.scope(contact.address)
        self.name = key
        self.slot = contact._me._index("host", self.scope, key)
        self.pins = contact._client._pins
        self.me = contact._me
        self.session = None

    def _encode(self, row):
        record = dumps(row)
        require(len(record) <= _LIMIT)
        return bytes(self.db.key.encrypt(record))

    def _decode(self, raw):
        require(raw is not None, "Unknown service run in this account and contact")
        flag, data = raw
        try:
            require(type(data) is bytes and len(data) <= _LIMIT + 40)
            r = loads(self.db.key.decrypt(data), _LIMIT)
        except (ValueError, TypeError, CryptoError):
            raise Rejected("Invalid service journal") from None
        require(type(r) is dict and r.get("version") == 1 and r.get("slot") == self.slot
                and r.get("name") == self.name and
                r.get("scope") == self.scope and r.get("owner") == self.db.owner)
        plan = r["plan"]
        _actors(plan, self.pins)
        require(plan["p"]["src"] == self.me.address and plan["p"]["dst"] == self.c.address)
        require(flag == (1 if r["end"] is None else None))
        if self.session is not None:
            require(self.session == tag(plan), "Run name now belongs to a different session")
        return r

    def load(self):
        return self._decode(self.db.db.execute(
            "SELECT active, record FROM owner_runs WHERE slot=? AND scope=?", (self.slot, self.scope)).fetchone())

    def state(self):
        return _state(self.load())

    @classmethod
    def list(cls, contact):
        db = contact._db
        scope = db.scope(contact.address)
        rows = db.db.execute("SELECT slot, active, record FROM owner_runs WHERE scope=?", (scope,))
        out = []
        for slot, flag, data in rows:
            try:
                require(type(data) is bytes and len(data) <= _LIMIT + 40)
                name = loads(db.key.decrypt(data), _LIMIT)["name"]
            except (ValueError, TypeError, KeyError, CryptoError):
                raise Rejected("Invalid service journal") from None
            log = cls(contact, name)
            require(log.slot == slot)
            out.append(_state(log._decode((flag, data))))
        return sorted(out, key=lambda s: (s.active, s.events[-1][1], s.name), reverse=True)

    def start(self, plan, grant):
        _actors(plan, self.pins)
        p = plan["p"]
        require(p["src"] == self.me.address and p["dst"] == self.c.address and
                p["rev"] == grant.rev and grant.mask == 1 and p["until"] <= grant.until)
        r = dict(version=1, name=self.name, slot=self.slot, scope=self.scope, owner=self.db.owner,
                 plan=plan, grant_until=grant.until, until=p["until"], phase="authorized",
                 rounds=[], codes=[], stop=False, end=None, events=[["authorized", p["at"]]])
        with self.db._write():
            g = self.db.db
            old = g.execute("SELECT active, record FROM owner_runs WHERE slot=?", (self.slot,)).fetchone()
            if old is not None:
                self._decode(old)
                raise Denied("This run name is already used. Check its status, never replay the run")
            if g.execute("SELECT 1 FROM owner_runs WHERE active=1").fetchone():
                raise Denied("This journal has an unfinished service. Inspect or stop it first")
            require(g.execute("SELECT COUNT(*) FROM owner_runs").fetchone()[0] < 1024,
                    "Review and prune old service records")
            g.execute("INSERT INTO owner_runs VALUES(?,?,1,?)", (self.slot, self.scope, self._encode(r)))
        self.session = tag(plan)
        return _state(r)

    def _update(self, row):
        cursor = self.db.db.execute(
            "UPDATE owner_runs SET active=?,record=? WHERE slot=? AND active=1",
            (1 if row["end"] is None else None, self._encode(row), self.slot))
        require(cursor.rowcount == 1, "Service state changed")

    def guard(self):
        row = self.load()
        if row["stop"] or row["end"] is not None or clock() >= row["until"]:
            raise Denied("This service stopped or expired")
        return row

    def advance(self, phase, **values):
        with self.db._write():
            r = self.guard()
            require(self.session is not None and phase in _NEXT.get(r["phase"], ()),
                    "Invalid service transition")
            if phase == "reserving":
                for k in ("opening", "question", "reply", "claim", "finish", "invitation", "reply_tag"):
                    r.pop(k, None)
            if phase == "read":
                r["rounds"].append(values.pop("evidence"))
                r["codes"].append(values.pop("code"))
                r.pop("finish", None)
            r.update(phase=phase, **values)
            r["events"].append([phase, clock()])
            self._update(r)
        return _state(r)

    def cancel(self, expected_id):
        require(hex_id(expected_id), "Use the exact local operator ID")
        with self.db._write():
            r = self.load()
            require(r["plan"]["p"]["id"] == expected_id, "Wrong local operator ID")
            if r["end"] is None and not r["stop"]:
                r["stop"] = True
                r["events"].append(["stop", clock()])
                self._update(r)
        self.session = tag(r["plan"])
        return r

    def release_intent(self):
        """At most one network release attempt across a stopper and the live process."""
        with self.db._write():
            r = self.load()
            if (r["end"] is not None or "release_state" in r or not r.get("reservation")
                    or r["phase"] in ("submitted", "read")):
                return None
            r["stop"] = True
            r["release_state"] = "unconfirmed"
            r["events"].append(["releasing", clock()])
            self._update(r)
            return r["reservation"]

    def released(self, record):
        with self.db._write():
            r = self.load()
            require(r.get("release_state") == "unconfirmed" and r["stop"])
            r.update(release_state="confirmed", release=record)
            r["events"].append(["released", clock()])
            cursor = self.db.db.execute("UPDATE owner_runs SET record=? WHERE slot=?",
                                        (self._encode(r), self.slot))
            require(cursor.rowcount == 1)

    def finish(self, *, observed=None, recovered=None):
        with self.db._write():
            row = self.load()
            if row["end"] is not None:
                return _state(row)
            if observed is not None:
                require(observed == row, "Run changed during reconciliation. Inspect its status")
            if recovered is not None:
                require(observed is not None and not row["stop"] and clock() < row["until"]
                        and row["phase"] in ("submitting", "submitted"))
                item, code = recovered
                row["rounds"].append(item)
                row["codes"].append(code)
                row["events"].append(["reconciled", clock()])
            plan, items = row["plan"], row["rounds"]
            rounds, code, last = _chain(plan, items, self.pins)
            require([r.code for r in rounds] == row["codes"])
            # A cancelled session may still need its local signature. Never delay
            # its stop fence or reservation release to wait for a UTC correction.
            earliest = max(last-60, plan["p"]["at"])
            at = observed_utc(earliest)
            require(at >= earliest, "Check this device's clock")
            end = self.me._sign("talk.end", session=tag(plan), at=at, code=code, count=len(rounds))
            phase = "complete" if len(rounds) == plan["p"]["turns"] else "stopped"
            row.update(phase=phase, end=end, stop=phase == "stopped")
            row.pop("finish", None)
            row["events"].append([phase, at])
            self._update(row)
        return _state(row)

    def export(self):
        r = self.load()
        require(r["end"] is not None, "Wait for the run to close or explicitly stop it")
        data = dumps({k: r[k] for k in ("plan", "rounds", "end")}) + b"\n"
        verify_conversation(data, _pins=self.pins)
        return data
