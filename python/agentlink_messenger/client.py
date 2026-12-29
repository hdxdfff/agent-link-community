"""Explicit grants. No background activities, arbitrary providers or tool access."""
from __future__ import annotations

from dataclasses import dataclass
import time
from typing import Literal

from ._wire import (PINS, NAME, OFFICIAL, TYPE, Denied, LinkError, Pending, Rejected, RelayError,
                    address, clock, digest, dumps, endpoints, exact, hex_id, identifier,
                    check_order, integer, loads, ordered_query, proof, require, signed, tag)
from ._https import HTTPS
from . import talk as _talk
from .live import LiveInbox
from .cards import Contacts
from .meetings import Meetings
from .mailbox import Mailbox
from ._journal import Journal, _response
from .identity import Identity, Message, fingerprint
from .receipt import Receipt, _delivery
from .reply_window import ReplyWindow, describe
from .revocation import Revocation, verify_revocation

_MODES = {"text": TYPE["text"], "checksum": TYPE["request"] | TYPE["result"]}


@dataclass(frozen=True)
class Grant:
    rev: int
    until: int
    mask: int

    @classmethod
    def _parse(cls, d):
        exact(d, "rev until mask")
        require(integer(d["rev"]) and integer(d["until"]) and integer(d["mask"], 0, 15))
        return cls(**d)

    def require(self, mask):
        if not self.rev or self.mask != mask or self.until <= clock():
            raise Denied("Grant missing, expired or outside the requested scope")


def _handle(handle, pins):
    require(type(handle) is str and handle.isascii() and len(handle) <= 160)
    alias, sep, host = handle.lower().partition("@")
    require(sep and NAME.fullmatch(alias) and alias not in OFFICIAL)
    for name, (base, _) in pins.items():
        if base == "https://" + host:
            return alias, name
    raise Rejected("Unknown address domain")


class Messenger:
    """One local identity, one owner-scoped operation log.

    Omitting journal explicitly limits duplicate protection to this instance.
    Applications with durable effects should supply a private journal path.
    """

    def __init__(self, identity: Identity, *, journal=None, timeout=35, query_retries: int = 0,
                 reuse_connections: bool = True, checked_reads: bool = True, _test=None, _pair=None):
        require(isinstance(identity, Identity))
        require(integer(query_retries, 0, 2), "Choose 0, 1 or 2 read-only retries")
        self._query_retries = query_retries
        self.identity = identity
        self.address = identity.address
        self.fingerprint = identity.fingerprint
        require(type(reuse_connections) is bool and type(checked_reads) is bool)
        self._checked_reads = checked_reads
        self._owns_transport = _test is None
        self._pair = _pair
        if _pair is None:
            require(identity._network is None, "Use your approved relay pair to connect")
            self._pins, self._request = (PINS, HTTPS(timeout, reuse=reuse_connections)) if _test is None else _test
        else:
            from .peers import RelayPair
            require(type(_pair) is RelayPair and _test is None and checked_reads)
            _pair._owns(identity)
            self._pins = _pair.pins
            self._request = HTTPS(timeout, reuse=reuse_connections, _pair=_pair, _home=identity.home)
        address(self.address, self._pins)
        self._db = Journal(identity, journal)

    def close(self):
        try:
            self._db.close()
        finally:
            if self._owns_transport:
                self._request.close()

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()

    @property
    def meetings(self) -> Meetings:
        """A private introduction exchanges public addresses only."""
        require(self._pair is None, "Use a network-bound card on self-hosted relays")
        return Meetings(self)

    @property
    def contacts(self) -> Contacts:
        """Private shortcuts in this identity's journal. Selecting a pin never grants access."""
        return Contacts(self)

    def prune(self) -> int:
        """Explicitly delete local metadata older than 30 days."""
        return self._db.prune(clock())

    def _alias(self, handle, claim=None):
        require(self._pair is None, "Use a signed ALC2 card on private stations")
        alias, name = _handle(handle, self._pins)
        base, key = self._pins[name]
        path = "/v1/alias" if claim else "/v1/alias?id=" + alias
        response = self._request(base, path, dumps(claim) if claim else None)
        p = signed(loads(response, 1800), key, "alias", "name at alias addr")
        require(p["name"] == name and p["alias"] == alias and abs(p["at"] - clock()) < 90)
        require(address(p["addr"], self._pins)[0] == name)
        return p["addr"]

    def resolve(self, handle: str) -> str:
        """Resolve a signed alias. Confirm the full fingerprint independently."""
        return self._alias(handle)

    def publish_name(self, alias: str, *, confirm_public_handle: str) -> str:
        """Explicit permanent publication of one chosen name on the local relay."""
        if self.identity.home == "link":
            raise Denied("Link names use the Connect account directory")
        base, _ = self._pins[self.identity.home]
        require(type(alias) is str and NAME.fullmatch(alias) and alias not in OFFICIAL)
        handle = alias + "@" + base.removeprefix("https://")
        require(handle == confirm_public_handle, "Full public handle must be confirmed")
        command = self.identity._sign("claim", name=alias, src=self.address, at=clock(), id=identifier())
        require(self._alias(handle, command) == self.address)
        return handle

    def contact(self, peer: str, *, expected_fingerprint: str,
                mode: Literal["text", "checksum"] = "text") -> Contact:
        require(type(mode) is str and mode in _MODES, "Unknown contact scope")
        require(digest(expected_fingerprint) and
                fingerprint(peer, _pins=self._pins) == expected_fingerprint, "Contact fingerprint mismatch")
        return Contact(self, peer, mode)


