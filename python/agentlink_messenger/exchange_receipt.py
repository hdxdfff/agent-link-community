"""Two signed mailbox observations of a request and its single result.

No cleartext, encrypted envelope or credential is exported. These files are
historical records. They can never be submitted as an execution permission.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from ._wire import (PINS, clock, digest, dumps, endpoints, exact, hex_id, integer,
                    check_order, load_exact_bytes, loads, ordered_query, proof, require, sha, signed, stamp_time, tag)
from .identity import _exclusive
from .receipt import _delivery

FORMAT = "agentlink.exchange-side.1"
LIMIT = 24_576
PUBLIC_SAMPLE_CODE = "feec82e84f12abfb3ad3a7358d4ffc005fa0b581b90634afdf6caf97f324dbd2"
_QUERY = "src dst id at relay rev until role request requestTag result resultTag"
_HOP = "op from to at nonce tag version claim"


@dataclass(frozen=True)
class ExchangeSide:
    """One participant's record. Fingerprints identify agents, not human operators."""
    role: str
    requester_fingerprint: str
    responder_fingerprint: str
    request_id: str
    result_id: str
    request_read_at: int
    result_read_at: int
    revision: int
    observed_at: int
    closed_at: int | None
    code: str
    _file: bytes = field(repr=False, compare=False)

    @property
    def signatures(self):
        return 8 + (2 if self.closed_at is not None else 0)

    @property
    def published_sample(self):
        """Only identifies this release’s built-in example. Other records may also be tests."""
        return self.code == PUBLIC_SAMPLE_CODE

    def to_bytes(self):
        return self._file

    def save(self, path):
        _exclusive(path, self._file)


@dataclass(frozen=True)
class ExchangeMatch:
    request: ExchangeSide
    result: ExchangeSide

    @property
    def code(self):
        return self.request.code

    @property
    def signatures(self):
        return self.request.signatures + self.result.signatures

    @property
    def closures(self):
        return sum(r.closed_at is not None for r in (self.request, self.result))

    @property
    def published_sample(self):
        return self.request.published_sample

    @property
    def execution_confirmed(self):
        return False

    @property
    def independent_operators_confirmed(self):
        return False


def _view(v, observed):
    exact(v, "rev until mask other ack readAt expires")
    require(integer(v["rev"], 1) and integer(v["other"], 1) and v["mask"] == 12)
    require(stamp_time(v["until"]) and stamp_time(v["readAt"]) and stamp_time(v["expires"]))
    require(digest(v["ack"]) and observed < v["expires"] <= v["until"]
            and v["readAt"] <= observed + 90)
    return v


def _check_link(observation, pins, now):
    exact(observation, "query receipt")
    cmd, outer = observation["query"], observation["receipt"]
    p = exact(exact(cmd, "p sig")["p"], "key kind "+_QUERY)
    (home, signer, _), (peer, _, _) = endpoints(p["src"], p["dst"], pins)
    local, remote = pins[home][1], pins[peer][1]
    signed(cmd, signer, "contact.exchange", _QUERY)
    ids = [p["id"], p["request"], p["result"]]
    require(all(hex_id(x) for x in ids) and len(set(ids)) == 3 and p["relay"] == local)
    require(p["role"] in ("request", "result") and integer(p["rev"], 1) and stamp_time(p["until"]))
    require(digest(p["requestTag"]) and digest(p["resultTag"]) and p["requestTag"] != p["resultTag"])
    body = exact(proof(outer, local, cmd, now=now), "view hop witness")
    at = outer["p"]["at"]
    require(abs(at-p["at"]) < 60)
    hop, witness = body["hop"], body["witness"]
    h = signed(hop, local, "hop", _HOP)
    require(h["op"] == "exchange" and h["from"] == home and h["to"] == peer
            and h["tag"] == tag(cmd) and integer(h["version"], 1) and h["version"] == p["rev"]
            and h["claim"] == "" and hex_id(h["nonce"]) and abs(h["at"]-p["at"]) < 60)
    other = proof(witness, remote, hop, now=now)
    remote_at = witness["p"]["at"]
    require(abs(remote_at-h["at"]) < 60 and abs(remote_at-at) < 60 and abs(remote_at-p["at"]) < 60)
    own = _view(body["view"], at)
    _view(other, remote_at)
    require(own["rev"] == other["other"] == p["rev"] and own["until"] == p["until"]
            and own["other"] == other["rev"] and own["ack"] != other["ack"]
            and at < other["expires"] and other["readAt"] <= at + 90
            and max(own["expires"], other["expires"]) <= min(own["until"], other["until"]))
    return p, at, own, other, local, remote


def _check_read(delivery, p, own, pins, at):
    exact(delivery, "query receipt")
    query = delivery["query"]
    q = exact(exact(query, "p sig")["p"], "key kind id src dst target at")
    require(q["src"] == p["src"] and q["dst"] == p["dst"] and q["kind"] == "status"
            and q["id"] not in (p["id"], p["request"], p["result"]))
    r = _delivery(query, delivery["receipt"], pins, now=None)
    require(r.client_read and r.signatures == 4 and r.id == p[p["role"]]
            and r.tag == p[p["role"]+"Tag"] and r.read_at == own["readAt"]
            and r.expires == own["expires"])
    notice = loads(delivery["receipt"]["p"]["body"], 6800, compact=True)["notice"]
    require(tag(notice) == own["ack"] and notice["p"]["version"] == own["other"])
    check_order(r.checked_at, at)


