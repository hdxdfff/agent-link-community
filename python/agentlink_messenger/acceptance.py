"""Proof that a specific read was first, without the message or its contents."""
from __future__ import annotations

from dataclasses import dataclass, field

from ._wire import (PINS, check_order, clock, digest, dumps, endpoints, exact, hex_id,
                    integer, loads, proof, require, signed, stamp_time, tag)
from .identity import _exclusive


@dataclass(frozen=True)
class Acceptance:
    """Four verified signatures for an observation. No claim about application processing."""
    id: str
    tag: str
    intent: str
    recipient: str
    sender: str
    checked_at: int
    expires: int
    match: str
    recorded: bool
    _proof: bytes = field(repr=False, compare=False)

    @property
    def signatures(self):
        return 4

    @property
    def confirmed(self):
        return self.match == "confirmed" and self.recorded

    def to_bytes(self):
        require(self.confirmed and self._proof, "Obtain a fresh acceptance proof first")
        return self._proof

    def save(self, path):
        """Save an explicit historical observation, never a repair command."""
        _exclusive(path, self.to_bytes())


_FIELDS = "src dst id at relay rev until target tag intent repair"


def _check(query, receipt, pins, current, *, service_part=None):
    p = query.get("p") if type(query) is dict else None
    require(type(p) is dict)
    (here, reader, _), (there, _, _) = endpoints(p.get("src"), p.get("dst"), pins)
    if service_part is None:
        op = "readback"
        p = signed(query, reader, "contact.readback", _FIELDS)
    else:
        require(service_part in ("request", "result"))
        op = "service.readback"
        p = signed(query, reader, "contact.service.readback", _FIELDS + " part")
        require(p["part"] == service_part)
    local, remote = pins[here][1], pins[there][1]
    require(p["relay"] == local and integer(p["rev"], 1) and stamp_time(p["until"]))
    require(hex_id(p["id"]) and hex_id(p["target"]) and p["id"] != p["target"])
    require(digest(p["tag"]) and digest(p["intent"]) and integer(p["repair"], 0, 1))
    response = exact(proof(receipt, local, query, now=current), "hop witness recorded")
    require(integer(response["recorded"], 0, 1))
    hop, witness = response["hop"], response["witness"]
    h = signed(hop, local, "hop", "op from to at nonce tag version claim")
    require(h["op"] == op and h["from"] == here and h["to"] == there)
    require(h["tag"] == tag(query) and hex_id(h["nonce"]) and h["claim"] == "")
    require(integer(h["version"], 1) and h["version"] == p["rev"])
    d = exact(proof(witness, remote, hop, now=current), "target tag match expires")
    require(d["target"] == p["target"] and d["tag"] == p["tag"])
    match, recorded = d["match"], bool(response["recorded"])
    require(match in ("pending", "confirmed", "different"))
    require(not (recorded and match == "pending"))
    require(not (p["repair"] and match == "confirmed" and not recorded))
    at, other, end = receipt["p"]["at"], witness["p"]["at"], d["expires"]
    require(stamp_time(end) and max(at, other, h["at"]) < end <= p["until"])
    require(abs(at-other) < 60 and abs(h["at"]-other) < 60)
    require(all(abs(t-p["at"]) < 60 for t in (h["at"], other, at)))
    if current is not None:
        require(current < end and abs(current-at) < 60 and abs(current-other) < 60)
    data = b"" if p["repair"] else dumps({"query": query, "receipt": receipt}) + b"\n"
    require(len(data) <= 6400)
    check_order(h["at"], at)
    return Acceptance(p["target"], p["tag"], p["intent"], p["src"], p["dst"],
                      at, end, match, recorded, data)


def verify_acceptance(data: bytes, *, expected_id: str, expected_tag: str,
                      expected_intent: str) -> Acceptance:
    """Verify a saved observation offline. Supply expectations from trusted local records."""
    return _accepted(data, expected_id, expected_tag, expected_intent, PINS)


def _accepted(data, expected_id, expected_tag, expected_intent, _pins):
    require(type(data) is bytes and 0 < len(data) <= 6400)
    entry = exact(loads(data.strip(), 6400, compact=True), "query receipt")
    a = _check(entry["query"], entry["receipt"], _pins, None)
    require(a.confirmed and a._proof and a.id == expected_id and
            a.tag == expected_tag and a.intent == expected_intent,
            "Not the expected confirmed device read")
    return a


def _observe(c, grant, row, intent, *, repair):
    q, response = c._request("contact.readback", relay=c._pin, rev=grant.rev,
                             until=grant.until, target=row["id"], tag=row["tag"],
                             intent=intent, repair=int(repair))
    a = _check(q, response, c._client._pins, clock())
    require(a.id == row["id"] and a.tag == row["tag"] and a.intent == intent and
            a.recipient == c._me.address and a.sender == c.address)
    c._live(row, grant)
    require(clock() < a.expires)
    return a


@dataclass(frozen=True)
class Handoff:
    """The two signed observations refer to the very same first read."""
    id: str
    tag: str
    intent: str
    delivery_code: str
    sender_checked_at: int
    recipient_checked_at: int

    @property
    def signatures(self):
        return 8

    @property
    def execution_confirmed(self):
        return False


def verify_handoff(sender_record: bytes, recipient_record: bytes, *, expected_code: str) -> Handoff:
    """Offline. Compare both files against an independently trusted sender receipt code."""
    return _handoff(sender_record, recipient_record, expected_code, PINS)


def _handoff(sender_record, recipient_record, expected_code, pins):
    from .receipt import _delivery
    require(type(sender_record) is bytes and 0 < len(sender_record) <= 12_288)
    require(digest(expected_code), "Supply the original full sender receipt code")
    entry = exact(loads(sender_record.strip(), 12_288, compact=True), "query receipt")
    q = exact(entry["query"], "p sig")
    p = exact(q["p"], "key kind id src dst target at")
    require(p["kind"] == "status")
    delivery = _delivery(q, entry["receipt"], pins, now=None)
    require(delivery.client_read and delivery.signatures == 4 and delivery.code == expected_code,
            "Expected the original signed read receipt")
    notice = loads(entry["receipt"]["p"]["body"], 6800, compact=True)["notice"]["p"]
    intent = tag(loads(notice["claim"], 1550, compact=True))
    accepted = _accepted(recipient_record, delivery.id, delivery.tag, intent, pins)
    require(p["src"] == accepted.sender and p["dst"] == accepted.recipient)
    require(delivery.expires == accepted.expires and
            notice["version"] == loads(accepted._proof, 6400)["query"]["p"]["rev"])
    require(delivery.read_at <= accepted.checked_at + 90)
    return Handoff(accepted.id, accepted.tag, intent, delivery.code,
                   delivery.checked_at, accepted.checked_at)
