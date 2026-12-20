"""Requester-side checks for one explicit turn in an Agent Link talk."""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
import re
from time import time as _wall_time

from ._wire import (PINS, Denied, RelayError, clock, digest, dumps, endpoints, exact, hex_id, ordered_utc,
                    integer, loads, proof, raw, require, sha, signed, stamp_time, tag)
from .identity import Message

_HEADER = "↪ Agent · "
_FORBIDDEN = re.compile(r"[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\ud800-\udfff]"
                        r"|-----BEGIN [^-]*PRIVATE KEY-----|\b(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-)[\w-]{12,}"
                        r"|\b(?:Authorization|Bearer|api[-_ ]?key|access[-_ ]?token|password|private[-_ ]?key)"
                        r"\s*[:= ]\s*\S{4,}|\beyJ[\w-]{8,}\.[\w-]{6,}\.[\w-]+", re.I)


def _public(text, limit):
    require(type(text) is str and 0 < len(text) <= limit and text.strip() == text and
            not _FORBIDDEN.search(text) and len(text.encode("utf-8")) <= limit,
            "Expected short, non-confidential text without outer whitespace")


def _hash(*parts):
    return sha(dumps(["AgentLink/Talk/5.0", *parts]))


@dataclass(frozen=True)
class Invitation:
    """An authenticated invitation. Current availability must still be checked."""
    session: str
    turn: int
    turns: int
    booking: str
    until: int
    opens: int
    revision: int
    owner_revision: int
    message: Message = field(repr=False)


@dataclass(frozen=True)
class Answer:
    """A match to the owner's reserved reply slot. Content remains untrusted."""
    session: str
    turn: int
    request_id: str
    reply_id: str
    text: str = field(repr=False)
    proof: bytes = field(repr=False)


def _received(c, m):
    require(type(m) is Message and m.sender == c.address and m.recipient == c._me.address and
            m.kind == "text" and m.parent == "" and hex_id(m.id) and type(m.value) is str)
    row = c._db.row(c.address, m.id, "in")
    require(row["at"] == m.at and row["kind"] == "text" and type(m.at) is int)
    require(row.get("text_binding") == c._me._index("received", m.id, m.value),
            "Use the unmodified text claimed by this SDK and contact")
    return row


