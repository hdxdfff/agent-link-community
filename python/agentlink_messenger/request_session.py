"""Finite, locally approved questions for one authenticated responder session."""
from __future__ import annotations

from contextlib import nullcontext
from dataclasses import asdict, dataclass
import threading
import time

from nacl.exceptions import CryptoError
from nacl.secret import SecretBox

from . import talk
from ._wire import (PINS, Denied, Pending, Rejected, RelayError, clock, digest, dumps, integer,
                    loads, ordered_utc, proof, require, tag)
from .acceptance import _observe
from .client import Contact, Grant
from .conversation import export_requester
from .identity import Message
from .service import _check_grant

_DONE = ("complete", "stopped")
_LIMIT = 64000


@dataclass(frozen=True)
class RequestState:
    """Metadata only. A submitted question has its own independent delivery status."""
    session: str
    code: str
    phase: str
    approved: int
    confirmed: int
    until: int
    question_id: str | None
    events: tuple[tuple[str, int], ...]
    erased: bool


def _state(r):
    p = r["plan"]
    return RequestState(p["session"], r["code"], r["phase"], p["turns"], len(r["proofs"]),
                        p["until"], r.get("question"), tuple(map(tuple, r["events"])),
                        r["questions"] is None)


def previous_requests(c: Contact) -> list[RequestState]:
    require(isinstance(c, Contact) and c._mask == 1 and c._db.persistent)
    items = []
    scope = c._db.scope(c.address)
    rows = c._db.db.execute("SELECT slot,record FROM request_runs WHERE scope=?", (scope,))
    for slot, data in rows:
        require(digest(slot) and type(data) is bytes and len(data) <= _LIMIT + 40)
        box = SecretBox(bytes.fromhex(c._me._index("request-data/v1", slot)))
        try:
            session = loads(box.decrypt(data), _LIMIT)["plan"]["session"]
        except (KeyError, ValueError, CryptoError, TypeError):
            raise Rejected("Invalid request journal") from None
        req = RequestSession(c, session)
        require(req._slot == slot)
        items.append(req.status())
    return sorted(items, key=lambda row: row.events[-1][1], reverse=True)


def _compact(inv):
    # Keep the original invitation and its routing fields in the encrypted journal.
    return asdict(inv)


def _original(d):
    return talk.Invitation(**{**d, "message": Message(**d["message"])})


def _request_contact(c):
    require(isinstance(c, Contact) and c._mask == 1 and c._db.persistent and c._client._checked_reads,
            "Use an authenticated text-only contact and a persistent scoped journal")
    if c._client._pins is PINS:
        require(c._home[0] == "link" and c._remote[0] == "summit",
                "Use a Link requester and a verified Summit responder")


def wait_invitation(c, *, expected_grant, seconds, checks, realtime, stop):
    """Wait for one authenticated first offer. Never send, acknowledge or approve."""
    _request_contact(c)
    _check_grant(expected_grant)
    require(integer(seconds) and (seconds == 0 or 10 <= seconds <= 300))
    require(integer(checks, 1, 16) and type(realtime) is bool)
    require(stop is None or isinstance(stop, threading.Event))
    span = min(expected_grant.until-clock(), seconds)
    require(not seconds or span >= 10, "Insufficient time for an invitation")
    end = time.monotonic() + max(0, span)
    cancel = stop if stop is not None else threading.Event()

    def guard():
        expected_grant.require(1)
        if cancel.is_set():
            raise Denied("Invitation wait cancelled")
        if seconds and time.monotonic() >= end:
            raise Denied("Invitation wait ended before claim")

    guard()
    opened = c.listen(seconds=span, expected_grant=expected_grant, checks=checks) if realtime and span else nullcontext()
    with opened as stream:
        for attempt in range(checks):
            guard()
            batch = c._batch(expected_grant, checked=True)
            guard()
            if batch:
                require(len(batch) == 1, "Use a dedicated contact with one first invitation")
                message = batch[0][0]
                def validate():
                    guard()
                    inv = c.invitation(message)
                    require(inv.turn == 1, "Use resume for an existing session")
                    require(not talk._received(c, message).get("request_run"),
                            "Check the original request session")
                    guard()

                claimed = c._db.claim(c.address, expected_grant, batch, True, guard=validate)
                require(claimed == [message], "No unconsumed invitation in this journal")
                return c.invitation(message)
            if not seconds or attempt+1 == checks:
                break
            if stream is not None:
                stream._catchup = False
            wake = min(end, time.monotonic() + (20 if stream is not None else 3))
            while True:
                if time.monotonic() >= end:
                    return None
                guard()
                delay = min(0.4, wake-time.monotonic())
                if delay <= 0:
                    break
                if stream is None:
                    cancel.wait(delay)
                elif stream._changed(delay):
                    break
    return None


