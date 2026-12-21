"""Import and export the exact same status evidence as Messenger 5.1+."""
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

from ._wire import (PINS, digest, dumps, endpoints, exact, hex_id, integer,
                    loads, proof, require, sha, signed, stamp_time, tag)
from .identity import _exclusive

TERMINAL = frozenset({"read", "revoked", "expired", "failed", "cancelled"})


@dataclass(frozen=True)
class Receipt:
    id: str
    tag: str
    state: str
    code: str
    sender: str
    recipient: str
    checked_at: int
    expires: int
    attempts: int
    signatures: int
    delivered_at: int | None
    read_at: int | None
    _file: bytes = field(repr=False, compare=False)

    @property
    def sender_fingerprint(self) -> str:
        """SHA-256 of the sender address. The existing sender field holds this same digest."""
        return self.sender

    @property
    def recipient_fingerprint(self) -> str:
        """SHA-256 of the recipient address, not an address or a public key."""
        return self.recipient

    @property
    def client_read(self):
        return self.state == "read"

    @property
    def execution_confirmed(self):
        return False

    def save(self, path):
        """Write a compact historical proof. It contains public keys and times."""
        require(bool(self._file), "Get a fresh status before saving")
        _exclusive(path, self._file)

    def to_bytes(self):
        require(bool(self._file), "Get a fresh status before saving")
        return self._file


def verify_receipt(data: bytes, *, expected_code: str | None = None,
                   expected_sender_fingerprint: str | None = None,
                   expected_recipient_fingerprint: str | None = None) -> Receipt:
    """Verify a historical record against the project pins without networking."""
    return _verify_receipt(data, PINS, expected_code, expected_sender_fingerprint, expected_recipient_fingerprint)


def _verify_receipt(data, pins, expected_code, expected_sender_fingerprint, expected_recipient_fingerprint):
    require(type(data) is bytes and 0 < len(data) <= 12_288)
    record = exact(loads(data.strip(), 12_288, compact=True), "query receipt")
    query = record["query"]
    exact(query, "p sig")
    exact(query["p"], "key kind id src dst target at")
    receipt = _delivery(query, record["receipt"], pins, now=None)
    if expected_code is not None:
        require(digest(expected_code) and expected_code == receipt.code, "Unexpected receipt fingerprint")
    for expected, actual in ((expected_sender_fingerprint, receipt.sender_fingerprint),
                             (expected_recipient_fingerprint, receipt.recipient_fingerprint)):
        if expected is not None:
            require(digest(expected) and expected == actual,
                    "Expected the full identity fingerprint, not an address")
    return receipt


def read_receipt(path, *, expected_code=None, expected_sender_fingerprint=None,
                 expected_recipient_fingerprint=None) -> Receipt:
    file = Path(path)
    require(file.is_file() and not file.is_symlink() and file.stat().st_size <= 12_288)
    with file.open("rb") as f:
        return verify_receipt(f.read(12_289), expected_code=expected_code,
                              expected_sender_fingerprint=expected_sender_fingerprint,
                              expected_recipient_fingerprint=expected_recipient_fingerprint)


def _delivery(query, receipt, pins, now, *, expected_tag=None):
    """A live caller supplies a locally created command and envelope digest."""
    p = query["p"]
    src, dst = p["src"], p["dst"]
    (origin, sender, _), (home, receiver, _) = endpoints(src, dst, pins)
    local, remote = pins[origin][1], pins[home][1]
    status = p["kind"] == "status"
    if status:
        signed(query, sender, "status", "id src dst target at")
        target = p["target"]
    else:
        require(now is not None and p["kind"] == "send" and tag(query) == expected_tag)
        signed(query, sender, "send", "id src dst type parent body at")
        target = p["id"]
    require(hex_id(p["id"]) and hex_id(target))
    d = exact(proof(receipt, local, query, now=now), "id tag state expires attempts notice")
    checked = receipt["p"]["at"]
    require(len(receipt["p"]["body"]) <= 6800)
    require(d["id"] == target and digest(d["tag"]) and stamp_time(d["expires"]))
    require(integer(d["attempts"], 0, 8))
    if expected_tag is not None:
        require(d["tag"] == expected_tag)
    state, notice, expires = d["state"], d["notice"], d["expires"]
    require(type(state) is str and state in TERMINAL | {"delivered", "queued"})
    if state in ("delivered", "queued"):
        require(expires >= checked - 1)
    if state == "expired":
        require(expires <= checked)

    signatures, delivered_at, read_at, inner = 2, None, None, ""
    hop_fields = "op from to nonce at tag version claim"
    if state == "read":
        h = signed(notice, remote, "hop", hop_fields)
        require(h["op"] == "ack" and h["from"] == home and h["to"] == origin)
        require(hex_id(h["nonce"]) and integer(h["version"], 1) and h["tag"] == d["tag"])
        require(h["at"] <= min(checked, expires) + 90 and type(h["claim"]) is str)
        r = signed(loads(h["claim"], 1550, compact=True), receiver, "read", "src dst id target at")
        require(r["src"] == dst and r["dst"] == src and hex_id(r["id"]))
        require(r["target"] == target and abs(h["at"] - r["at"]) < 120)
        signatures, read_at, inner = 4, h["at"], tag(notice)
    elif notice is not None:
        require(state in ("delivered", "cancelled", "expired", "revoked"))
        exact(notice, "q receipt data")
        h = signed(notice["q"], local, "hop", hop_fields)
        require(h["op"] == "put" and h["from"] == origin and h["to"] == home)
        require(hex_id(h["nonce"]) and integer(h["version"], 1) and h["tag"] == d["tag"])
        require(h["at"] <= min(checked, expires) and type(h["claim"]) is str)
        if h["claim"]:
            link = exact(loads(h["claim"], 200, compact=True), "reply tag")
            require(hex_id(link["reply"]) and digest(link["tag"]))
        data = proof(notice["receipt"], remote, notice["q"], now=None)
        exact(data, "id state")
        require(notice["data"] == data == {"id": target, "state": "delivered"})
        delivered_at = notice["receipt"]["p"]["at"]
        require(delivered_at <= checked + 90)
        signatures, inner = 4, tag(notice["receipt"])
    else:
        require(state != "delivered")

    code = sha(dumps(["AgentLink/Delivery/1", local, remote, src, dst, target,
                      d["tag"], state, expires, inner]))
    data = dumps({"query": query, "receipt": receipt}) + b"\n" if status else b""
    require(len(data) <= 12_288)
    return Receipt(target, d["tag"], state, code, sha(src.encode()), sha(dst.encode()), checked,
                   expires, d["attempts"], signatures, delivered_at, read_at, data)