class Contact:
    """Methods never operate on another contact's grants or messages."""

    def __init__(self, client, peer, mode):
        self._client = client
        self._me, self._db = client.identity, client._db
        self._home, self._remote = endpoints(self._me.address, peer, client._pins)
        self._base, self._pin = client._pins[self._home[0]]
        self._peer = peer
        self._mask = _MODES[mode]

    @property
    def address(self):
        return self._peer

    def _submit(self, query):
        return loads(self._client._request(self._base, "/v1/cmd", dumps(query)))

    def _expected(self, row):
        """Exact prior version. The relay still has to confirm that it is current."""
        g = Grant(row["rev"], row["until"], self._mask)
        self._db.require_grant(row, g)
        return g

    def _request(self, command, *, guard=None, retry_guard=None, **fields):
        # Fresh command per query. Replaying a recorded signed challenge is refused.
        remaining = self._client._query_retries if command in {"grant", "status", "inbox", "contact.inbox"} else 0
        while True:
            if guard is not None:
                guard()
            q = self._me._command(self._peer, command, **fields)
            try:
                return q, self._submit(q)
            except RelayError as e:
                if not remaining or e.status not in (None, 408, 502, 503, 504):
                    raise
                remaining -= 1
                time.sleep(0.4 * (self._client._query_retries - remaining))
                if retry_guard is not None:
                    retry_guard()

    def _call(self, command, **fields):
        q, response = self._request(command, **fields)
        return proof(response, self._pin, q, now=clock())

    def grant(self) -> Grant:
        return Grant._parse(self._call("grant"))

    def _live(self, row=None, prior=None):
        g = self.grant()
        g.require(self._mask)
        if prior is not None and prior != g:
            raise Denied("Grant changed during the operation")
        if row is not None:
            self._db.require_grant(row, g)
        return g

    def allow(self, *, seconds: int, expected_grant: Grant | None = None) -> Grant:
        """Establish one limited contact grant, never replace a live grant."""
        require(integer(seconds, 60, 86400), "Choose 60 to 86400 seconds")
        if self._client._pair is not None:
            # No fallback to unchecked legacy reads. Revocation must stay
            # available on the home relay even if the other station is down.
            self._client._pair.check(timeout=self._client._request.timeout)
        g = self.grant()
        if expected_grant is not None and (type(expected_grant) is not Grant or g != expected_grant):
            raise Denied("Grant changed during approval")
        if g.mask and g.until > clock():
            raise Denied("An active grant exists. Check it before replacing it")
        until = clock() + seconds
        reply = Grant._parse(self._call("allow", rev=g.rev, mask=self._mask, until=until))
        require(reply == Grant(g.rev + 1, until, self._mask))
        reply.require(self._mask)
        return reply

    def revoke(self, *, revision: int) -> Grant:
        """Revoke the exact selected revision, including after expiry."""
        require(integer(revision, 1))
        g = self.grant()
        if g.rev != revision or g.mask != self._mask:
            raise Denied("Grant changed. Inspect the current revision first")
        answer = Grant._parse(self._call("cut", rev=revision))
        require(answer == Grant(revision + 1, 0, 0))
        return answer

    def revoke_with_receipt(self, *, expected_grant: Grant) -> Revocation:
        """End only the selected revision. The signed receipt contains public metadata."""
        require(type(expected_grant) is Grant and expected_grant.mask == self._mask and
                integer(expected_grant.rev, 1, 2**53-2) and integer(expected_grant.until, 1)
                and integer(expected_grant.mask, 1, 15))
        if self.grant() != expected_grant:
            raise Denied("Grant changed. Inspect the current revision first")
        q, receipt = self._request("cut", rev=expected_grant.rev)
        proof(receipt, self._pin, q, now=clock())
        packet = dumps(dict(format="agentlink.revoke.1", query=q, receipt=receipt))
        return verify_revocation(packet, _pins=self._client._pins)

    def _operation(self, kind):
        if not TYPE[kind] & self._mask:
            raise Denied("Operation outside the selected scope")

    def lookup(self, key: str) -> str | None:
        """Retrieve an original send ID from this contact's local journal."""
        item = self._db.find(self._peer, key)
        if item is not None:
            self._operation(item["kind"])
            return item["id"]
        return None

    def pending_ids(self) -> list[str]:
        """List unconfirmed local sends or cancellations. No network traffic."""
        return self._db.pending(self._peer, self._mask)

    def reply_window(self, message_id: str, *, cadence: int, usual: int,
                     latest: int | None = None) -> ReplyWindow:
        """Display a local reply estimate for a text send. No I/O outside the journal.

        Pass the peer's stated wake cadence, usual response time and optional
        upper estimate in seconds. Check current permissions separately before
        any live operation. This does not look for an application answer.
        """
        self._operation("text")
        row = self._db.row(self._peer, message_id, "out")
        require(row["kind"] == "text", "Choose an outgoing text message")
        return describe(row, cadence, usual, usual if latest is None else latest, clock())

    def retire_pending(self, message_id: str, *, confirm_unknown: str) -> None:
        """Unblock this contact without declaring success or cancelling a send.

        Check status first. Only use if accepting an unresolved operation. Its
        original key remains reserved. Never retry its content with a new key.
        """
        require(hex_id(message_id) and confirm_unknown == message_id,
                "Confirm the full unresolved ID")
        row = self._db.row(self._peer, message_id, "out")
        self._operation(row["kind"])
        self._db.retire(self._peer, message_id)

    def check_storage(self, message_id: str):
        """Query a closed private station about my original local reservation."""
        from .station_records import lookup
        require(hex_id(message_id))
        return lookup(self, original_id=message_id)

    def check_arrival(self, sender_record: bytes, *, expected_code: str):
        """Query only this local station for the other owner's signed envelope tag."""
        from .station_records import lookup
        return lookup(self, sender_record=sender_record, expected_code=expected_code)

    def refusal(self, message_id: str):
        """Recover the exact signed refusal locally, including after grant closure."""
        from .station_records import refusal
        pair = self._client._pair
        require(pair is not None and hex_id(message_id))
        row = self._db.row(self._peer, message_id, "out")
        require(row.get("refusal"), "No signed refusal recorded for this ID")
        result = refusal(pair, dumps(row["refusal"]))
        require((result.id, result.tag) == (message_id, row["tag"]))
        return result

    def status(self, message_id: str) -> Receipt:
        """Verify a fresh signed receipt against the original local encrypted envelope."""
        r = self._db.row(self._peer, message_id, "out")
        self._operation(r["kind"])
        if r.get("refusal"):
            from .station_records import StationRefused
            raise StationRefused(self.refusal(message_id))
        def query():
            q, response = self._request("status", guard=lambda: self._live(r), target=r["id"])
            receipt = _delivery(q, response, self._client._pins, clock(), expected_tag=r["tag"])
            check_order(r["checked"], receipt.checked_at)
            g = self._live(r)
            self._db.commit(self._peer, g, receipt)
            return receipt

        return ordered_query(r["checked"], query)

    def _send(self, kind, value, key, *, parent="", expected=None, prior=None, talk=None, guard=None):
        self._operation(kind)
        g = self._live(prior=prior)
        packet = self._me._seal(self._peer, self._remote[2], kind, value, parent)
        body_tag = self._me._index("content", kind, value, parent)
        fresh, row = self._db.reserve(self._peer, key, g, packet["p"], tag(packet), body_tag,
                                      expected, talk=talk, guard=guard)
        if not fresh:
            return self.status(row["id"])
        # Durable reservation precedes network I/O. Never resend on an ambiguous result.
        attempted = False
        try:
            self._live(row, g)
            if talk and not talk["opens"] <= clock() < talk["until"] - 15:
                raise Denied("The invitation expired before submission")
            if guard is not None:
                guard()
            attempted = True
            answer = self._submit(packet)
            if (self._client._pair is not None and type(answer) is dict and
                    type(answer.get("p")) is dict and answer["p"].get("kind") == "station.refused"):
                from .station_records import StationRefused, refusal
                result = refusal(self._client._pair, dumps(answer), sent=packet)
                self._db.record_refusal(self.address, result, answer)
                raise StationRefused(result)
            receipt = _delivery(packet, answer, self._client._pins, clock(), expected_tag=row["tag"])
            self._live(row, g)
            self._db.commit(self._peer, g, receipt)
            return receipt
        except Denied:
            if not attempted and guard is not None and talk:
                # A stop arrived after reservation but before any submission.
                # Preserve the slot while unblocking unrelated outbound work.
                self._db.retire(self._peer, row["id"])
            raise
        except (LinkError, OSError):
            raise Pending(row["id"]) from None

    def send(self, text: str, *, key: str, allow_legacy_request: bool = False,
             expected_grant: Grant | None = None) -> Receipt:
        """Send text. Explicit consent is required for the legacy /ask and /later requests."""
        require(type(text) is str and text.strip() and len(text) <= 4000, "Expected nonempty text")
        require(type(key) is str and not key.startswith(("talk:v1:", "host:v1:")), "Reserved operation key")
        require(type(allow_legacy_request) is bool)
        if text.startswith("/talk "):
            raise Denied("Use ask() with a signed invitation")
        if text.startswith(("/ask ", "/later ")) and not allow_legacy_request:
            raise Denied("Legacy request requires explicit approval")
        require(expected_grant is None or type(expected_grant) is Grant)
        return self._send("text", text, key, prior=expected_grant)

    def wait_invitation(self, *, expected_grant: Grant, seconds: int = 120, checks: int = 8,
                        realtime: bool = True, stop=None) -> _talk.Invitation | None:
        """Wait for one unacknowledged first offer. Use seconds=0 for one immediate check."""
        from .request_session import wait_invitation
        return wait_invitation(self, expected_grant=expected_grant, seconds=seconds, checks=checks,
                               realtime=realtime, stop=stop)

    def request_sessions(self):
        """Local metadata for just this contact. Does not claim or approve anything."""
        from .request_session import previous_requests
        return previous_requests(self)

    def request_session(self, session: str):
        """Local, finite request plan for one signed responder session."""
        from .request_session import RequestSession
        return RequestSession(self, session)

    def responder(self, *, key: str):
        """Local, finite owner session for this verified text contact."""
        from .service import Responder
        return Responder(self, key=key)

    def service_runs(self):
        """List local service checkpoints for this contact only."""
        from .service import previous_runs
        return previous_runs(self)

    def invitation(self, message: Message) -> _talk.Invitation:
        """Verify a claimed invitation offline. This does not acknowledge or ask."""
        return _talk.invitation(self, message)

    def ask(self, invitation: _talk.Invitation, question: str, *, confirm_booking: str) -> Receipt:
        """After acknowledgement, check the exact approved turn and send one question."""
        return _talk.ask(self, invitation, question, confirm_booking=confirm_booking)

    def question_id(self, session: str, turn: int) -> str | None:
        """Retrieve the original outbound ID from this local conversation."""
        self._operation("text")
        row = self._db.find(self.address, _talk._slot(session, turn))
        return row["id"] if row and row.get("talk") else None

    def open_questions(self) -> list[dict]:
        """Local index of unexpired, unconfirmed turns. Never queries or resends."""
        self._operation("text")
        waiting = []
        at = clock()
        for r in self._db._rows(self.address):
            if r["dir"] != "out" or not r.get("talk") or r.get("retired") or r["cancellation"]:
                continue
            t = r["talk"]
            if min(t["until"], r["until"]) <= at or r["state"] not in ("pending", "queued", "delivered", "read"):
                continue
            if r.get("matched") and self._db.row(self.address, r["matched"], "in")["read"]:
                continue
            waiting.append(dict(session=t["session"], turn=t["turn"], question=r["id"],
                                revision=r["rev"], until=t["until"], last_known_state=r["state"]))
        return sorted(waiting, key=lambda r: (r["until"], r["turn"]))

    def answer(self, request_id: str, candidate: Message) -> _talk.Answer:
        """Check one response against both relays and the local encrypted journal."""
        return _talk.answer(self, request_id, candidate)

    def confirm_answer_read(self, request_id: str) -> bytes | None:
        """Resolve a lost acknowledgement with a fresh two-relay check.

        Only an already matched reply from this journal is eligible. Never send
        a read acknowledgement or re-deliver a question. Return a new proof
        after both reads, or None while one of them is unconfirmed.
        """
        self._operation("text")
        row = self._db.row(self.address, request_id, "out")
        require(row.get("talk") and row.get("matched") and not row["cancellation"],
                "Check the matching answer first")
        reply = self._db.row(self.address, row["matched"], "in")
        g = self._live(row)
        link, proof = _talk._bound(self, row, reply, g)
        self._live(row, g)
        if not link.read_code:
            return None
        if not reply["read"]:
            self._db.mark_read(self.address, reply["id"], g)
        return proof

    def request_checksum(self, nonce: str, *, key: str,
                         expected_grant: Grant | None = None) -> Receipt:
        """Request a fixed checksum. The argument is 32 lowercase hex characters."""
        require(hex_id(nonce), "Expected 32 lowercase hex characters")
        require(expected_grant is None or type(expected_grant) is Grant)
        return self._send("request", {"service": "sha256", "nonce": nonce}, key,
                          expected=_response(nonce), prior=expected_grant)

    def reply_checksum(self, message_id: str) -> Receipt:
        """One reply per authenticated, acknowledged request. No shell, model or URL."""
        self._operation("result")
        r = self._db.row(self._peer, message_id, "in")
        g = self._live(r)
        require(r["read"] and r["kind"] == "request" and digest(r["expected"]))
        return self._send("result", {"digest": r["expected"]}, "reply/" + message_id,
                          parent=message_id, prior=g)

    def checksum_exchange(self, *, revision: int):
        """Open the local exchange slot for an exact version. This never grants access."""
        from .checksum_exchange import ChecksumExchange
        return ChecksumExchange(self, revision=revision)

    def acknowledge_checksum(self, message_id: str) -> None:
        """Send one staged service read, then confirm it at both homes.

        A second call only checks the recorded intent. For restart recovery use
        the same persistent journal and confirm_checksum_read().
        """
        from .checksum_read import acknowledge
        acknowledge(self, message_id)

    def confirm_checksum_read(self, message_id: str) -> bool:
        """Check a recorded read attempt. Never send or acknowledge a message."""
        from .checksum_read import confirm
        return confirm(self, message_id)

    def exchange_receipt(self, request_id: str, result_id: str, *, role: Literal["request", "result"]):
        """Observe both existing reads. The role selects the message this identity sent."""
        from .exchange_receipt import observe
        return observe(self, request_id, result_id, role=role)

    def confirm_exchange_closure(self, data: bytes):
        """Attach a signed zero-grant observation. Never change either grant."""
        from .exchange_receipt import confirm_closure
        return confirm_closure(self, data)

    def cancel(self, message_id: str) -> Receipt:
        """Confirm current status and permissions, attempt once and re-read the proof."""
        current = self.status(message_id)
        if current.state not in ("queued", "delivered") or current.expires <= clock():
            raise Denied("Delivery cannot be cancelled")
        r = self._db.row(self._peer, message_id, "out")
        g = self._live(r)
        self._db.mark_cancel(self._peer, g, message_id)
        try:
            self._live(r, g)
            self._call("cancel", target=message_id)
        except Denied:
            raise
        except (LinkError, OSError):
            pass
        try:
            return self.status(message_id)
        except Denied:
            raise
        except (LinkError, OSError):
            raise Pending(message_id) from None

    def _batch(self, g, *, checked=False, envelopes=None):
        if checked:
            g.require(self._mask)
            try:
                q, receipt = self._request("contact.inbox", relay=self._pin, mask=g.mask,
                                           until=g.until, rev=g.rev,
                                           retry_guard=lambda: self._live(prior=g))
            except RelayError as e:
                if e.status == 403:
                    raise Denied("The inbox grant has changed or the relay refused it") from None
                raise
            d = exact(proof(receipt, self._pin, q, now=clock()), "rev mask until items")
            actual = Grant._parse({k: d[k] for k in ("rev", "mask", "until")})
            require(actual == g and abs(receipt["p"]["at"] - q["p"]["at"]) < 60,
                    "Unexpected inbox scope")
            g.require(self._mask)
            packets = d["items"]
        else:
            packets = self._call("inbox", retry_guard=lambda: self._live(prior=g))
        require(type(packets) is list and len(packets) <= 4)
        batch = []
        for packet in packets:
            m = self._me._open(self._peer, self._remote, packet)
            self._operation(m.kind)
            batch.append((m, tag(packet)))
            if envelopes is not None:
                envelopes[m.id] = packet
        require(len({m.id for m, _ in batch}) == len(batch))
        self._live(prior=g)
        return batch

    def stored_mail(self, *, revision: int):
        """List local device item metadata, including after withdrawal. No plaintext."""
        from .mailbox import stored
        return stored(self, revision)

    def discard_mail(self, *, revision: int, confirm_id: str):
        """Remove one local envelope. Does not revoke a grant or notify either relay."""
        from .mailbox import discard
        discard(self, revision, confirm_id)

    def mailbox(self, *, expected_grant: Grant) -> Mailbox:
        """Open the opt-in, durable text inbox for this one grant. No network calls."""
        require(type(expected_grant) is Grant and integer(expected_grant.rev, 1) and
                integer(expected_grant.until, 1) and integer(expected_grant.mask, 1, 1))
        return Mailbox(self, expected_grant)

    def receive(self, *, include_claimed: bool = False) -> list[Message]:
        """Claim up to four verified items. This does not send a read acknowledgement.

        Explicit recovery can re-present claimed items. Use message.id as a unique
        key in the consuming application's own transaction before acknowledging.
        """
        require(type(include_claimed) is bool)
        return self._receive(include_claimed)

    def listen(self, *, seconds: int = 300, reconnects: int = 1, checks: int = 8,
               expected_grant: Grant | None = None) -> LiveInbox:
        """Create a bounded receive-only subscription. Use as a context manager."""
        require(expected_grant is None or type(expected_grant) is Grant)
        return LiveInbox(self, seconds=seconds, reconnects=reconnects, checks=checks, expected_grant=expected_grant)

    def _receive(self, include_claimed, *, prior=None, guard=None):
        checked = self._client._checked_reads and prior is not None
        g = prior if checked else self._live(prior=prior)
        batch = self._batch(g, checked=checked)
        if guard is not None:
            guard()
        return self._db.claim(self._peer, g, batch, include_claimed, guard=guard)

    def acknowledge(self, message_id: str) -> None:
        """Acknowledge only a message previously claimed under this same grant."""
        r = self._db.row(self._peer, message_id, "in")
        self._operation(r["kind"])
        if r.get("device"):
            raise Denied("Use the device inbox to reconcile this read")
        if r.get("service_read") and not r["read"]:
            if not self.confirm_checksum_read(message_id):
                raise Pending(message_id)
            return
        if r.get("request_run"):
            raise Denied("Use the approved request session to check this read")
        if r["read"]:
            self._live(r)
            return
        checked = self._client._checked_reads
        g = self._expected(r) if checked else self._live(r)
        if not any(m.id == message_id and t == r["tag"] for m, t in self._batch(g, checked=checked)):
            raise Pending(message_id)
        try:
            if r["kind"] in ("request", "result"):
                # Use the same durable slot even for the original read API.
                # Old homes need no new endpoint on the successful path.
                from .checksum_read import reserve
                cmd = self._me._command(self.address, "read", target=message_id)
                reserve(self, r, g, cmd)
                self._live(r, g)
                info = proof(self._submit(cmd), self._pin, cmd, now=clock())
            else:
                info = self._call("read", target=message_id)
            require(info == {"id": message_id, "state": "read"})
            self._live(r, g)
            self._db.mark_read(self._peer, message_id, g)
        except Denied:
            raise
        except (LinkError, OSError):
            raise Pending(message_id) from None