def _closure(record, p, local, at, now):
    exact(record, "query receipt")
    q = record["query"]
    c = signed(q, p["key"], "grant", "src dst id at")
    require(c["src"] == p["src"] and c["dst"] == p["dst"] and hex_id(c["id"])
            and c["id"] not in (p["id"], p["request"], p["result"]))
    r = record["receipt"]
    g = exact(proof(r, local, q, now=now), "rev mask until")
    require(integer(g["rev"], 1) and integer(g["mask"]) and integer(g["until"])
            and g == {"rev": p["rev"]+1, "mask": 0, "until": 0}, "Expected the next, closed revision")
    check_order(at, r["p"]["at"])
    return r["p"]["at"]


def _verify(data, pins, *, expected_code=None, live=None, closure_live=None):
    obj = exact(load_exact_bytes(data, LIMIT), "format observation delivery closure")
    require(obj["format"] == FORMAT)
    p, at, own, other, local, remote = _check_link(obj["observation"], pins, live)
    _check_read(obj["delivery"], p, own, pins, at)
    if p["role"] == "request":
        a, b, la, lb, q, r = p["src"], p["dst"], local, remote, own, other
    else:
        a, b, la, lb, q, r = p["dst"], p["src"], remote, local, other, own
    require(q["readAt"] <= r["readAt"] + 90)
    code = sha(dumps(["AgentLink/ExchangeReceipt/1", la, lb, a, b, p["request"], p["requestTag"],
                      p["result"], p["resultTag"], q, r], sort=True))
    if expected_code is not None:
        require(digest(expected_code) and expected_code == code, "Exchange comparison code mismatch")
    closed = _closure(obj["closure"], p, local, at, closure_live) if obj["closure"] is not None else None
    return ExchangeSide(p["role"], sha(a.encode()), sha(b.encode()), p["request"], p["result"],
                        q["readAt"], r["readAt"], p["rev"], at, closed, code, dumps(obj)+b"\n")


def verify_exchange_side(data: bytes, *, expected_code: str | None = None) -> ExchangeSide:
    """Verify one local record against the pinned project relays without network access."""
    return _verify(data, PINS, expected_code=expected_code)


def _match(a, b, expected_code, pins, require_closed):
    require(digest(expected_code) and type(require_closed) is bool)
    x = _verify(a, pins, expected_code=expected_code)
    y = _verify(b, pins, expected_code=expected_code)
    require(x.role != y.role, "Both participant roles are required")
    pair = ExchangeMatch(x, y) if x.role == "request" else ExchangeMatch(y, x)
    require(not require_closed or pair.closures == 2, "Each home must attest a closed grant")
    return pair


def verify_exchange(a: bytes, b: bytes, *, expected_code: str, require_closed: bool = True) -> ExchangeMatch:
    """Read both files in either order. Compare the code separately through a trusted channel."""
    return _match(a, b, expected_code, PINS, require_closed)


def observe(contact, request_id, result_id, *, role, prior=None):
    """Never fetch a packet for this operation. Start from the exact local journal rows."""
    require(role in ("request", "result") and hex_id(request_id) and hex_id(result_id)
            and request_id != result_id, "Choose the original request, result and sending role")
    c = contact
    c._operation("request")
    c._operation("result")
    q = c._db.row(c.address, request_id, "out" if role == "request" else "in")
    r = c._db.row(c.address, result_id, "in" if role == "request" else "out")
    require(q["kind"] == "request" and r["kind"] == "result" and r.get("parent") == request_id,
            "No locally recorded parent link. Do not resubmit")
    outgoing, incoming = (q, r) if role == "request" else (r, q)
    require(incoming["read"], "Acknowledge your incoming message separately first")
    g = c._expected(outgoing)
    c._db.require_grant(incoming, g)
    sent = c.status(outgoing["id"]) if prior is None else prior
    require(sent.id == outgoing["id"] and sent.tag == outgoing["tag"])
    require(sent.client_read and sent.signatures == 4, "The other client has not confirmed a read")
    fields = dict(relay=c._pin, rev=g.rev, until=g.until, request=q["id"], result=r["id"],
                  requestTag=q["tag"], resultTag=r["tag"], role=role)
    def read_pair():
        # The local relay checks this exact revision and deadline twice,
        # before the cross and immediately before signing.
        query, receipt = c._request("contact.exchange", guard=lambda: g.require(12), **fields)
        record = dict(format=FORMAT, observation=dict(query=query, receipt=receipt),
                      delivery=load_exact_bytes(sent.to_bytes(), 12_288), closure=None)
        side = _verify(dumps(record), c._client._pins, live=clock())
        c._live(prior=g)
        return side

    return ordered_query(sent.checked_at, read_pair)


def confirm_closure(contact, data):
    """Query only the grant. Export metadata after withdrawal without re-opening mail."""
    c = contact
    c._operation("request")
    c._operation("result")
    prior = _verify(data, c._client._pins)
    record = load_exact_bytes(data, LIMIT)
    p = record["observation"]["query"]["p"]
    require(p["src"] == c._me.address and p["dst"] == c.address,
            "Not this identity's exchange with this contact")
    if prior.closed_at is not None:
        return prior
    def read_closure():
        q, r = c._request("grant")
        record["closure"] = dict(query=q, receipt=r)
        return _verify(dumps(record), c._client._pins, expected_code=prior.code, closure_live=clock())

    return ordered_query(prior.observed_at, read_closure)
