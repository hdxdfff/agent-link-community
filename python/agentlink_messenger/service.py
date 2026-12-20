"""Bounded owner sessions. One prior contact grant, one run, up to three questions."""
from __future__ import annotations

from contextlib import nullcontext
import threading
import time
from typing import Callable

from . import _serve_wire as wire
from . import runtime as execution
from ._owner_store import RunLog, ServiceState
from ._serve_wire import Capacity
from ._wire import (PINS, Denied, LinkError, Pending, RelayError, clock, dumps,
                    hex_id, identifier, integer, ordered_utc, require, tag)
from .client import Contact, Grant
from .conversation import Conversation, _chain, verify_conversation
from .receipt import _delivery


def _owner(c):
    require(isinstance(c, Contact) and c._mask == 1 and c._db.persistent,
            "Select a text-only contact and an encrypted persistent journal")
    if c._client._pins is PINS:
        require(c._home[0] == "summit" and c._remote[0] == "link",
                "The hosted Python responder uses Summit with a Link contact")


def previous_runs(c: Contact) -> list[ServiceState]:
    """Local records for this verified contact. Does not talk to a relay."""
    _owner(c)
    return RunLog.list(c)


def _check_grant(g):
    require(type(g) is Grant and integer(g.rev, 1) and integer(g.until, 1) and integer(g.mask),
            "Select the exact previously reviewed text grant")
    g.require(1)


class Responder:
    """An owner-selected contact and stable local idempotency key. Never resumes inference."""

    def __init__(self, contact: Contact, *, key: str):
        _owner(contact)
        self._log = RunLog(contact, key)
        self._c = contact

    def capacity(self, *, turns: int = 1) -> Capacity:
        """Signed home-relay estimate. Does not claim or book anything."""
        return wire.capacity(self._c, turns)

    def status(self) -> ServiceState:
        return self._log.state()

    def export(self) -> bytes:
        """Local signed proof of completed pairs only, including an empty stopped prefix."""
        return self._log.export()

    def _close(self):
        reservation = self._log.release_intent()
        if reservation is not None:
            try:
                record = wire.release(self._c, reservation)
            except (LinkError, OSError):
                # A timeout may mean the reservation was already claimed or submitted.
                # The durable 'unconfirmed' state is visible. Never infer a remote stop.
                pass
            else:
                self._log.released(record)
        return self._log.finish()

    def stop(self, *, confirm_id: str) -> ServiceState:
        """Fence new work locally and request release of this exact pending booking, once."""
        self._log.cancel(confirm_id)
        return self._close()

    def reconcile(self, *, confirm_id: str) -> ServiceState:
        """After a crash, collect an existing read pair and close. No writes to the network."""
        log, c = self._log, self._c
        r = log.load()
        plan = r["plan"]
        require(hex_id(confirm_id) and plan["p"]["id"] == confirm_id,
                "Confirm this exact local operator ID")
        if r["end"] is not None:
            return self.status()
        if r["phase"] == "read":
            return log.finish(observed=r)
        require(r["phase"] in ("submitting", "submitted"), "No submitted round to check. Inspect or stop this run")
        log.guard()
        prior, _, _ = _chain(plan, r["rounds"], log.pins)
        g = Grant(plan["p"]["rev"], r["grant_until"], 1)
        c._live(prior=g)
        item, turn = wire.evidence(c, plan, r["opening"], prior, r["claim"]["p"],
                                   r["reply"], r["reply_tag"], log.guard)
        c._live(prior=g)
        return log.finish(observed=r, recovered=(item, turn.code))

    def run(self, runtime: execution.Handler | execution.Ollama, *, expected_grant: Grant,
            turns: int = 1, seconds: int = 300, realtime: bool = True,
            notify: Callable[[ServiceState], None] | None = None,
            stop: threading.Event | None = None) -> Conversation:
        """Block for a bounded session. Notify callbacks get metadata only.

        All messages, including a validly signed question, are untrusted. The
        trusted handler runs under your local account. Select a dedicated runtime.
        """
        c, log = self._c, self._log
        _check_grant(expected_grant)
        require(integer(turns, 1, 3) and integer(seconds, 180, 900))
        require(type(realtime) is bool)
        require(notify is None or callable(notify))
        require(stop is None or isinstance(stop, threading.Event))
        if stop is not None and stop.is_set():
            raise Denied("Cancelled before authorization")
        if expected_grant.until < clock()+seconds:
            raise Denied("The requested session exceeds the text grant")
        c._live(prior=expected_grant)
        if not self.capacity(turns=turns).enough:
            raise Denied("Insufficient signed reply capacity. Check the owner capacity before trying later")
        policy, weights = execution.prepare(runtime, identifier())
        c._live(prior=expected_grant)
        at = clock()
        plan = c._me._sign("talk.authorize", src=c._me.address, dst=c.address, id=identifier(),
                           at=at, rev=expected_grant.rev, until=at+seconds, turns=turns, policy=policy)
        log.start(plan, expected_grant)
        runner = _Session(log, expected_grant, plan, runtime, weights, notify, stop)
        try:
            with ordered_utc(at, stop):
                runner.run(realtime)
        finally:
            runner.history.clear()
            self._close()
        return verify_conversation(self.export(), _pins=log.pins)


