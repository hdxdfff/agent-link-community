"""Offline owner receipts for the 5.0 Talk wire, also checked by the Node CLI.

Only approved and acknowledged pairs count. Nothing in this module makes a
network request, authorizes a new turn, or attributes an answer to a model.
"""
from __future__ import annotations

from dataclasses import dataclass

from ._wire import (PINS, digest, dumps, endpoints, exact, hex_id, integer, loads,
                    proof, require, sha, signed, stamp_time, tag)
from .talk import AnswerLink, _hash, _verify


@dataclass(frozen=True)
class TurnReceipt:
    booking: str
    request_id: str
    reply_id: str
    question_tag: str
    answer_tag: str
    code: str
    opened_at: int
    until: int
    confirmed_at: int
    requester_revision: int
    owner_revision: int


@dataclass(frozen=True)
class Conversation:
    """session is the hash in invitations. operator_id is the owner's local selector."""
    owner: str
    requester: str
    session: str
    operator_id: str
    approved: int
    until: int
    rounds: tuple[TurnReceipt, ...]
    code: str
    paired: bool = False

    @property
    def confirmed(self) -> int:
        return len(self.rounds)

    @property
    def state(self) -> str:
        return "complete" if self.confirmed == self.approved else "stopped"

    @property
    def signatures(self) -> int:
        return 2 + self.confirmed * (12 if self.paired else 8)

    @property
    def model_verified(self) -> bool:
        return False


def _actors(plan, pins):
    p = exact(exact(plan, "p sig")["p"], "kind key src dst id at rev until turns policy")
    a, b = endpoints(p["src"], p["dst"], pins)
    signed(plan, a[1], "talk.authorize", "src dst id at rev until turns policy")
    require(hex_id(p["id"]) and digest(p["policy"]) and integer(p["rev"], 1))
    require(integer(p["turns"], 1, 3) and stamp_time(p["until"]) and
            180 <= p["until"]-p["at"] <= 900)
    return a, b


def _record(record, plan, kind, fields, relay, limit, skew, current):
    exact(record, "query receipt")
    q, receipt = record["query"], record["receipt"]
    p = signed(q, plan["key"], kind, "src dst id at " + fields)
    require(hex_id(p["id"]) and p["src"] == plan["src"] and p["dst"] == plan["dst"])
    d = proof(receipt, relay, q, now=current)
    at = receipt["p"]["at"]
    require(abs(at-p["at"]) <= skew and len(receipt["p"]["body"]) < limit)
    return p, at, d


def _opening(plan, approval, i, previous, relay, current=None):
    p = plan["p"]
    q, at, d = _record(approval, p, "agent.reserve", "rev until policy", relay, 900, 80, current)
    exact(d, "booking opens until rev other")
    require(integer(i, 1, p["turns"]) and (previous == "" if i == 1 else digest(previous)))
    require(integer(q["rev"], 1) and q["rev"] == p["rev"] and q["at"] >= p["at"] and
            stamp_time(q["until"]) and q["at"]+60 <= q["until"] <= p["until"])
    require(q["policy"] == _hash("turn", tag(plan), i, previous))
    require(d["booking"] == tag(approval["query"]) and integer(d["rev"], 1) and
            d["rev"] == p["rev"] and integer(d["other"], 1))
    require(stamp_time(d["opens"]) and stamp_time(d["until"]) and
            q["at"] < d["opens"] <= max(at, q["at"])+1 and d["opens"] >= at-1 and
            d["opens"]+15 < d["until"] <= q["until"])
    return d


def _submitted(report, p, approval, opened, relay, current):
    q, at, d = _record(report, p, "agent.report", "booking", relay, 3000, 80, current)
    exact(d, "booking receipt state target received sent reply started")
    require(q["booking"] == d["booking"] == opened["booking"] and d["state"] == "submitted")
    # Compare serialized fields too. JSON true and 1 must never compare equal here.
    require(dumps(d["receipt"], sort=True) == dumps(approval["receipt"], sort=True))
    require(hex_id(d["target"]) and hex_id(d["reply"]) and d["target"] != d["reply"])
    require(all(stamp_time(d[k]) for k in ("received", "sent", "started")))
    require(opened["opens"] <= d["received"] <= d["started"] < opened["until"] and
            opened["opens"] <= d["sent"] < opened["until"] and d["sent"] <= d["received"]+60 and
            d["started"] <= at)
    return d


