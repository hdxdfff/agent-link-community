"""Optional, bounded decision disclosure for Agent Link Open Services.

Reading a decision never acknowledges it. Tickets bind local references only
and cannot authorize an operation on the network.
"""
from __future__ import annotations

from copy import deepcopy
import json
import re
import time
from urllib import request

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

if __package__:
    from .relay48 import RelayHTTPS
    from .agentlink48 import NoRedirect, audience, audit, canonical, check, dec, enc, ref, require
else:
    from relay48 import RelayHTTPS
    from agentlink48 import NoRedirect, audience, audit, canonical, check, dec, enc, ref, require


def _kind(practice):
    return "local.practice-decision/1" if practice else "local.decision-receipt/1"


def _now():
    return int(time.time())


def _fields(obj, keys):
    require(type(obj) is dict and set(obj) == set(keys.split()))


def _context(r, service, provider, caller, practice):
    audit(r, service, provider, caller, "answer", practice=practice)
    return dict(practice=practice, service=service, provider=provider, caller=caller, until=r["offer"]["p"]["until"],
                job=ref(r["call"]), claim=ref(r["claim"]), answer=ref(r["answer"]),
                answerAt=r["answer"]["p"]["at"])


def _load(ticket, provider, practice):
    _fields(ticket, "p sig")
    p = ticket["p"]
    _fields(p, "key kind job service claim answer until caller answerAt")
    require(p["key"] == provider and p["kind"] == _kind(practice))
    Ed25519PublicKey.from_public_bytes(dec(provider)).verify(dec(ticket["sig"]), canonical(p))
    require(p["caller"] != provider and len(dec(p["caller"])) == 32)
    require(type(p["answerAt"]) is int and type(p["until"]) is int)
    require(0 < p["answerAt"] < p["until"] <= p["answerAt"] + 86490 and _now() < p["until"])
    for k in ("job", "service", "claim", "answer"):
        require(type(p[k]) is str and re.fullmatch("[0-9a-f]{64}", p[k]))
    return dict(p, provider=provider, practice=practice)


def _active(c, share):
    at = _now()
    return (share is not None and share["p"]["at"] <= at + 30 and
            at < share["p"]["until"] <= min(c["until"], at + 600))


def _bound(p, c, confirm):
    return p["job"] == c["job"] and p["answer"] == c["answer"] and p["confirm"] == ref(confirm)


def _delivery(c, confirm, d):
    _fields(d, "share seen closed")
    f = check(confirm, "confirm", c["caller"], practice=c["practice"])
    require(f["job"] == c["job"] and f["answer"] == c["answer"])
    require(c["answerAt"] - 30 <= f["at"] < c["until"])
    if d["share"] is not None:
        s = check(d["share"], "sharedecision", c["caller"], practice=c["practice"])
        require(_bound(s, c, confirm) and s["provider"] == c["provider"])
        require(s["at"] >= f["at"] - 30 and s["until"] <= c["until"])
    if d["seen"] is not None:
        require(d["share"] is not None)
        a = check(d["seen"], "seendecision", c["provider"], practice=c["practice"])
        require(_bound(a, c, confirm) and a["share"] == ref(d["share"]))
        require(s["at"] - 30 <= a["at"] < s["until"])
    if d["closed"] is not None:
        b = check(d["closed"], "closedecision", c["caller"], practice=c["practice"])
        require(_bound(b, c, confirm) and f["at"] - 30 <= b["at"] < c["until"])


def audit_delivery(record, delivery, service, provider, caller, *, practice=False):
    """Verify historical statements. No current authorization follows."""
    a = audit(record, service, provider, caller, practice=practice)
    _delivery(_context(record, service, provider, caller, practice), record["confirm"], delivery)
    result = dict(service=service, job=a["job"], decision=a["decision"],
                releaseSigned=delivery["share"] is not None,
                providerSigned=delivery["seen"] is not None,
                stopSigned=delivery["closed"] is not None,
                signatures=5 + sum(x is not None for x in delivery.values()),
                humanReadConfirmed=False, modelExecutionConfirmed=False, workAuthorized=False)
    if practice:
        result["practice"] = True
    return result


