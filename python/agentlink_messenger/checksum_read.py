"""An optional, replay-safe acknowledgement for the bounded checksum service.

The first read is committed to the encrypted journal *before* transport. A
subsequent attempt can ask about that exact digest only. The two-relay check
may finish an interrupted return hop, but can never originate an ACK.
"""
from __future__ import annotations

from ._wire import (Denied, Pending, RelayError, clock, digest, hex_id, ordered_query, proof,
                    require, tag)
from .acceptance import _check


def _row(c, mid):
    c._operation("request")
    c._operation("result")
    require(hex_id(mid))
    row = c._db.row(c.address, mid, "in")
    require(row["kind"] in ("request", "result") and not row.get("device")
            and not row.get("request_run") and type(row["read"]) is bool)
    return row


def _status(c, g, r, intent, *, repair):
    # The signed query is already version-bound. Each relay checks the
    # original grant and the reader's home checks again after the remote hop.
    c._db.require_grant(r, g)
    def query(update):
        c._db.require_grant(r, g)
        try:
            q, receipt = c._request("contact.service.readback", relay=c._pin, rev=g.rev,
                                    until=g.until, part=r["kind"], target=r["id"], tag=r["tag"],
                                    intent=intent, repair=int(update))
        except RelayError as exc:
            if exc.status in (403, 410):
                raise Denied("Service read no longer permitted") from None
            raise
        return _check(q, receipt, c._client._pins, clock(), service_part=r["kind"])

    # A local clock adjustment may straddle the relay's two timestamps.
    # A replacement query can only observe. It must never request a second repair.
    a = ordered_query(None, lambda: query(repair), recheck=lambda: query(False))
    require(a.id == r["id"] and a.tag == r["tag"] and a.intent == intent
            and a.recipient == c._me.address and a.sender == c.address)
    if repair:
        c._live(r, g)
    else:
        # Preflight is not a read. The separate ACK still checks the live
        # grant at the point of submission, after journaling the intent.
        g.require(12)
    require(clock() < a.expires)
    if a.match == "different":
        raise Denied("A different read was recorded. Check the first client")
    return a


def confirm(c, mid):
    r = _row(c, mid)
    intent = r.get("service_read")
    require(digest(intent), "No staged service read on this device")
    g = c._expected(r)
    answer = _status(c, g, r, intent, repair=True)
    if not answer.confirmed:
        require(not r["read"])
        return False
    with c._db._write():
        current = _row(c, mid)
        c._db.require_grant(current, g)
        require(current.get("service_read") == intent and current["tag"] == r["tag"]
                and current["kind"] == r["kind"] and clock() < answer.expires)
        if not current["read"]:
            current["read"] = True
            c._db._store(current)
    return True


def reserve(c, raw, g, cmd, *, expires=None):
    """Serialize legacy and verified checksum reads before either can submit."""
    intent = tag(cmd)
    with c._db._write():
        r = _row(c, raw["id"])
        c._db.require_grant(r, g)
        require(r["tag"] == raw["tag"] and r["kind"] == raw["kind"])
        if r.get("service_read") or r["read"]:
            raise Pending(r["id"])
        if expires is None:
            require(not r.get("exchange_bound"), "Use the approved checksum exchange")
        else:
            require(clock() < expires)
        r["service_read"] = intent
        c._db._store(r)


def acknowledge(c, mid):
    raw = _row(c, mid)
    if raw.get("service_read"):
        if not confirm(c, mid):
            raise Pending(mid)
        return
    require(not raw["read"], "Already read by another path. Do not repeat")
    g = c._expected(raw)
    cmd = c._me._command(c.address, "read", target=mid)
    intent = tag(cmd)
    # Fail closed on relays that cannot make this observation, before sending
    # any read. It also detects cancellation and a prior read on another device.
    first = _status(c, g, raw, intent, repair=False)
    require(first.match == "pending" and not first.recorded)
    reserve(c, raw, g, cmd, expires=first.expires)
    try:
        c._live(raw, g)
        require(abs(clock()-cmd["p"]["at"]) < 60 and clock() < first.expires)
        reply = c._submit(cmd)
        require(proof(reply, c._pin, cmd, now=clock()) == {"id": mid, "state": "read"})
    except (OSError, RelayError) as exc:
        if isinstance(exc, RelayError) and exc.status not in (None, 408, 502, 503, 504):
            raise
    try:
        if confirm(c, mid):
            return
    except (OSError, RelayError) as exc:
        if isinstance(exc, RelayError) and exc.status not in (None, 408, 502, 503, 504):
            raise
    raise Pending(mid)
