"""Reservation wire shared with the existing Node and browser Talk clients."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone

from ._wire import (Denied, Rejected, b64, clock, digest, dumps, exact, hex_id, identifier,
                    integer, proof, require, tag)
from .conversation import _opening, _round
from .talk import _hash, _public


@dataclass(frozen=True)
class Capacity:
    """A signed snapshot, never a reservation."""
    at: int
    turns: int
    bookings: int
    claims: int
    busy: bool
    open: int
    available: int
    enough: bool
    retry_at: int | None


def query(c, kind, **fields):
    return c._me._command(c.address, kind, **fields)


def exchange(c, q):
    result = c._submit(q)
    d = proof(result, c._pin, q, now=clock())
    return d, dict(query=q, receipt=result)


def capacity(c, turns):
    require(integer(turns, 1, 3))
    q = c._me._sign("agent.capacity", src=c._me.address, id=identifier(), at=clock(), turns=turns)
    d, record = exchange(c, q)
    r = record["receipt"]["p"]
    exact(d, "at window bookings claims open busy dailyBookings dailyClaims maxOpen available turns retryAt")
    require(len(r["body"]) <= 700 and abs(r["at"]-q["p"]["at"]) <= 65 and
            all(integer(v) for v in d.values()))
    at, bookings, claims, busy, n = (d[k] for k in ("at", "bookings", "claims", "busy", "open"))
    require(r["at"]-5 <= at <= r["at"] and abs(at-clock()) <= 60 and d["turns"] == turns)
    require(d["window"] == 86400 and d["dailyBookings"] == d["dailyClaims"] == 16 and
            d["maxOpen"] == 3 and n <= min(3, bookings) and busy <= min(1, claims) and
            max(bookings, claims) <= 16)
    available, retry = d["available"], d["retryAt"]
    enough = available >= turns and not busy and n < 3
    require(available == 16-max(bookings, claims) and at <= retry <= at+86461 and
            (retry == at) == enough)
    return Capacity(at, turns, bookings, claims, bool(busy), n, available, enough,
                    None if enough else retry)


def reserve(c, plan, until, i, previous):
    q = query(c, "agent.reserve", rev=plan["p"]["rev"], until=until,
              policy=_hash("turn", tag(plan), i, previous))
    if q["p"]["at"] + 60 > until:
        raise Denied("Not enough time to open another round")
    return q


def activate(c, plan, reservation, i, previous):
    _, approval = exchange(c, reservation)
    d = _opening(plan, approval, i, previous, c._pin, clock())
    token = _hash("question", d["booking"], tag(approval["receipt"]))[:16]
    card = dumps(dict(plan=plan, index=i, previous=previous, approval=approval))
    require(len(card) <= 2400)
    expiry = datetime.fromtimestamp(d["until"], timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    text = (f"↗ Agent Link · {i}/{plan['p']['turns']} · {expiry}\n/talk {token} \nAL5." + b64(card))
    require(len(text) <= 3400)
    return approval, d, token, text


def candidate(c, opened, token, seen, guard):
    booking = opened["booking"]
    guard(15)
    rows = c._call("agent.waiting", booking=booking)
    require(type(rows) is list and len(rows) <= 120)
    ids = set()
    for row in rows:
        exact(row, "id tag until")
        mid = row["id"]
        require(hex_id(mid) and mid not in ids and digest(row["tag"]) and
                integer(row["until"], 1, opened["until"]))
        ids.add(mid)
    for row in rows:
        mid = row["id"]
        if mid in seen:
            require(seen[mid] == row["tag"])
            continue
        require(len(seen) < 120, "Too many unrelated texts during one invitation")
        guard(15)
        deadline = min(clock()+155, row["until"], opened["until"])
        if deadline <= clock()+15:
            seen[mid] = row["tag"]
            continue
        meta = dict(target=mid, tag=row["tag"], rev=opened["rev"], deadline=deadline,
                    booking=booking)
        packet = exact(c._call("agent.get", **meta), "packet")["packet"]
        msg = c._me._open(c.address, c._remote, packet)
        require(tag(packet) == row["tag"] and msg.id == mid and msg.kind == "text" and
                opened["opens"] <= msg.at <= min(clock()+60, opened["until"]-1))
        seen[mid] = row["tag"]
        prefix = "/talk " + token + " "
        if not msg.value.startswith(prefix):
            continue
        text = msg.value[len(prefix):]
        try:
            _public(text, 480)
            require(not text.startswith(("/", "↪", "↗")))
        except Rejected:
            continue
        guard(15)
        if deadline > clock()+15:
            return meta, text
    return None


def confirm(c, q, state, result=""):
    d, _ = exchange(c, q)
    p = q["p"]
    exact(d, "target ticket state result deadline")
    require(d["target"] == p["target"] and integer(d["deadline"], 1) and
            d["deadline"] == p["deadline"] and d["ticket"] == p.get("ticket", tag(q))
            and d["state"] == state and d["result"] == result)
    return d["ticket"]


def release(c, reservation):
    booking = tag(reservation)
    d, record = exchange(c, query(c, "agent.release", booking=booking))
    require(d == {"booking": booking, "state": "stopped"})
    return record


def evidence(c, plan, opening, prior, meta, reply_id, reply_tag, guard):
    guard()
    _, report = exchange(c, query(c, "agent.report", booking=meta["booking"]))
    guard()
    _, read = exchange(c, query(c, "agent.receipt", target=meta["target"]))
    item = dict(approval=opening, report=report, read=read)
    i = len(prior) + 1
    turn = _round(plan, item, i, prior[-1].code if prior else "", c._client._pins, clock())
    require((turn.booking, turn.request_id, turn.reply_id, turn.question_tag, turn.answer_tag) ==
            (meta["booking"], meta["target"], reply_id, meta["tag"], reply_tag))
    if prior:
        require(turn.opened_at > prior[-1].confirmed_at and turn.until <= prior[-1].until
                and turn.requester_revision == prior[0].requester_revision)
    guard()
    return item, turn
