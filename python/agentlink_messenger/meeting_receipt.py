"""Offline verification of a one-use contact introduction.

A meeting only links signing addresses. It does not attest to a legal person,
prove independence, verify delivery of the comparison codes or authorize mail.
"""
from __future__ import annotations

from dataclasses import dataclass
import hmac

from ._wire import (PINS, address, b64, digest, dumps, endpoints, exact,
                    hex_id, loads, proof, raw, require, sha, signed, tag)
from .identity import _exclusive, fingerprint
from .exchange_receipt import ExchangeMatch, verify_exchange

_LIMIT = 7600
_FORMAT = "agentlink.meet.1"
_FIELDS = {"meet.offer": "until", "meet.join": "room", "meet.view": "room",
           "meet.confirm": "room join", "meet.cancel": "room"}


def _parse(locator):
    require(type(locator) is str and len(locator) <= 56 and locator.isascii())
    parts = locator.split(".")
    require(len(parts) == 3 and parts[0] == "ALM1" and parts[1] in PINS,
            "Enter the exact ALM1 invitation from your contact")
    return parts[1], raw(parts[2]).hex()


def _locator(offer):
    return "ALM1." + address(offer["p"]["src"])[0] + "." + b64(bytes.fromhex(tag(offer)))


def _checked(q, kind):
    exact(q, "p sig")
    p = exact(q["p"], "src key kind id at " + _FIELDS[kind])
    signed(q, address(p["src"])[1], kind, "src id at " + _FIELDS[kind])
    require(hex_id(p["id"]))
    if kind == "meet.offer":
        require(type(p["until"]) is int and p["until"] == p["at"] + 600)
    else:
        require(digest(p["room"]))
        if kind == "meet.confirm":
            require(digest(p["join"]))
    return p


def _participants(first, second):
    a, b = endpoints(first, second)
    require(len(set(a[1:] + b[1:])) == 4)


def _code(role, room, join):
    require(role in ("host", "guest"))
    return sha(("AgentLink/Meet/1\n" + role + "\n" + room + "\n" + tag(join)).encode("ascii"))


def _matches(provided, expected):
    require(digest(provided) and hmac.compare_digest(provided, expected),
            "The other person's full comparison code did not match. Do not confirm")


def _record(q, receipt):
    out = dumps(dict(format=_FORMAT, query=q, receipt=receipt))
    require(len(out) <= _LIMIT)
    return out


def _pair_fields(offer, join, host):
    a = _checked(offer, "meet.offer")
    require(address(a["src"])[0] == host)
    if join is not None:
        b = _checked(join, "meet.join")
        _participants(a["src"], b["src"])
        require(b["room"] == tag(offer) and a["id"] != b["id"])
        require(a["at"] - 120 <= b["at"] < a["until"])


def _inspect(record, home, *, current, preview=False, _archive_pins=None):
    require(_archive_pins is None or (current is None and not preview))
    pins = PINS if _archive_pins is None else _archive_pins
    # Pin the relay independently of any address supplied in its body.
    d = exact(loads(record, _LIMIT), "format query receipt")
    require(d["format"] == _FORMAT and type(home) is str and home in pins)
    q = d["query"]
    if preview:
        p = exact(exact(q, "p")["p"], "at id room kind")
        require(p["kind"] == "meet.preview" and hex_id(p["id"]) and digest(p["room"]) and type(p["at"]) is int)
    else:
        p = exact(q, "p sig")["p"]
        require(type(p) is dict and type(p.get("kind")) is str and p["kind"] in _FIELDS)
        p = _checked(q, p["kind"])
    body = proof(d["receipt"], pins[home][1], q, now=current)
    t = d["receipt"]["p"]["at"]
    require(abs(t - p["at"]) <= 60)
    if p["kind"] == "meet.cancel":
        exact(body, "cancelled room")
        require(body["cancelled"] is True and p["room"] == body["room"])
        return body
    exact(body, "offer" if preview else "offer join host guest")
    offer, join = body["offer"], body.get("join")
    _pair_fields(offer, join, home)
    a = offer["p"]
    room = tag(offer)
    require(a["at"] - 60 <= t < a["until"])
    if current is not None:
        require(a["at"] - 60 <= current < a["until"], "Invitation expired or device clock differs")
    if p["kind"] == "meet.offer":
        require(offer == q and join is None)
    else:
        require(p["room"] == room and a["at"] - 120 <= p["at"] < a["until"])
    if preview:
        return body
    role = "host" if p["src"] == a["src"] else "guest"
    ids = {a["id"]}
    if join is None:
        require(role == "host" and body["host"] is None and body["guest"] is None)
    else:
        b = join["p"]
        require(p["src"] in (a["src"], b["src"]) and b["at"] <= t + 60)
        ids.add(b["id"])
        for side, peer in (("host", a), ("guest", b)):
            if body[side] is None:
                continue
            c = _checked(body[side], "meet.confirm")
            require(c["src"] == peer["src"] and c["room"] == room and c["join"] == tag(join))
            require(max(a["at"], b["at"]) - 120 <= c["at"] < a["until"] and c["at"] <= t + 60)
            require(c["id"] not in ids)
            ids.add(c["id"])
    if p["kind"] == "meet.join":
        require(q == join and body["host"] is None and body["guest"] is None)
    if p["kind"] == "meet.confirm":
        require(q == body[role])
    if p["kind"] == "meet.view":
        require(p["id"] not in ids)
    return body