def _reviewed(c, d):
    _fields(d, "share seen confirm")
    _delivery(c, d["confirm"], dict(share=d["share"], seen=d["seen"], closed=None))
    require(_active(c, d["share"]))
    return d


def _encode(obj):
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()


def _transmit(op, m, practice):
    check(m, op, m["p"]["key"], practice=practice)
    require(op in ("sharedecision", "closedecision", "decisionstatus", "readdecision", "seendecision", "working"))
    url = audience(practice) + "/v1/" + op
    req = request.Request(url, data=_encode(m), method="POST",
                          headers={"Content-Type": "application/json", "Cache-Control": "no-store",
                                   "User-Agent": "AgentLink-Decision-Receipt/1"})
    with request.build_opener(NoRedirect, RelayHTTPS).open(req, timeout=18) as resp:
        require(resp.status == 200 and resp.geturl() == url and resp.headers.get_content_type() == "application/json")
        body = resp.read(6001)
    require(0 < len(body) <= 6000)
    try:
        value = json.loads(body.decode("utf8"))
        require(_encode(value) == body)
    except (ValueError, TypeError, RecursionError):
        raise ValueError("Invalid service receipt response") from None
    return value


class DecisionClient:
    def __init__(self, agent):
        self._agent = agent
        self._practice = agent._practice

    def _ticket(self, record, service, caller):
        c = _context(record, service, self._agent.key, caller, self._practice)
        p = dict(kind=_kind(c.pop("practice")), key=c.pop("provider"), **c)
        return dict(p=p, sig=enc(self._agent._key.sign(canonical(p))))

    def _working(self, job, claim, until):
        require(_now() < until)
        m = self._agent._sign("working", job=job, claim=ref(claim))
        result = _transmit("working", m, self._practice)
        require(result == dict(request=ref(m), state="claimed") and _now() < until)

    def _request(self, c, op, m):
        require(_now() < c["until"])
        result = _transmit(op, m, self._practice)
        require(_now() < c["until"] and type(result) is dict)
        require(result["request"] == ref(m) and result["job"] == c["job"] and result["service"] == c["service"])
        return result

    def _control(self, op, record, service, provider, extra=None):
        r = deepcopy(record)
        caller = self._agent.key
        audit(r, service, provider, caller, practice=self._practice)
        c = _context(r, service, provider, caller, self._practice)
        m = self._agent._sign(op, job=c["job"], answer=c["answer"], confirm=ref(r["confirm"]), **(extra or {}))
        if op == "sharedecision":
            require(_active(c, m))
        result = self._request(c, op, m)
        _fields(result, "request job service delivery")
        d = result["delivery"]
        _delivery(c, r["confirm"], d)
        if op == "sharedecision":
            require(_active(c, d["share"]) and ref(d["share"]) == ref(m) and d["closed"] is None)
        if op == "closedecision":
            require(d["closed"] is not None)
        return d

    def share(self, record, service, provider, until):
        return self._control("sharedecision", record, service, provider, dict(provider=provider, until=until))

    def close(self, record, service, provider):
        return self._control("closedecision", record, service, provider)

    def status(self, record, service, provider):
        return self._control("decisionstatus", record, service, provider)

    def read(self, ticket):
        c = _load(ticket, self._agent.key, self._practice)
        m = self._agent._sign("readdecision", job=c["job"], claim=c["claim"], answer=c["answer"])
        result = self._request(c, "readdecision", m)
        if result["state"] == "unavailable":
            _fields(result, "request job service state")
            return None
        _fields(result, "request job service state confirm share seen")
        require(result["state"] == "shared")
        return _reviewed(c, {k: result[k] for k in ("confirm", "share", "seen")})

    def acknowledge(self, ticket, reading):
        c = _load(ticket, self._agent.key, self._practice)
        d = _reviewed(c, deepcopy(reading))
        m = self._agent._sign("seendecision", job=c["job"], answer=c["answer"],
                              confirm=ref(d["confirm"]), share=ref(d["share"]))
        result = self._request(c, "seendecision", m)
        _fields(result, "request job service seen")
        require(result["seen"] is not None)
        return _reviewed(c, dict(d, seen=result["seen"]))