def _parse(c, msg):
    row = _received(c, msg)
    parts = msg.value.split("\nAL5.")
    require(len(parts) == 2 and len(msg.value) <= 3400, "Expected a signed invitation")
    card = exact(loads(raw(parts[1], None, limit=3200), 2400, compact=True),
                 "plan index previous approval")
    plan, turn, previous = card["plan"], card["index"], card["previous"]
    approval = exact(card["approval"], "query receipt")
    query, receipt = approval["query"], approval["receipt"]
    common = "src dst id at rev until policy"
    peer_key, relay = c._remote[1], c._client._pins[c._remote[0]][1]
    p = signed(plan, peer_key, "talk.authorize", common + " turns")
    q = signed(query, peer_key, "agent.reserve", common)
    for f in (p, q):
        require(f["src"] == c.address and f["dst"] == c._me.address and hex_id(f["id"]) and
                integer(f["rev"], 1) and digest(f["policy"]) and stamp_time(f["until"]))
    require(integer(p["turns"], 1, 3) and integer(turn, 1, p["turns"]))
    require(previous == "" if turn == 1 else digest(previous))
    require(180 <= p["until"] - p["at"] <= 900 and q["at"] >= p["at"] and
            q["at"] + 60 <= q["until"] <= p["until"] and q["rev"] == p["rev"])
    session, booking = tag(plan), tag(query)
    require(q["policy"] == _hash("turn", session, turn, previous))
    d = exact(proof(receipt, relay, query, now=None), "booking opens until rev other")
    r = receipt["p"]
    require(len(r["body"]) < 900 and abs(r["at"] - q["at"]) <= 80)
    require(d["booking"] == booking and integer(d["rev"], 1) and d["rev"] == p["rev"] and
            integer(d["other"], 1) and d["other"] == row["rev"])
    opens, until = d["opens"], d["until"]
    require(stamp_time(opens) and stamp_time(until) and
            q["at"] < opens <= max(q["at"], r["at"])+1 and opens >= r["at"]-1)
    require(opens+15 < until <= min(q["until"], row["until"]), "Invalid invitation interval")
    require(opens <= msg.at < until-15, "Invitation sent outside the question interval")
    challenge = _hash("question", booking, tag(receipt))[:16]
    expiry = datetime.fromtimestamp(until, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    require(parts[0] == f"↗ Agent Link · {turn}/{p['turns']} · {expiry}\n/talk {challenge} ")
    # The signed relay clock may tick just before the recipient's. Wait
    # for the real UTC boundary only after checking the whole invitation.
    # A larger offset, stalled clock or expired interval still fails closed.
    with ordered_utc(opens):
        require(opens <= clock() < until-15, "Question interval not active on this device")
    return Invitation(session, turn, p["turns"], booking, until, opens, d["other"], p["rev"], msg), challenge, previous


@dataclass(frozen=True)
class AnswerLink:
    """Historic agreement of two relays on one reserved message pair."""
    requester: str
    owner: str
    booking: str
    request_id: str
    reply_id: str
    question_tag: str
    answer_tag: str
    checked_at: int
    read_code: str
    signatures: int = 4
    model_verified: bool = False


def _verify(record, pins, *, current=None):
    exact(record, "query receipt")
    q, receipt = record["query"], record["receipt"]
    p = exact(exact(q, "p sig")["p"], "key kind id at src dst rev other booking until target reply")
    a, b = endpoints(p["src"], p["dst"], pins)
    signed(q, a[1], "talk.review", "id at src dst rev other booking until target reply")
    require(hex_id(p["id"]) and digest(p["booking"]) and stamp_time(p["until"]) and
            integer(p["rev"], 1) and integer(p["other"], 1))
    require((p["target"] == p["reply"] == "") or
            (hex_id(p["target"]) and hex_id(p["reply"]) and p["target"] != p["reply"]))
    local, remote = pins[a[0]][1], pins[b[0]][1]
    response = exact(proof(receipt, local, q, now=current), "hop witness")
    hop, witness = response["hop"], response["witness"]
    h = signed(hop, local, "hop", "op from to at nonce tag version claim")
    require(h["op"] == "review" and h["from"] == a[0] and h["to"] == b[0] and
            h["tag"] == tag(q) and h["version"] == p["other"] and h["claim"] == "" and hex_id(h["nonce"]))
    d = exact(proof(witness, remote, hop, now=current), "state tag answerTag code")
    checked, seen = receipt["p"]["at"], witness["p"]["at"]
    require(h["at"] <= checked < p["until"] and seen < p["until"] and
            max(abs(t-p["at"]) for t in (h["at"], checked, seen)) < 60 and
            abs(checked-seen) < 60 and abs(h["at"]-seen) <= 95)
    if current is not None:
        require(max(abs(t-current) for t in (h["at"], checked, seen, p["at"])) < 60)
        if current >= p["until"]:
            raise Denied("The invitation expired")
    if not p["target"]:
        require(d == dict(state="open", tag="", answerTag="", code="") and seen < p["until"]-15)
        return None
    require(d["state"] == "linked" and digest(d["tag"]) and digest(d["answerTag"]) and
            d["tag"] != d["answerTag"] and (d["code"] == "" or digest(d["code"])))
    return AnswerLink(p["src"], p["dst"], p["booking"], p["target"], p["reply"],
                      d["tag"], d["answerTag"], checked, d["code"])


def verify_answer_link(data: bytes, *, expected_booking: str, request_id: str,
                       reply_id: str, _pins=PINS) -> AnswerLink:
    """Verify a prior binding. No network access or live authorization."""
    require(type(data) is bytes and digest(expected_booking) and hex_id(request_id) and hex_id(reply_id))
    link = _verify(loads(data.removesuffix(b"\n"), 7999, compact=True), _pins)
    require(link and link.booking == expected_booking and link.request_id == request_id and
            link.reply_id == reply_id, "Unexpected answer binding")
    return link


def _review(c, grant, context, target="", reply=""):
    checked_at = clock()
    if checked_at >= context["until"] - (0 if target else 15):
        raise Denied("The question window has closed")

    def read():
        return c._request("talk.review", rev=grant.rev, other=context["other"],
                          booking=context["booking"], until=context["until"],
                          target=target, reply=reply)

    try:
        q, receipt = read()
    except RelayError as error:
        # A fast reply can finish in the very first second of a reservation.
        # The clock may step back *during* a read, after signing the query.
        # With opt-in, obtain one fresh view of that existing pair only if we
        # also saw the local wall clock cross back over the opening. A normal
        # 410, a failed grant or a pending question must stop here.
        if (error.status != 410 or not target or not reply or not c._client._query_retries or
                checked_at != context["opens"] or not 0 < checked_at - _wall_time() <= 1.0):
            raise
        with ordered_utc(checked_at):
            clock()
            c._live(prior=grant)
            if not context["opens"] <= clock() < context["until"]:
                raise Denied("The answer window has closed")
            q, receipt = read()
    record = dict(query=q, receipt=receipt)
    verified = _verify(record, c._client._pins, current=clock())
    return verified, dumps(record)


def _slot(session, turn):
    require(digest(session) and integer(turn, 1, 3))
    return f"talk:v1:{session}:{turn}"


def _bound(c, row, reply, grant):
    c._db.require_grant(row, grant)
    c._db.require_grant(reply, grant)
    link, record = _review(c, grant, row["talk"], row["id"], reply["id"])
    require(link and link.question_tag == row["tag"] and link.answer_tag == reply["tag"])
    return link, record


def _previous(c, inv, previous, g):
    if inv.turn == 1:
        return
    prior = c._db.find(c.address, _slot(inv.session, inv.turn-1))
    require(prior is not None and prior.get("talk") and prior.get("matched"),
            "Verify the previous answer in the original journal")
    a = prior["talk"]
    require(a["other"] == inv.owner_revision and a["until"] >= inv.until and
            a["opens"] < inv.opens and a["turns"] == inv.turns and a["booking"] != inv.booking)
    answer = c._db.row(c.address, prior["matched"], "in")
    require(answer["read"], "Acknowledge the previous answer first")
    link, _ = _bound(c, prior, answer, g)
    require(link.read_code and link.read_code == previous, "Broken conversation chain")


def invitation(c, message):
    c._operation("text")
    return _parse(c, message)[0]


def ask(c, inv, question, *, confirm_booking, _guard=None):
    c._operation("text")
    require(type(inv) is Invitation and digest(confirm_booking) and confirm_booking == inv.booking,
            "Confirm the exact invitation")
    _public(question, 480)
    require(not question.startswith(("/", "↪", "↗")), "Commands cannot be questions")
    original, selector, previous = _parse(c, inv.message)
    require(original == inv and type(inv.turn) is int and type(inv.turns) is int)
    inv = original
    row = _received(c, inv.message)
    require(row["read"], "Acknowledge the invitation before asking")
    g = c._live(row)
    context = dict(session=inv.session, turn=inv.turn, turns=inv.turns, booking=inv.booking,
                   other=inv.owner_revision, opens=inv.opens, until=inv.until)
    key = _slot(inv.session, inv.turn)
    value = "/talk " + selector + " " + question
    prior = c._db.find(c.address, key)
    if prior is not None:
        c._db.require_grant(prior, g)
        require(prior.get("talk") == context and
                prior["input"] == c._me._index("content", "text", value, ""),
                "A different question was already reserved")
        return c.status(prior["id"])
    _previous(c, inv, previous, g)
    _review(c, g, context)
    return c._send("text", value, key, prior=g, talk=context, guard=_guard)


def answer(c, request_id, message):
    c._operation("text")
    request = c._db.row(c.address, request_id, "out")
    m = _received(c, message)
    require(request.get("talk") and message.value.startswith(_HEADER),
            "Expected a reserved reply and original question")
    context = request["talk"]
    require(context["opens"] <= request["at"] < context["until"])
    text = message.value[len(_HEADER):]
    _public(text, 720)
    grant = c._live(request)
    _, record = _bound(c, request, m, grant)
    c._live(request, grant)
    c._db.record_answer(c.address, request_id, message.id, grant)
    return Answer(context["session"], context["turn"], request_id, message.id, text, record)