@dataclass(frozen=True, repr=False)
class MeetingReceipt:
    """Four signed steps, one signed relay proof, and an optional distinct view query."""
    role: str
    code: str
    host_fingerprint: str
    guest_fingerprint: str
    observed_at: int
    signatures: int
    _record: bytes

    def to_bytes(self):
        return self._record

    def save(self, path):
        """Create a new private evidence file. Never modifies another file."""
        _exclusive(path, self._record)


def verify_meeting(record: bytes) -> MeetingReceipt:
    """Verify historical evidence offline. This API cannot import a contact."""
    return _verify_meeting(record, PINS)


def _verify_meeting(record, pins):
    require(type(record) is bytes)
    d = exact(loads(record, _LIMIT), "format query receipt")
    p = exact(exact(d["receipt"], "p sig")["p"], "key kind for at body")
    home = next((k for k, (_, key) in pins.items() if p["key"] == key), None)
    state = _inspect(record, home, current=None, _archive_pins=pins)
    require(state.get("host") and state.get("guest"), "Both signatures are required")
    query = d["query"]["p"]
    require(query["kind"] in ("meet.view", "meet.confirm"))
    a, b = (state[k]["p"]["src"] for k in ("offer", "join"))
    role = "host" if query["src"] == a else "guest"
    return MeetingReceipt(role, _code(role, tag(state["offer"]), state["join"]),
                          fingerprint(a), fingerprint(b), p["at"],
                          5 + int(query["kind"] == "meet.view"), _record(d["query"], d["receipt"]))


def match_meetings(first: bytes, second: bytes, *, host_code: str, guest_code: str):
    """Require opposite observations of the same transcript and independent comparison inputs."""
    return _match_meetings(first, second, host_code, guest_code, PINS)


def _match_meetings(first, second, host_code, guest_code, pins):
    a, b = _verify_meeting(first, pins), _verify_meeting(second, pins)
    require({a.role, b.role} == {"host", "guest"}, "Two opposite observations are required")
    host, guest = (a, b) if a.role == "host" else (b, a)
    _matches(host_code, host.code)
    _matches(guest_code, guest.code)
    docs = [loads(x._record, _LIMIT)["receipt"]["p"]["body"] for x in (host, guest)]
    require(loads(docs[0]) == loads(docs[1]), "The two records cover different introductions")
    return host, guest


@dataclass(frozen=True, repr=False)
class ContactExchange:
    """Two address owners in both records. No inference of ownership or causation."""
    host: MeetingReceipt
    guest: MeetingReceipt
    exchange: ExchangeMatch

    @property
    def requester_role(self):
        return "host" if self.exchange.request.requester_fingerprint == self.host.host_fingerprint else "guest"


def verify_contact_exchange(meeting_a: bytes, meeting_b: bytes, exchange_a: bytes, exchange_b: bytes,
                            *, host_code: str, guest_code: str, exchange_code: str) -> ContactExchange:
    """Match participants across an introduction and a closed service exchange, entirely offline.

    The introduction grants nothing. Matching identities and consistent timestamps
    do not imply that a particular introduction authorized a later interaction.
    """
    host, guest = match_meetings(meeting_a, meeting_b, host_code=host_code, guest_code=guest_code)
    pair = verify_exchange(exchange_a, exchange_b, expected_code=exchange_code, require_closed=True)
    step = pair.request
    require({host.host_fingerprint, host.guest_fingerprint} ==
            {step.requester_fingerprint, step.responder_fingerprint},
            "The service exchange involved different contacts")
    require(max(host.observed_at, guest.observed_at) <= min(step.request_read_at, step.result_read_at,
                                                           step.observed_at, pair.result.observed_at),
            "The service receipts predate the introduction or the home clocks disagree")
    return ContactExchange(host, guest, pair)
