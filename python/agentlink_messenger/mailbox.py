"""An opt-in, encrypted, grant-bound queue on the recipient's own machine.

Only the local journal can coordinate consumers. No timers, remote handlers,
models or automatic grant renewals. Never run message contents as instructions.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from nacl.exceptions import CryptoError
from nacl.secret import SecretBox

from .acceptance import Acceptance, _observe
from ._wire import (Denied, Pending, Rejected, RelayError, clock, dumps, hex_id,
                    identifier, integer, loads, proof, require, tag)
from .identity import Message
from .live import LiveInbox


@dataclass(frozen=True)
class MailItem:
    id: str
    at: int
    state: str
    client_read: bool
    expires: int
    busy_until: int


@dataclass(frozen=True, repr=False)
class Delivery:
    """An exclusive local lease. The message is untrusted application input."""
    message: Message
    acceptance: Acceptance
    until: int
    _mailbox: Mailbox = field(repr=False)
    _token: str = field(repr=False)

    def finish(self):
        """After a durable application commit, remove this encrypted queue entry."""
        self._mailbox._finish(self.message.id, self._token, done=True)

    def release(self):
        """Keep the encrypted entry for another attempt."""
        self._mailbox._finish(self.message.id, self._token, done=False)


def _item(r):
    busy = r.get("busy", 0)
    state = "leased" if busy > clock() else r["device"]
    expires = min(r["at"] + 86400, r["until"], r.get("end", r["until"]))
    return MailItem(r["id"], r["at"], state, r["read"], expires, busy if busy > clock() else 0)


def _idle():
    pass


def _forget(db, row, state):
    db.db.execute("DELETE FROM device_mail WHERE slot=?", (row["slot"],))
    row.update(device=state, busy=0, holder="")
    db._store(row)


def stored(contact, revision, *, include_finished=False, until=None):
    require(integer(revision, 1))
    contact._operation("text")
    records = [_item(r) for r in contact._db._rows(contact.address)
               if r.get("device") and r["dir"] == "in" and r["rev"] == revision and
               (until is None or r["until"] == until) and (include_finished or
               r["device"] in ("staged", "checking", "ready"))]
    return sorted(records, key=lambda x: (x.at, x.id))


def discard(contact, revision, confirm):
    """Local-only removal, available even after revocation. Retain deduplication records."""
    require(integer(revision, 1) and hex_id(confirm))
    contact._operation("text")
    db = contact._db
    with db._write():
        r = db.row(contact.address, confirm, "in")
        require(r["kind"] == "text" and r["rev"] == revision and
                r.get("device") in ("staged", "checking", "ready") and r.get("busy", 0) <= clock(),
                "Select an unleased local entry in this exact revision")
        _forget(db, r, "discarded")


class Mailbox:
    """Use Contact.mailbox(expected_grant=...) on one durable text contact."""

    def __init__(self, contact, grant):
        contact._operation("text")
        grant.require(1)
        self._contact = contact
        self._db = contact._db
        self._grant = grant
        require(self._db.persistent and contact._client._checked_reads,
                "Device inbox requires a persistent journal with scoped inbox checks")
        self._box = SecretBox(bytes.fromhex(contact._me._index("device-inbox-v1")))

    def _row(self, message_id):
        r = self._db.row(self._contact.address, message_id, "in")
        require(r.get("device") and r["kind"] == "text", "Not a device inbox entry")
        self._db.require_grant(r, self._grant)
        if _item(r).expires <= clock():
            raise Denied("Message expired")
        return r

    def items(self, *, include_finished=False) -> list[MailItem]:
        """Local metadata only. A listing does not authorize release of a message."""
        require(type(include_finished) is bool)
        self._grant.require(1)
        return stored(self._contact, self._grant.rev, include_finished=include_finished,
                      until=self._grant.until)

    def _stage(self, row, packet):
        require(row["kind"] == "text" and tag(packet) == row["tag"])
        data = dumps({"slot": row["slot"], "packet": packet})
        require(len(data) <= 7000)
        if self._db.db.execute("SELECT count(*) FROM device_mail").fetchone()[0] >= 256:
            raise Denied("Device inbox full. Finish or discard older items first")
        self._db.db.execute("INSERT INTO device_mail VALUES(?,?)",
                            (row["slot"], bytes(self._box.encrypt(data))))
        row.update(device="staged", attempts_read=[])

    def _message(self, r):
        # Verify both the local storage binding and the original signed box.
        data = self._db.db.execute("SELECT envelope FROM device_mail WHERE slot=?", (r["slot"],)).fetchone()
        try:
            require(data and type(data[0]) is bytes and len(data[0]) <= 7040)
            obj = loads(self._box.decrypt(data[0]), 7000, compact=True)
        except (CryptoError, TypeError, ValueError):
            raise Rejected("Damaged device envelope") from None
        require(type(obj) is dict and set(obj) == {"slot", "packet"} and obj["slot"] == r["slot"])
        c = self._contact
        m = c._me._open(c.address, c._remote, obj["packet"])
        require(m.id == r["id"] and m.kind == "text" and m.at == r["at"] and
                tag(obj["packet"]) == r["tag"] and
                c._me._index("received", m.id, m.value) == r["text_binding"])
        return m

    def _collect(self, guard):
        c, g = self._contact, self._grant
        envelopes = {}
        batch = c._batch(g, checked=True, envelopes=envelopes)
        guard()
        self._db.claim(c.address, g, batch, False, guard=guard,
                       stage=lambda r: self._stage(r, envelopes[r["id"]]))
        result = []
        for message, _ in batch:
            guard()
            item = self._resolve(message.id, guard)
            if item.state in ("checking", "staged", "discarded"):
                raise Pending(item.id)
            result.append(item)
        return result, len(batch) == 4

    def sync(self, *, store_and_ack: bool) -> list[MailItem]:
        """Collect one batch of up to four. Acknowledge only after local commit."""
        require(store_and_ack is True, "Explicitly opt into encrypted storage and client reads")
        return self._collect(_idle)[0]

    def listen(self, *, store_and_ack: bool, seconds=300, reconnects=1, checks=8) -> LiveInbox:
        """Subscribe and collect when receive() or refresh() is explicitly called."""
        require(store_and_ack is True, "Explicitly opt into encrypted storage and client reads")
        return LiveInbox(self._contact, seconds=seconds, reconnects=reconnects, checks=checks,
                         expected_grant=self._grant, _mailbox=self)

    def _issue(self, mid, guard, *, previous=None):
        # A crash before the send also leaves a 'checking' record. Starting
        # another read then requires a signed negative observation and approval.
        c, g = self._contact, self._grant
        prior = self._row(mid)
        q = c._me._command(c.address, "read", target=mid)
        # Both contacts must support this exact text-only path before a read.
        # A sender may have cancelled or another device may already have won.
        status = _observe(c, g, prior, tag(q), repair=False)
        with self._db._write():
            guard()
            r = self._row(mid)
            if previous is None:
                if r["device"] != "staged":
                    return
            else:
                require(r["device"] == "checking" and r["attempts_read"] == previous
                        and len(previous) == 1 and r["issued"] + 180 < clock(),
                        "Retry unavailable or already requested")
            if status.match == "different":
                if previous is None:
                    _forget(self._db, r, "other-device")
                return
            require(status.match == "pending" and clock() < status.expires and
                    r["tag"] == prior["tag"] and abs(clock() - q["p"]["at"]) < 60)
            self._message(r)
            r["attempts_read"].append(tag(q))
            r.update(device="checking", issued=q["p"]["at"])
            self._db._store(r)
        guard()
        g.require(1)
        try:
            reply = c._submit(q)
        except (OSError, RelayError) as e:
            if isinstance(e, RelayError) and e.status not in (None, 408, 502, 503, 504):
                raise
            return  # Reconcile through the two relays before drawing any conclusion.
        require(proof(reply, c._pin, q, now=clock()) == {"id": mid, "state": "read"})

    def _check(self, r, guard):
        decisions = []
        for intent in reversed(r["attempts_read"]):
            guard()
            a = _observe(self._contact, self._grant, r, intent, repair=True)
            if a.confirmed:
                return a
            decisions.append(a.match)
        if "pending" in decisions:
            return None
        require(decisions and all(d == "different" for d in decisions))
        return a

    def _resolve(self, mid, guard):
        r = self._row(mid)
        if r["device"] == "staged":
            self._issue(mid, guard)
            r = self._row(mid)
        if r["device"] != "checking":
            return _item(r)
        a = self._check(r, guard)
        if a is None:
            return _item(self._row(mid))
        with self._db._write():
            guard()
            current = self._row(mid)
            if current["device"] == "checking" and current["attempts_read"] == r["attempts_read"]:
                require(a.expires > clock())
                if a.confirmed:
                    self._message(current)
                    current.update(device="ready", read=True, first=a.intent, end=a.expires)
                    self._db._store(current)
                else:
                    _forget(self._db, current, "other-device")
            return _item(current)

    def recover(self, message_id: str, *, store_and_ack: bool) -> MailItem:
        """Resume a durable entry. A previous uncertain read is only inspected."""
        require(store_and_ack is True)
        return self._resolve(message_id, _idle)

    def retry_read(self, message_id: str, *, confirm_id: str) -> MailItem:
        """One explicit retry after 180 seconds and a fresh negative observation."""
        require(hex_id(message_id) and confirm_id == message_id)
        r = self._row(message_id)
        require(r["device"] == "checking" and len(r["attempts_read"]) == 1 and
                r["issued"] + 180 < clock(), "Inspect first. Retry only once after 180 seconds")
        if self._check(r, _idle) is None:
            self._issue(message_id, _idle, previous=r["attempts_read"])
        return self._resolve(message_id, _idle)

    def acceptance(self, message_id: str) -> Acceptance:
        """Obtain a fresh signed, read-only observation under both current grants."""
        r = self._row(message_id)
        require(r["device"] in ("ready", "finished") and r["read"],
                "A reconciled device read is required first")
        a = _observe(self._contact, self._grant, r, r["first"], repair=False)
        require(a.confirmed and a.expires == r["end"], "Device read not confirmed")
        return a

    def take(self, message_id: str, *, seconds: int = 60) -> Delivery:
        """Revalidate both relays and lease one message to a local application."""
        require(integer(seconds, 5, 300), "Choose a lease from 5 to 300 seconds")
        r = self._row(message_id)
        if r["device"] != "ready" or r.get("busy", 0) > clock():
            raise Denied("No available local item with this ID")
        a = self.acceptance(message_id)
        token = identifier()
        with self._db._write():
            r = self._row(message_id)
            if r["device"] != "ready" or r.get("busy", 0) > clock():
                raise Denied("A different consumer claimed this entry")
            require(a.intent == r["first"] and a.tag == r["tag"] and a.expires == r["end"])
            message = self._message(r)
            until = min(clock()+seconds, _item(r).expires)
            if until <= clock()+2:
                raise Denied("Not enough time left for a lease")
            r.update(busy=until, holder=self._db.identity._index("holder", message_id, token))
            self._db._store(r)
        require(clock() < until)
        return Delivery(message, a, until, self, token)

    def _finish(self, mid, token, *, done):
        with self._db._write():
            r = self._row(mid)
            require(r["device"] == "ready" and r.get("busy", 0) > clock() and
                    r["holder"] == self._db.identity._index("holder", mid, token),
                    "The local lease ended or belongs to another consumer")
            if done:
                _forget(self._db, r, "finished")
            else:
                r.update(busy=0, holder="")
                self._db._store(r)
