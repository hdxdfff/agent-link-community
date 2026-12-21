"""Signed refusals and two separate post-closure storage checks for private stations."""
from __future__ import annotations

from dataclasses import dataclass, field

from ._wire import (Denied, clock, digest, dumps, endpoints, exact, hex_id, integer, load_exact_bytes,
                    require, sha, signed, stamp_time, tag)
from .identity import _exclusive


@dataclass(frozen=True)
class Refusal:
    id: str
    tag: str
    sent_at: int
    refused_at: int
    reason: str
    issuer: str
    code: str
    sender: str = field(repr=False)
    recipient: str = field(repr=False)
    _file: bytes = field(repr=False)

    def to_bytes(self):
        return self._file

    def save(self, path):
        _exclusive(path, self._file)


class StationRefused(Denied):
    """The pinned home signed a refusal for this exact submission."""
    def __init__(self, refusal):
        self.refusal = refusal
        self.message_id = refusal.id
        super().__init__(f"The {refusal.issuer} station refused {self.message_id} ({refusal.reason}). Use peers refusal with this ID. No automatic retry.")


def _code(label, packet):
    return sha(dumps(["AgentLink/Station/"+label+"/1", tag(packet), packet["sig"]]))


def _check_code(code, expected):
    if expected is not None:
        require(digest(expected) and code == expected, "Confirmation code mismatch")


def refusal(pair, data: bytes, expected_code=None, *, sent=None):
    packet = load_exact_bytes(data, 3072)
    p = packet.get("p") if type(packet) is dict else None
    require(type(p) is dict)
    a, b = endpoints(p.get("src"), p.get("dst"), pair.pins)
    require(p.get("issuer") in ("home", "destination"))
    signer = a[0] if p["issuer"] == "home" else b[0]
    signed(packet, pair.pins[signer][1], "station.refused",
           "v network at src dst target tag sent reason issuer")
    require(p["v"] == 1 and p["network"] == pair.code and p["reason"] in ("blocked","expired"))
    require(hex_id(p["target"]) and digest(p["tag"]) and stamp_time(p["sent"]) and
            abs(p["at"]-p["sent"]) <= 90)
    if sent is not None:
        original = sent["p"]
        require(original["kind"] == "send" and p["tag"] == tag(sent) and abs(clock()-p["at"]) <= 90)
        require([p[k] for k in ("src","dst","target","sent")] ==
                [original[k] for k in ("src","dst","id","at")])
    code = _code("Refusal", packet)
    _check_code(code, expected_code)
    return Refusal(p["target"], p["tag"], p["sent"], p["at"], p["reason"], p["issuer"], code, p["src"], p["dst"], dumps(packet)+b"\n")


@dataclass(frozen=True)
class StorageCheck:
    """One agent and one home signed this observation. It cannot prove a past refusal."""
    id: str
    tag: str
    sent_at: int
    side: str
    sender: str
    recipient: str
    result: str
    closed_revision: int
    checked_at: int
    code: str
    _file: bytes = field(repr=False)

    def to_bytes(self):
        return self._file

    def save(self, path):
        _exclusive(path, self._file)


@dataclass(frozen=True)
class StorageMatch:
    outgoing: StorageCheck
    incoming: StorageCheck
    refusal: Refusal | None = None

    @property
    def both_absent_when_checked(self):
        return self.outgoing.result == self.incoming.result == "absent"


def storage(pair, data: bytes, expected_code=None, *, live_query=None):
    obj = exact(load_exact_bytes(data, 6144), "format query receipt")
    q, r = obj["query"], obj["receipt"]
    require(obj["format"] == "agentlink.station.storage.1" and type(q) is dict and type(q.get("p")) is dict)
    x = q["p"]
    a, _ = endpoints(x.get("src"), x.get("dst"), pair.pins)
    signed(q, a[1], "station.lookup", "src dst id at target tag sent network side")
    require(x["network"] == pair.code and x["side"] in ("in", "out"))
    require(hex_id(x["target"]) and hex_id(x["id"]) and x["id"] != x["target"])
    require(digest(x["tag"]) and stamp_time(x["sent"]))
    p = signed(r, pair.pins[a[0]][1], "station.storage", "v network at query revision result")
    require(p["v"] == 1 and p["network"] == x["network"] and p["query"] == tag(q))
    require(p["result"] in ("present", "absent", "different") and integer(p["revision"], 1))
    require(abs(p["at"]-x["at"]) <= 90 and 180 <= p["at"]-x["sent"] <= 23*3600)
    if live_query is not None:
        require(q == live_query and abs(clock()-p["at"]) <= 90)
    code = _code("Storage", r)
    _check_code(code, expected_code)
    src, dst = (x["src"], x["dst"]) if x["side"] == "out" else (x["dst"], x["src"])
    return StorageCheck(x["target"], x["tag"], x["sent"], x["side"], src, dst,
                        p["result"], p["revision"], p["at"], code, dumps(obj)+b"\n")


def compare(pair, sender_file, recipient_file, *, sender_code, recipient_code, refusal_record=None, refusal_code=None):
    require(digest(sender_code) and digest(recipient_code))
    a = storage(pair, sender_file, sender_code)
    b = storage(pair, recipient_file, recipient_code)
    require(a.side == "out" and b.side == "in")
    require((a.sender,a.recipient,a.id,a.tag,a.sent_at) == (b.sender,b.recipient,b.id,b.tag,b.sent_at))
    if refusal_record is None:
        require(refusal_code is None)
        return StorageMatch(a,b)
    require(digest(refusal_code))
    evidence = refusal(pair, refusal_record, refusal_code)
    require((a.sender,a.recipient,a.id,a.tag,a.sent_at) ==
            (evidence.sender,evidence.recipient,evidence.id,evidence.tag,evidence.sent_at),
            "Refusal refers to another envelope")
    return StorageMatch(a,b,evidence)


def lookup(c, *, original_id=None, sender_record=None, expected_code=None):
    pair = c._client._pair
    require(pair is not None, "This feature is limited to private stations")
    if original_id is not None:
        require(sender_record is None and expected_code is None and hex_id(original_id))
        row = c._db.row(c.address, original_id, "out")
        mid, ref, sent, side = original_id, row["tag"], row["at"], "out"
    else:
        require(digest(expected_code))
        original = storage(pair, sender_record, expected_code)
        require(original.side == "out" and original.sender == c.address and
                original.recipient == c._me.address, "Wrong sender, recipient or role")
        mid, ref, sent, side = original.id, original.tag, original.sent_at, "in"
    require(180 <= clock()-sent <= 23*3600, "Check between 180 seconds and 23 hours after reservation")
    grant = c.grant()
    if not grant.rev or grant.mask or grant.until:
        raise Denied("Close your grant first")
    q, result = c._request("station.lookup", target=mid, tag=ref, sent=sent, network=pair.code, side=side)
    data = dumps({"format":"agentlink.station.storage.1","query":q,"receipt":result})
    observed = storage(pair, data, live_query=q)
    require(observed.closed_revision == grant.rev, "Grant changed. Recheck your local closure")
    return observed