def _round(plan, item, i, previous, pins, current=None):
    exact(item, "approval report read")
    p, approval = plan["p"], item["approval"]
    owner, requester = endpoints(p["src"], p["dst"], pins)
    relay, remote = pins[owner[0]][1], pins[requester[0]][1]
    a = _opening(plan, approval, i, previous, relay, current)
    status = _submitted(item["report"], p, approval, a, relay, current)
    q, at, r = _record(item["read"], p, "agent.receipt", "target", relay, 4800, 65, current)
    exact(r, "target tag reply answerTag started deadline notice")
    require(q["target"] == r["target"] == status["target"] and r["reply"] == status["reply"])
    require(digest(r["tag"]) and digest(r["answerTag"]) and r["tag"] != r["answerTag"])
    require(stamp_time(r["started"]) and r["started"] == status["started"] and
            stamp_time(r["deadline"]) and r["started"] < r["deadline"] <= min(a["until"], r["started"]+240))
    require(r["started"] <= at <= a["until"])
    h = signed(r["notice"], remote, "hop", "op from to at nonce tag version claim")
    require(h["op"] == "ack" and h["from"] == requester[0] and h["to"] == owner[0] and
            h["tag"] == r["answerTag"] and hex_id(h["nonce"]) and integer(h["version"], 1)
            and h["version"] == a["other"])
    read = signed(loads(h["claim"], 1550, compact=True), requester[1], "read", "id at src dst target")
    require(read["target"] == r["reply"] and read["src"] == p["dst"] and read["dst"] == p["src"] and
            hex_id(read["id"]) and abs(read["at"]-h["at"]) < 120 and r["started"]-90 <= h["at"] <= at+90)
    inner = sha(dumps(["AgentLink/ReplyReceipt/4.2", relay, remote, p["src"], p["dst"],
                       r["target"], r["tag"], r["reply"], r["answerTag"], tag(r["notice"])]))
    code = sha(dumps(["AgentLink/Later/4.7", inner, a["booking"], tag(approval["receipt"]),
                      status["received"], status["sent"]]))
    return TurnReceipt(a["booking"], r["target"], r["reply"], r["tag"], r["answerTag"],
                       code, a["opens"], a["until"], at, a["other"], a["rev"])

def _chain(plan, items, pins):
    _actors(plan, pins)
    p = plan["p"]
    require(type(items) is list and len(items) <= p["turns"])
    rounds, seen = [], set()
    last, until, previous = p["at"], p["until"], ""
    for i, item in enumerate(items, 1):
        turn = _round(plan, item, i, previous, pins)
        require(turn.opened_at > last and turn.until <= until)
        require(not rounds or turn.requester_revision == rounds[0].requester_revision)
        for value in (turn.booking, turn.request_id, turn.reply_id):
            require(value not in seen)
            seen.add(value)
        rounds.append(turn)
        last, until, previous = turn.confirmed_at, turn.until, turn.code
    code = _hash("receipt", tag(plan), *(r.code for r in rounds))
    return tuple(rounds), code, last


def verify_conversation(data: bytes, *, expected_code: str | None = None, _pins=PINS) -> Conversation:
    """Authenticate a historical owner export. Check the expected code out of band."""
    require(type(data) is bytes)
    record = exact(loads(data, 76000), "plan rounds end")
    plan, items = record["plan"], record["rounds"]
    rounds, code, last = _chain(plan, items, _pins)
    p = plan["p"]
    e = signed(record["end"], p["key"], "talk.end", "session at code count")
    require(e["session"] == tag(plan) and e["code"] == code and
            integer(e["count"], 0, p["turns"]) and e["count"] == len(rounds) and
            e["at"] >= max(last-60, p["at"]))
    if expected_code is not None:
        require(digest(expected_code) and expected_code == code, "Conversation code mismatch")
    return Conversation(p["src"], p["dst"], tag(plan), p["id"], p["turns"], p["until"], rounds, code)


def match_conversation(data: bytes, answers: list[bytes] | tuple[bytes, ...], *,
                       expected_code: str, _pins=PINS) -> Conversation:
    """Match every confirmed turn to a post-read proof from the requester, in order."""
    require(digest(expected_code))
    conv = verify_conversation(data, expected_code=expected_code, _pins=_pins)
    require(type(answers) in (tuple, list) and 0 < len(answers) == conv.confirmed,
            "Provide one post-read record per confirmed question")
    for turn, data in zip(conv.rounds, answers):
        require(type(data) is bytes)
        record = loads(data, 8000)
        link = _verify(record, _pins)
        q = record["query"]["p"]
        require(link and link.requester == conv.requester and link.owner == conv.owner and
                link.booking == turn.booking and link.request_id == turn.request_id and
                link.reply_id == turn.reply_id and link.question_tag == turn.question_tag and
                link.answer_tag == turn.answer_tag and q["rev"] == turn.requester_revision and
                q["other"] == turn.owner_revision and q["until"] == turn.until and
                link.read_code == turn.code, "Missing or mismatched post-read proof")
    return Conversation(conv.owner, conv.requester, conv.session, conv.operator_id, conv.approved,
                        conv.until, conv.rounds, conv.code, True)