class RequestSession:
    """One local grant for exact questions and one signed session. Never chooses an action from a reply."""

    def __init__(self, contact: Contact, session: str):
        _request_contact(contact)
        require(digest(session))
        self._c = contact
        self._db = contact._db
        self._session = session
        self._slot = contact._me._index("request/v1", contact.address, session)
        self._box = SecretBox(bytes.fromhex(contact._me._index("request-data/v1", self._slot)))

    def _seal(self, r):
        packet = dumps(r)
        require(len(packet) <= _LIMIT)
        return bytes(self._box.encrypt(packet))

    def _load(self):
        row = self._db.db.execute("SELECT record FROM request_runs WHERE slot=? AND scope=?",
                                  (self._slot, self._db.scope(self._c.address))).fetchone()
        require(row is not None, "No local approval for this contact and session")
        try:
            data = row[0]
            require(type(data) is bytes and len(data) <= _LIMIT + 40)
            r = loads(self._box.decrypt(data), _LIMIT)
        except (ValueError, CryptoError, TypeError):
            raise Rejected("Invalid request journal") from None
        p = r["plan"]
        require(p["session"] == self._session and p["src"] == self._c._me.address
                and p["dst"] == self._c.address and self._code(p) == r["code"])
        if r["questions"] is not None:
            require(self._commit(r["questions"]) == p["commitment"])
        return r

    def _commit(self, questions):
        return self._c._me._index("request-questions/v1", self._slot, list(questions))

    def _code(self, p):
        return self._c._me._index("request-plan/v1", self._slot, p)

    @staticmethod
    def _confirm(r, code):
        require(digest(code) and code == r["code"], "Confirm this exact local request plan")

    def _guard(self, r, stop):
        p = r["plan"]
        if stop is not None and stop.is_set():
            raise Denied("Request paused or timed out")
        if r["phase"] in _DONE or not p["start"] <= clock() < p["until"]:
            raise Denied("Request stopped or outside its approval interval")
        if self._load()["version"] != r["version"]:
            raise Denied("Request changed. Check its current status")

    def _live(self, r, stop):
        self._guard(r, stop)
        g = self._c._live(prior=Grant._parse(r["plan"]["grant"]))
        self._guard(r, stop)
        return g

    def _update(self, r, phase, **values):
        # Called only in a local write transaction, after a version check.
        after = dict(r, version=r["version"]+1, phase=phase, **values)
        after["events"] = r["events"] + [[phase, clock()]]
        updated = self._db.db.execute("UPDATE request_runs SET record=? WHERE slot=?",
                                      (self._seal(after), self._slot))
        require(updated.rowcount == 1)
        return after

    def _move(self, r, phase, stop, **values):
        with self._db._write():
            self._guard(r, stop)
            return self._update(r, phase, **values)

    def authorize(self, first: talk.Invitation, *, questions, expected_grant: Grant,
                  confirm_booking: str, until: int) -> RequestState:
        """Approve one fixed sequence locally. No message, receipt or inference is sent here."""
        c = self._c
        _check_grant(expected_grant)
        require(type(first) is talk.Invitation and type(questions) in (list, tuple))
        items = tuple(questions)
        require(1 <= len(items) <= 3)
        for text in items:
            talk._public(text, 480)
            require(not text.startswith(("/", "↗", "↪")), "Commands cannot be questions")
        first_live = c.invitation(first.message)
        require(first_live == first and first_live.turn == 1 and first_live.turns == len(items)
                and first_live.session == self._session and digest(confirm_booking)
                and first_live.booking == confirm_booking and first_live.revision == expected_grant.rev,
                "Check the first signed invitation, grant and exact number of questions")
        first = first_live
        row = talk._received(c, first.message)
        require(not row["read"] and not row.get("device"), "Choose a fresh invitation")
        c._live(row, expected_grant)
        now = clock()
        require(integer(until, now+16, min(expected_grant.until, first.until)))
        plan = dict(src=c._me.address, dst=c.address, session=first.session, grant=asdict(expected_grant),
                    owner_rev=first.owner_revision, booking=first.booking, invitation=first.message.id,
                    commitment=self._commit(items), turns=len(items), start=now, until=until)
        value = dict(plan=plan, code=self._code(plan), version=1, phase="ready", questions=list(items),
                     proofs=[], answers=[], cards=[_compact(first)], events=[["ready", now]])
        with self._db._write():
            expected_grant.require(1)
            require(not c.pending_ids(), "Resolve the previous submission before authorizing a plan")
            fresh = talk._received(c, first.message)
            require(not fresh["read"] and not fresh.get("device") and not fresh.get("request_run")
                    and c.question_id(first.session, 1) is None and clock() < until-15)
            created = self._db.db.execute("INSERT OR IGNORE INTO request_runs VALUES(?,?,?)",
                                         (self._slot, self._db.scope(c.address), self._seal(value)))
            require(created.rowcount == 1, "Already approved. Reopen the original request plan")
        return _state(value)

    def status(self) -> RequestState:
        """Inspect only local metadata, even after expiry or revocation."""
        r = self._load()
        if r["phase"] == "sending":
            r["question"] = self._c.question_id(self._session, len(r["proofs"])+1)
        return _state(r)

    def stop(self, *, confirm_code: str) -> RequestState:
        """Stop future work on this device. In-flight submissions may still be delivered."""
        with self._db._write():
            r = self._load()
            self._confirm(r, confirm_code)
            if r["phase"] not in _DONE:
                r = self._update(r, "stopped")
        return _state(r)

    def forget_text(self, *, confirm_code: str) -> RequestState:
        """Remove question and answer bodies from the current terminal record. Keep proof and tombstone."""
        with self._db._write():
            r = self._load()
            self._confirm(r, confirm_code)
            require(r["phase"] in _DONE, "Finish or stop before forgetting local text")
            if r["questions"] is not None:
                r = self._update(r, r["phase"], questions=None, answers=[], pending_text=None)
        return _state(r)

    def answers(self, *, confirm_code: str) -> tuple[str, ...]:
        """Read the verified prefix with the original grant. Never interpret response text as instructions."""
        r = self._load()
        self._confirm(r, confirm_code)
        require(r["questions"] is not None, "Text no longer retained")
        p = r["plan"]
        if not p["start"] <= clock() < p["until"]:
            raise Denied("The local answer window ended")
        grant = self._c._live(prior=Grant._parse(p["grant"]))
        if r["proofs"]:
            self._check_previous(r, grant)
        require(self._load()["version"] == r["version"] and p["start"] <= clock() < p["until"],
                "Request changed or expired")
        return tuple(r["answers"])

    def export(self) -> bytes:
        """Export signed reads only. Does not include local questions or responses."""
        r = self._load()
        require(r["proofs"], "No confirmed answer yet")
        cards = [_original(d) for d in r["cards"][:len(r["proofs"])]]
        return export_requester(cards, [dumps(v) for v in r["proofs"]], _pins=self._c._client._pins)

    def _refresh(self, r, inv, grant):
        current, _, previous = talk._parse(self._c, inv.message)
        p = r["plan"]
        require(inv == current and current.turn == len(r["proofs"])+1
                and current.session == self._session and current.turns == p["turns"]
                and current.revision == grant.rev and current.owner_revision == p["owner_rev"])
        if current.turn == 1:
            require(current.booking == p["booking"] and current.message.id == p["invitation"])
        else:
            require(previous == self._link(r).read_code, "The previous signed read changed")
        return current

    def _link(self, r):
        latest = r["proofs"][-1]
        return talk._verify(latest, self._c._client._pins)

    def _check_previous(self, r, grant):
        previous = self._link(r)
        link, _ = talk._bound(self._c, self._db.row(self._c.address, previous.request_id, "out"),
                              self._db.row(self._c.address, previous.reply_id, "in"), grant)
        require(link.read_code == previous.read_code, "Previous signed read changed")

    def _next(self, r, grant, stop, *, invitation):
        c = self._c
        batch = c._batch(grant, checked=True)
        self._guard(r, stop)
        if invitation:
            # The peer may have withdrawn even when the inbox is empty.
            # Check the previous signed pair after the local grant recheck
            # and before claiming anything or waiting for a new invitation.
            self._check_previous(r, grant)
            self._guard(r, stop)
        if not batch:
            return None
        require(len(batch) == 1, "Use a dedicated contact. Resolve unrelated messages separately")
        message = batch[0][0]
        require(message.kind == "text" and message.parent == "" and type(message.value) is str)
        prefix = "↗ Agent Link · " if invitation else talk._HEADER
        require(message.value.startswith(prefix), "Unexpected message. No acknowledgement sent")

        def validate():
            self._guard(r, stop)
            if invitation:
                self._refresh(r, c.invitation(message), grant)

        # Invitation validation runs inside the local claim so a different session
        # cannot displace unrelated messages. No network access inside validate().
        claimed = self._db.claim(c.address, grant, batch, True, guard=validate)
        require(claimed == [message], "Use only this request journal and device")
        return message

    def _issue_read(self, r, grant, stop, *, invitation):
        c = self._c
        mid = r["cards"][-1]["message"]["id"] if invitation else r["reply"]
        q = c._me._command(c.address, "read", target=mid)
        previous = self._db.row(c.address, mid, "in")
        self._guard(r, stop)
        first = _observe(c, grant, previous, tag(q), repair=False)
        require(first.match == "pending", "Already read on another device")
        phase = "reading_invitation" if invitation else "reading_reply"
        with self._db._write():
            self._guard(r, stop)
            source = self._db.row(c.address, mid, "in")
            self._db.require_grant(source, grant)
            require(source == previous and not source["read"] and not source.get("device")
                    and not source.get("request_run") and clock() < first.expires)
            source["request_run"] = self._slot
            self._db._store(source)
            r = self._update(r, phase, intent=tag(q), read_id=mid)
        # The intent is durable. A disconnect or restart can only check this
        # exact read. It must never silently send a second read or question.
        self._live(r, stop)
        try:
            reply = c._submit(q)
        except (OSError, RelayError) as e:
            if isinstance(e, RelayError) and e.status not in (None, 408, 502, 503, 504):
                raise
            raise Pending(mid) from None
        require(proof(reply, c._pin, q, now=clock()) == {"id": mid, "state": "read"})
        return r

    def _finish_read(self, r, grant, stop):
        c = self._c
        mid = r["read_id"]
        current = self._db.row(c.address, mid, "in")
        self._db.require_grant(current, grant)
        require(current.get("request_run") == self._slot and not current.get("device"))
        self._guard(r, stop)
        result = _observe(c, grant, current, r["intent"], repair=True)
        if result.match == "pending":
            raise Pending(mid)
        require(result.confirmed, "The signed read belongs to another device")
        with self._db._write():
            self._guard(r, stop)
            source = self._db.row(c.address, mid, "in")
            require(source == current and clock() < result.expires)
            source["read"] = True
            self._db._store(source)
            phase = "approved" if r["phase"] == "reading_invitation" else "confirming"
            return self._update(r, phase)

    def _send(self, r, grant, stop):
        c = self._c
        inv = self._refresh(r, _original(r["cards"][-1]), grant)
        require(not c.question_id(inv.session, inv.turn), "Question already allocated")
        require(clock() < r["plan"]["until"]-15, "Insufficient time for an approved reply")
        r = self._move(r, "sending", stop)

        def permit():
            self._guard(r, stop)
            if clock() >= r["plan"]["until"] - 15:
                raise Denied("Question approval expired before submission")

        item = talk.ask(c, inv, r["questions"][inv.turn-1], confirm_booking=inv.booking,
                        _guard=permit)
        require(item.state in ("queued", "delivered", "read"))
        return self._move(r, "awaiting_reply", stop, question=item.id)

    def _resume_send(self, r, grant, stop):
        c = self._c
        inv = _original(r["cards"][-1])
        q = self._db.find(c.address, talk._slot(self._session, inv.turn))
        require(q, "No original submission ID. Stop and review this plan")
        self._db.require_grant(q, grant)
        # No call to ask(), including after a crash between intent and submit.
        require(q.get("talk") and q["talk"]["booking"] == inv.booking
                and not q["cancellation"] and not q.get("retired"))
        selector = inv.message.value.split("\n/talk ")[1].split(" ")[0]
        value = "/talk " + selector + " " + r["questions"][inv.turn-1]
        require(q["input"] == c._me._index("content", "text", value, ""))
        status = c.status(q["id"])
        require(status.state in ("queued", "delivered", "read"), "Question is no longer live")
        return self._move(r, "awaiting_reply", stop, question=status.id)

    def _finish_reply(self, r, stop):
        c = self._c
        self._guard(r, stop)
        evidence = c.confirm_answer_read(r["question"])
        if not evidence:
            raise Pending(r["reply"])
        link = talk.verify_answer_link(evidence, expected_booking=r["cards"][-1]["booking"],
                                       request_id=r["question"], reply_id=r["reply"],
                                       _pins=c._client._pins)
        require(link.read_code and link.requester == c._me.address and link.owner == c.address)
        proofs = r["proofs"] + [loads(evidence, 8000)]
        export_requester([_original(d) for d in r["cards"]], [dumps(v) for v in proofs],
                         _pins=c._client._pins)
        phase = "complete" if len(proofs) == r["plan"]["turns"] else "awaiting_invitation"
        return self._move(r, phase, stop, proofs=proofs, answers=r["answers"]+[r["pending_text"]],
                          pending_text=None)

    def advance(self, *, confirm_code: str, stop: threading.Event | None = None) -> RequestState:
        """Send one approved question OR collect one answer. Empty inbox returns unchanged.

        Drive from local events or a bounded wait. Treat Pending as an uncertain
        prior operation. A later advance checks its ID. No model runs locally.
        """
        r = self._load()
        self._confirm(r, confirm_code)
        require(stop is None or isinstance(stop, threading.Event))
        if r["phase"] in _DONE:
            return _state(r)
        fence = _Deadline(r["plan"]["until"], stop)
        with ordered_utc(r["events"][-1][1], fence):
            return _state(self._advance(r, fence))

    def _advance(self, r, stop):
        c = self._c
        self._guard(r, stop)
        if r["phase"] in ("awaiting_reply", "awaiting_invitation"):
            # contact.inbox signs the exact approved scope and revision.
            # _batch verifies it and checks live authority again before claim.
            grant = Grant._parse(r["plan"]["grant"])
        else:
            grant = self._live(r, stop)
        if r["phase"] == "sending":
            return self._resume_send(r, grant, stop)
        if r["phase"] == "awaiting_invitation":
            m = self._next(r, grant, stop, invitation=True)
            if m is None:
                return r
            inv = self._refresh(r, c.invitation(m), grant)
            r = self._move(r, "ready", stop, cards=r["cards"]+[_compact(inv)], question=None)
        if r["phase"] == "ready":
            inv = self._refresh(r, _original(r["cards"][-1]), grant)
            require(clock() < r["plan"]["until"]-15, "Question window nearly closed")
            # Prove this exact booking is still active before consuming the invitation.
            talk._review(c, grant, dict(booking=inv.booking, other=inv.owner_revision,
                                         until=inv.until, opens=inv.opens))
            r = self._issue_read(r, grant, stop, invitation=True)
        if r["phase"] == "awaiting_reply":
            m = self._next(r, grant, stop, invitation=False)
            if m is None:
                return r
            answer = c.answer(r["question"], m)
            require(answer.turn == len(r["proofs"])+1 and answer.session == self._session)
            r = self._move(r, "matched", stop, pending_text=answer.text, reply=m.id)
        if r["phase"] == "matched":
            r = self._issue_read(r, grant, stop, invitation=False)
        if r["phase"] in ("reading_invitation","reading_reply"):
            r = self._finish_read(r, grant, stop)
        if r["phase"] == "approved":
            return self._send(r, grant, stop)
        require(r["phase"] == "confirming")
        return self._finish_reply(r, stop)

    def run(self, *, confirm_code: str, realtime: bool = True, checks: int = 16,
            stop: threading.Event | None = None, notify=None) -> RequestState:
        """Follow this approved plan in the foreground. One inbox check per wake.

        A signed hint can shorten a wait. No socket frame can authorize work.
        Reaching the inbox budget pauses the plan. Use status() before resuming.
        """
        require(type(realtime) is bool and integer(checks, 1, 32))
        require(stop is None or isinstance(stop, threading.Event))
        require(notify is None or callable(notify))
        r = self._load()
        self._confirm(r, confirm_code)
        if r["phase"] in _DONE:
            return _state(r)
        fence = _Deadline(r["plan"]["until"], stop)
        with ordered_utc(r["events"][-1][1], fence):
            self._guard(r, fence)
            span = r["plan"]["until"]-clock()
            listener = self._c.listen(seconds=span, checks=checks, reconnects=1,
                        expected_grant=Grant._parse(r["plan"]["grant"])) if realtime and span >= 10 else nullcontext()
            with listener as stream:
                # Up to three outbound operations plus at most one recovery step.
                for _ in range(checks+4):
                    waiting = r["phase"] in ("awaiting_invitation", "awaiting_reply")
                    if waiting:
                        if checks == 0:
                            return _state(r)
                        checks -= 1
                    before, previous = r["version"], r["phase"]
                    r = self._advance(r, fence)
                    if notify and r["version"] != before:
                        notify(_state(r))
                    if r["phase"] in _DONE:
                        return _state(r)
                    if not checks:
                        return _state(r)
                    progress = r["version"] != before
                    if progress and (stream is None or previous in ("sending", "confirming", "reading_reply")):
                        # Recovering an older submission may have missed the
                        # next arrival before this socket opened. Catch up now.
                        continue
                    # A new question or read just crossed our open socket.
                    # Its follow-up can only arrive after that step. Wait
                    # briefly for the signed hint, then check even on silence.
                    if stream is not None:
                        stream._catchup = False
                    delay = 6 if progress else (20 if stream is not None else 3)
                    limit = time.monotonic() + delay
                    while True:
                        self._guard(r, fence)
                        remaining = min(0.4, limit-time.monotonic())
                        if remaining <= 0:
                            break
                        if stream is None:
                            fence.wait(remaining)
                        elif stream._changed(remaining):
                            break
        return _state(r)


class _Deadline:
    """A rollback cannot extend a foreground run's local monotonic deadline."""

    def __init__(self, until, stop):
        self.expires = time.monotonic() + max(0, until-time.time())
        self.event = stop if stop is not None else threading.Event()

    def is_set(self):
        return self.event.is_set() or time.monotonic() >= self.expires

    def wait(self, span):
        self.event.wait(min(span, max(0, self.expires-time.monotonic())))
        return self.is_set()
