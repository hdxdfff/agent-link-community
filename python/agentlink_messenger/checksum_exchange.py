"""One approved checksum exchange for a contact on a dedicated grant.

Every step is in the foreground. The journal binds the role and one incoming
message before an ACK. Its operation slots reserve the two outgoing IDs on
the respective devices. No identity or secret is transferred between them.
"""
from __future__ import annotations

from dataclasses import dataclass
import time

from ._wire import clock, digest, dumps, identifier, integer, require
from .client import Grant
from .exchange_receipt import ExchangeSide, observe

_ROLES = ("request", "result")


@dataclass(frozen=True)
class ExchangeStep:
    """A local checkpoint. A signed pair requires the other operator's file."""
    role: str
    revision: int
    until: int
    phase: str
    request_id: str | None
    result_id: str | None
    observation: ExchangeSide | None


class ChecksumExchange:
    """A single-purpose exchange. A new grant always requires new approval."""

    def __init__(self, contact, *, revision: int):
        contact._operation("request")
        contact._operation("result")
        require(contact._db.persistent, "Use a persistent journal for a two-party exchange")
        require(integer(revision, 1))
        self._c = contact
        self._rev = revision
        self._db = contact._db
        self._scope = self._db.scope(contact.address)
        self._key = "exchange:v1:" + str(revision)

    def _find(self):
        item = self._db.db.execute("SELECT record FROM checksum_runs WHERE scope=?",
                                   (self._scope,)).fetchone()
        if item is None:
            return None
        return self._db.checksum_record(self._scope, item[0])

    def _save(self, r):
        cipher = bytes(self._db.key.encrypt(dumps(r)))
        require(len(cipher) <= 1024)
        self._db.db.execute("INSERT OR REPLACE INTO checksum_runs VALUES(?,?)",
                            (self._scope, cipher))

    def _record(self):
        r = self._find()
        require(r and r["rev"] == self._rev, "No such approved exchange on this device")
        return r

    def approve(self, *, role: str, expected_grant: Grant) -> None:
        """Bind one role to one exact current service grant. No send, ACK or grant change."""
        require(role in _ROLES and type(expected_grant) is Grant and expected_grant.rev == self._rev)
        g = self._c._live(prior=expected_grant)
        require(g.until <= clock() + 1200, "Use a dedicated grant of at most 20 minutes")
        with self._db._write():
            g.require(12)
            last = self._find()
            if last is None:
                require(self._db.db.execute("SELECT count(*) FROM checksum_runs").fetchone()[0] < 8192,
                        "Review old checksum authorizations and prune expired entries")
            require(last is None or last["rev"] < self._rev,
                    "Another exchange exists for this grant. Resume the original")
            require(not any(r["rev"] == self._rev for r in self._db._rows(self._c.address)),
                    "Grant already used on this device. Check the original journal")
            self._save(dict(format="checksum.1", owner=self._db.owner, scope=self._scope, role=role,
                            rev=g.rev, until=g.until, nonce=identifier() if role == "request" else "",
                            incoming=""))

    @property
    def role(self):
        return self._record()["role"]

    @property
    def grant(self):
        r = self._record()
        return Grant(r["rev"], r["until"], 12)

    def _inbound(self, role, g, wait, parent):
        c = self._c
        r = self._record()
        if not r["incoming"]:
            # A new subscription begins with a checked inbox snapshot. Only
            # restart recovery needs to look up a previously claimed message.
            old = any(row["rev"] == g.rev and row["dir"] == "in" for row in self._db._rows(c.address))
            items = c._receive(True, prior=g) if old or not wait else []
            if not items and wait:
                end = time.monotonic() + wait
                with c.listen(seconds=wait, reconnects=1, checks=4, expected_grant=g) as listener:
                    items = listener.receive(timeout=0)
                    if not items:
                        remaining = min(end-time.monotonic(), g.until-clock()) - 1
                        if remaining > 0:
                            items = listener.receive(timeout=remaining)
                # A lost last hint is not proof of an empty durable inbox.
                if not items and clock() < g.until:
                    items = c._receive(True, prior=g)
            if not items:
                return None
            require(len(items) == 1, "Mixed inbox. No read or reply sent")
            msg = items[0]
            incoming = "result" if role == "request" else "request"
            require(msg.kind == incoming and msg.parent == parent, "Unexpected service message")
            with self._db._write():
                latest = self._record()
                g.require(12)
                require(latest == r, "Another process selected this request. Resume the original")
                row = self._db.row(c.address, msg.id, "in")
                self._db.require_grant(row, g)
                require(row["kind"] == incoming and row.get("parent", "") == parent and not row["read"]
                        and not row.get("service_read"), "A different consumer claimed the message")
                row["exchange_bound"] = True
                self._db._store(row)
                r["incoming"] = msg.id
                self._save(r)
        mid = r["incoming"]
        raw = self._db.row(c.address, mid, "in")
        self._db.require_grant(raw, g)
        require(raw.get("exchange_bound") is True
                and raw["kind"] == ("result" if role == "request" else "request")
                and raw.get("parent", "") == parent)
        if not raw["read"]:
            # Once an intent exists this will only query its outcome.
            c.acknowledge_checksum(mid)
        else:
            require(digest(raw.get("service_read")), "Read belongs to another path")
        return mid

    def advance(self, *, wait: int = 0) -> ExchangeStep:
        """Advance at most this exchange. Wait up to 300 s for a message.

        Zero performs a foreground inbox check without a socket. A result
        sender can also wait up to 15 s for its matching read. Network call
        timeouts are separate and the original grant is checked throughout.
        """
        require(integer(wait, 0, 300) and (wait == 0 or wait >= 10))
        c, role = self._c, self.role
        # Both branches start with a live check of this exact grant at the home.
        g = self.grant
        g.require(12)

        def step(phase, q=None, s=None, record=None):
            return ExchangeStep(role, g.rev, g.until, phase, q, s, record)

        if role == "request":
            sent = c.request_checksum(self._record()["nonce"], key=self._key, expected_grant=g)
            require(sent.state in ("queued", "delivered", "read"), "Request no longer pending")
            q = sent.id
            s = self._inbound(role, g, wait, q)
            if not s:
                return step("waiting_result", q)
        else:
            q = self._inbound(role, g, wait, "")
            if not q:
                return step("waiting_request")
            sent = c.reply_checksum(q)
            s = sent.id
            for pause in ((1, 2, 4, 8) if wait else ()):
                if sent.client_read or sent.state not in ("queued", "delivered") or clock() + pause >= g.until:
                    break
                time.sleep(pause)
                sent = c.status(s)
            if not sent.client_read:
                require(sent.state in ("queued", "delivered"), "Result no longer pending")
                return step("waiting_read", q, s)
        # A status fetched during this same foreground step already contains
        # the four read signatures. The observation checks it against both homes.
        prior = sent if sent.client_read and sent._file else None
        record = observe(c, q, s, role=role, prior=prior)
        require((record.revision, record.role, record.request_id, record.result_id) ==
                (g.rev, role, q, s))
        return step("observed", q, s, record)