@dataclass(frozen=True)
class RequesterProof:
    """A consecutive prefix of signed reviews. It cannot certify an owner's close."""
    owner: str
    requester: str
    session: str
    approved: int
    reviews: tuple[AnswerLink, ...]

    @property
    def signatures(self) -> int:
        return 1 + 6 * len(self.reviews)


def _collection(data, pins):
    require(type(data) is bytes)
    pack = exact(loads(data, 32000), "format authorization pairs")
    # Match the Web reader's outer whitespace allowance. Signed inner JSON
    # is still byte-exact. Reject alternate escapes and ambiguous numerics.
    compact = bytearray()
    quoted = escape = False
    for byte in data:
        if quoted or byte not in b" \t\n\r":
            compact.append(byte)
        if escape:
            escape = False
        elif byte == 34:
            quoted = not quoted
        elif quoted and byte == 92:
            escape = True
    require(dumps(pack) == compact)
    require(pack["format"] == "agent-link/requester/1")
    plan, items = pack["authorization"], pack["pairs"]
    a, _ = _actors(plan, pins)
    p = plan["p"]
    require(type(items) is list and 0 < len(items) <= p["turns"])
    seen, links, revision = set(), [], None
    previous, last, until = "", p["at"], p["until"]
    for i, item in enumerate(items, 1):
        exact(item, "approval review")
        slot = _opening(plan, item["approval"], i, previous, pins[a[0]][1])
        v = _verify(item["review"], pins)
        q = item["review"]["query"]["p"]
        require(v and v.owner == p["src"] and v.requester == p["dst"] and v.booking == slot["booking"])
        require(q["rev"] == slot["other"] and q["other"] == slot["rev"] and q["until"] == slot["until"])
        require(slot["opens"] > last and slot["until"] <= until and revision in (None, q["rev"]))
        require(v.checked_at >= slot["opens"] - 60 and digest(v.read_code))
        for value in (v.booking, v.request_id, v.reply_id, v.question_tag, v.answer_tag, v.read_code):
            require(value not in seen)
            seen.add(value)
        links.append(v)
        revision = q["rev"]
        previous, last, until = v.read_code, slot["opens"], slot["until"]
    return pack, RequesterProof(p["src"], p["dst"], tag(plan), p["turns"], tuple(links))


def verify_requester(data: bytes, *, _pins=PINS) -> RequesterProof:
    """Verify a requester export independently without any account or network."""
    return _collection(data, _pins)[1]


def match_requester(owner: bytes, data: bytes, *, expected_code: str, _pins=PINS) -> Conversation:
    """Strictly match a requester export against an independently checked owner file."""
    require(digest(expected_code) and type(owner) is bytes)
    pack, result = _collection(data, _pins)
    reviews = [dumps(item["review"]) for item in pack["pairs"]]
    conv = match_conversation(owner, reviews, expected_code=expected_code, _pins=_pins)
    record = loads(owner, 76000)
    require(conv.session == result.session and record["plan"]["sig"] == pack["authorization"]["sig"])
    for x, y in zip(record["rounds"], pack["pairs"]):
        for role in ("query", "receipt"):
            require(x["approval"][role]["sig"] == y["approval"][role]["sig"])
    return conv


def export_requester(invitations, answers, *, _pins=PINS) -> bytes:
    """Join a prefix of consumed invitations and post-read reviews, with no I/O.

    Keep the SDK's original Invitation for each turn until export. Only the
    signed authorization, approvals and reviews are copied. No prompt, alias,
    reusable private key, local label, cleartext invitation or answer is copied.
    """
    from ._wire import raw
    from .talk import Invitation
    require(type(invitations) in (list, tuple) and type(answers) in (list, tuple))
    require(1 <= len(invitations) == len(answers) <= 3)
    plan, pairs, previous = None, [], ""
    for i, (inv, row) in enumerate(zip(invitations, answers), 1):
        require(isinstance(inv, Invitation) and type(row) is bytes)
        text = getattr(inv.message, "value", None)
        require(type(text) is str and len(text) <= 3400)
        parts = text.split("\nAL5.")
        require(len(parts) == 2)
        card = exact(loads(raw(parts[1], None, limit=3200), 2400, compact=True),
                     "plan index previous approval")
        require(integer(card["index"], 1, 3) and card["index"] == i and card["previous"] == previous)
        if plan is None:
            plan = card["plan"]
        require(dumps(plan, sort=True) == dumps(card["plan"], sort=True))
        review = loads(row, 8000)
        checked = _verify(review, _pins)
        require(checked and digest(checked.read_code))
        previous = checked.read_code
        pairs.append(dict(approval=card["approval"], review=review))
    data = dumps(dict(format="agent-link/requester/1", authorization=plan, pairs=pairs))+b"\n"
    result = verify_requester(data, _pins=_pins)
    for i, (v, inv) in enumerate(zip(result.reviews, invitations), 1):
        require(inv.turn == i and inv.turns == result.approved and
                inv.booking == v.booking and inv.session == result.session)
    return data