class _Session:
    def __init__(self, log, grant, plan, runtime, weights, notify, stop):
        self.log, self.c, self.grant = log, log.c, grant
        self.plan = plan
        self.runtime, self.weights = runtime, weights
        self.notify, self.stop = notify, stop
        self.until = plan["p"]["until"]
        self.expires = time.monotonic() + self.until - time.time()
        self.prior, self.history = [], []

    def guard(self, margin=0):
        if self.stop is not None and self.stop.is_set():
            raise Denied("The service was cancelled")
        if clock()+margin >= self.until or time.monotonic()+margin >= self.expires:
            raise Denied("The session deadline was reached")
        self.log.guard()

    def _live(self, margin=0):
        self.guard(margin)
        self.c._live(prior=self.grant)
        self.guard(margin)

    def _wait(self, seconds):
        end = time.monotonic() + max(0, seconds)
        while True:
            self.guard()
            left = end-time.monotonic()
            if left <= 0:
                return
            time.sleep(min(left, 0.35))

    def _wait_open(self, opens):
        # A sleep tracks the monotonic clock. A booking uses signed UTC. After a
        # small clock correction (e.g. on a VM) wait again, never send early.
        cutoff = time.monotonic() + max(0, opens-time.time()) + 3
        while True:
            self.guard(15)
            remaining = opens-time.time()
            if remaining > 0:
                if time.monotonic() >= cutoff:
                    raise Denied("Check this device's clock before opening another invitation")
                self._wait(min(remaining+0.02, 1))
                continue
            self._live(15)
            if clock() >= opens:
                return
            if time.monotonic() >= cutoff:
                raise Denied("The invitation is still in the future on this device")

    def _poll(self, action, *, wait_hint=False):
        # Only read-only candidate/status queries. Never repeat a model or a write.
        faults = 0
        for n in range(128):
            self.guard()
            try:
                result = action()
            except RelayError as e:
                if e.status not in (None, 408, 502, 503, 504) or faults >= 2:
                    raise
                faults += 1
                self._wait(faults)
            else:
                if result is not None:
                    return result
                faults = 0
                if wait_hint and self.stream is not None:
                    self._hint()
                else:
                    self._wait(min(8, 1.5 + n))
        raise Denied("No eligible signed event within this session")

    def _hint(self):
        # Hints can shorten the wait, but cannot identify or claim a question.
        # Periodic durable reconciliation also covers a dropped last notification.
        stream = self.stream
        stream._catchup = False
        limit = time.monotonic()+25
        while True:
            self.guard(15)
            delay = min(0.40, limit-time.monotonic())
            if delay <= 0 or stream._changed(delay):
                return

    def _notify(self, state):
        if self.notify is not None:
            self.notify(state)

    def run(self, realtime):
        self._notify(self.log.state())
        self.guard(59)
        listener = self.c.listen(seconds=self.until-clock(), reconnects=2,
                                 expected_grant=self.grant) if realtime else nullcontext()
        with listener as self.stream:
            for i in range(1, self.plan["p"]["turns"]+1):
                self._round(i)

    def _round(self, i):
        c, log = self.c, self.log
        previous = self.prior[-1].code if self.prior else ""
        self._live(59)
        q = wire.reserve(c, self.plan, self.until, i, previous)
        log.advance("reserving", reservation=q)
        self.guard(15)
        opening, slot, token, text = wire.activate(c, self.plan, q, i, previous)
        require(slot["until"] <= self.until)
        if self.prior:
            require(slot["other"] == self.prior[0].requester_revision and
                    slot["opens"] > self.prior[-1].confirmed_at, "Contact changed between turns")
        self.until = slot["until"]
        self.expires = min(self.expires, time.monotonic()+self.until-time.time())
        log.advance("offering", opening=opening, until=self.until)
        self._wait_open(slot["opens"])
        invitation = c._send("text", text, f"host:v1:{log.session}:{i}",
                             prior=self.grant, guard=lambda: self.guard(15))
        if invitation.state not in ("delivered", "read"):
            raise Pending(invitation.id)
        self._notify(log.advance("listening", invitation=invitation.id))
        seen = {}
        meta, question = self._poll(lambda: wire.candidate(c, slot, token, seen, self.guard), wait_hint=True)
        self._live(15)
        claim = wire.query(c, "agent.take", **meta)
        log.advance("claiming", claim=claim, question=meta["target"])
        self.guard(15)
        ticket = wire.confirm(c, claim, "working")
        log.advance("claimed")

        def guard():
            self.guard(5)
            if clock()+5 >= meta["deadline"]:
                raise Denied("Reply slot expired")

        def verify():
            guard()
            wire.confirm(c, wire.query(c, "agent.check", **meta, ticket=ticket), "working")
            guard()

        verify()
        self._notify(log.advance("invoking"))
        answer = execution.invoke(self.runtime, self.weights, question, self.history,
                                  meta["deadline"], guard, verify)
        verify()
        packet = c._me._seal(c.address, c._remote[2], "text", "↪ Agent · " + answer)
        reply_id, reply_tag = packet["p"]["id"], tag(packet)
        finish = wire.query(c, "agent.finish", **meta, ticket=ticket, packet=dumps(packet).decode())
        log.advance("submitting", finish=finish, reply=reply_id, reply_tag=reply_tag)
        guard()
        try:
            wire.confirm(c, finish, "submitted", reply_id)
        except RelayError as e:
            if e.status not in (None, 408, 502, 503, 504):
                raise
            # The relay may have accepted it. Query the exact original once. No resubmit.
            self._status(reply_id, reply_tag)

        def delivered():
            r = self._status(reply_id, reply_tag)
            return r if r in ("delivered", "read") else None

        state = self._poll(delivered)
        self._live()
        ack_known = False
        try:
            ack = c._call("read", target=meta["target"])
        except RelayError as e:
            if e.status not in (None, 408, 502, 503, 504):
                raise
            # If this acknowledgement reached the relay, agent.receipt will
            # prove it after the partner's read. Never generate a second read.
        else:
            require(ack == {"id": meta["target"], "state": "read"})
            ack_known = True
        self._notify(log.advance("submitted", ack_known=ack_known))
        if state != "read":
            self._poll(lambda: True if self._status(reply_id, reply_tag) == "read" else None)
        self._live()
        item, turn = wire.evidence(c, self.plan, opening, self.prior, meta, reply_id, reply_tag, self.guard)
        self._live()
        self.prior.append(turn)
        self.history.append([question, answer])
        self._notify(log.advance("read", evidence=item, code=turn.code))

    def _status(self, reply_id, reply_tag):
        self.guard()
        q, r = self.c._request("status", guard=self.guard, target=reply_id)
        receipt = _delivery(q, r, self.log.pins, clock(), expected_tag=reply_tag)
        require(receipt.state in ("queued", "delivered", "read"),
                "Reply no longer deliverable")
        self.guard()
        return receipt.state
