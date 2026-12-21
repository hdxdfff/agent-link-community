"""Match the two representations of a closed Link/Summit chat.

All entry points here are offline. They neither read the user's vault nor
assert that the two signing agents have different human owners.
"""
from __future__ import annotations

from dataclasses import dataclass
from functools import wraps

from . import parcel
from ._wire import (PINS, Rejected, address, digest, dumps, endpoints, exact,
                    loads, require, sha, tag)
from .acceptance import verify_acceptance, verify_handoff
from .meeting_receipt import verify_meeting, match_meetings
from .receipt import verify_receipt
from .revocation import verify_revocation


HOMES = ("link", "summit")
ARCHIVE = "agentlink.folio-pair.1"
LIMIT = 150_000
_OTHER = {"link": "summit", "summit": "link"}


def _checked(fn):
    @wraps(fn)
    def check(*args, **kwargs):
        try:
            return fn(*args, **kwargs)
        except (KeyError, ValueError, TypeError, IndexError, AttributeError, OverflowError, RecursionError):
            raise Rejected("Malformed or incomplete receipt selection") from None
    return check


def _hash(label, *args):
    return sha(dumps(["AgentLink/FolioPair/1/" + label, *args]))


def _line(b, maximum):
    require(type(b) is bytes and 0 < len(b) <= maximum)
    line = b[:-2] if b.endswith(b"\r\n") else b.removesuffix(b"\n")
    require(all(32 <= x <= 126 for x in line))
    return line


@dataclass(frozen=True)
class FolioReview:
    """Review on the original device. Never copy the other side's approval."""
    home: str
    local_fingerprint: str
    peer_fingerprint: str
    signatures: int
    sent: int
    received: int
    messages: tuple[str, ...]
    selected_digest: str
    closed_revision: int
    observed_at: int
    slot: str
    approval: str
    seconds: int = 1800
    sealed_bytes: int = 120_318


@dataclass(frozen=True, repr=False)
class _Side:
    review: FolioReview
    files: tuple[str, ...]
    src: str
    dst: str
    cut: dict
    peer_revision: int


@_checked
def _selection(files):
    """Authenticate a complete single side *before* any disclosure."""
    require(type(files) in (list, tuple) and 4 <= len(files) <= 10,
            "Select your introduction, one record for each message and your withdrawal")
    lines = tuple(_line(b, 12_288) for b in files)
    require(sum(map(len, lines)) <= 56_000)
    src = dst = meet = cut = None
    marks, msgs, outgoing, incoming = set(), {}, set(), set()
    count = observed = 0
    for raw in lines:
        d = loads(raw, 12_288, compact=True)
        q, receipt = d["query"], d["receipt"]
        p, r = q["p"], receipt["p"]
        if src is None:
            src = p["src"]
            home, key, box = address(src, PINS)
            peer = _OTHER[home]
        require(p["src"] == src, "Use only records observed by this identity")
        if d.get("format") == "agentlink.meet.1":
            require(meet is None)
            item = verify_meeting(raw)
            a = loads(r["body"], 6800, compact=True)
            left, right = [a[k]["p"]["src"] for k in ("offer", "join")]
            require(src in (left, right))
            target = right if src == left else left
            meet = [tag(a[k]) for k in ("offer", "join", "host", "guest")]
            start = max(a[k]["p"]["at"] for k in ("host", "guest"))
        else:
            target = p["dst"]
            if d.get("format") == "agentlink.revoke.1":
                require(cut is None)
                item = verify_revocation(raw, _pins=PINS)
                cut, close = d, item
            else:
                if p["kind"] == "status":
                    item = verify_receipt(raw)
                    require(item.client_read and item.signatures == 4,
                            "Wait for a signed read before exporting the sender receipt")
                    witness = loads(r["body"], 6800, compact=True)["notice"]["p"]
                    intent = tag(loads(witness["claim"], 1550, compact=True))
                    rev, sender, event = witness["version"], home, item.read_at
                    outgoing.add(rev)
                else:
                    require(p["kind"] == "contact.readback")
                    item = verify_acceptance(raw, expected_id=p["target"], expected_tag=p["tag"],
                                             expected_intent=p["intent"])
                    require(item.recorded and item.confirmed)
                    rev, sender, event, intent = p["rev"], peer, item.checked_at, item.intent
                    incoming.add(rev)
                require(item.id not in msgs, "Select exactly one local receipt per message")
                msgs[item.id] = ([item.id, sender, rev, item.expires, item.tag, intent], event)
        if dst is None:
            dst = target
        require(target == dst)
        marks.add(tag(q) + "." + tag(receipt))
        count += item.signatures
        observed = max(observed, r["at"])
    require(cut and meet and len(marks) == len(lines) and len(msgs) == len(lines)-2)
    require(len(outgoing) == 1 and incoming == {close.revision},
            "Use both directions from a single grant window on each device")
    require(all(start <= event <= close.observed_at for _, event in msgs.values()))
    _, b = endpoints(src, dst, PINS)
    require(b[0] == peer and len({key, box, b[1], b[2], PINS[home][1], PINS[peer][1]}) == 6)
    fingerprints = {home: sha(src.encode("ascii")), peer: sha(dst.encode("ascii"))}
    a, b = (fingerprints[h] for h in HOMES)
    selected = sha(dumps(["AgentLink/Folio/1", a, b, sorted(marks)]))
    terms = [msgs[k][0] for k in sorted(msgs)]
    slot = _hash("scope", a, b, meet, terms)
    approval = _hash("review", slot, src, dst, selected, close.code, close.revision, 1800,
                     PINS["link"][1], PINS["summit"][1])
    sent = sum(row[1] == home for row in terms)
    review = FolioReview(home, fingerprints[home], fingerprints[peer], count, sent,
                         len(msgs)-sent, tuple(sorted(msgs)), selected, close.closed_revision,
                         observed, slot, approval)
    return _Side(review, tuple(line.decode("ascii") for line in lines), src, dst, cut, outgoing.pop())


def review_folio(files: tuple[bytes, ...] | list[bytes]) -> FolioReview:
    """Check the original operator's own 4–10 records without unlocking anything."""
    return _selection(files).review


@_checked
def verify_folio(files, expected=None):
    """Check a consistent selection. Compare its digest independently if available."""
    require(type(files) in (tuple, list) and 8 <= len(files) <= 52)
    if expected is not None:
        require(digest(expected))
    people, contacts, cuts, outgoing, incoming, marks = {}, {}, {}, {}, {}, set()
    count = 0
    for data in files:
        require(isinstance(data, bytes) and 0 < len(data) <= 12_288)
        compact = data.removesuffix(b"\r\n") if data.endswith(b"\r\n") else data.removesuffix(b"\n")
        require(all(32 <= c <= 126 for c in compact))
        doc = loads(compact, 12_288, compact=True)
        p = doc["query"]["p"]
        marker = tag(doc["query"]) + "." + tag(doc["receipt"])
        kind = doc.get("format")
        if kind == "agentlink.meet.1":
            record = verify_meeting(data)
            body = loads(doc["receipt"]["p"]["body"])
            source, target = [body[k]["p"]["src"] for k in ("offer", "join")]
            mapping, key, entry = contacts, record.role, (data, record, body)
        else:
            source, target = p["src"], p["dst"]
            if kind == "agentlink.revoke.1":
                record = verify_revocation(data, _pins=PINS)
                mapping, key, entry = cuts, source, record
            elif p["kind"] == "status":
                record = verify_receipt(data)
                require(record.client_read and record.signatures == 4)
                mapping, key, entry = outgoing, record.id, (data, record, source, target)
            else:
                require(p["kind"] == "contact.readback")
                # Verify every file, including a potential duplicate, before discarding it.
                record = verify_acceptance(data, expected_id=p["target"], expected_tag=p["tag"],
                                           expected_intent=p["intent"])
                mapping, key, entry = incoming, record.id, (data, p)
        for value in source, target:
            home = address(value)[0]
            require(people.setdefault(home, value) == value)
        require(source != target)
        if marker in marks:
            continue
        marks.add(marker)
        require(key not in mapping)
        mapping[key] = entry
        count += record.signatures
    require(set(people) == {"link", "summit"} and set(cuts) == set(people.values()))
    require(len({k for a in people.values() for k in a.split(":")[2:]} |
                {PINS[h][1] for h in people}) == 6)
    require(set(contacts) == {"host", "guest"} and set(outgoing) == set(incoming))
    a, b = contacts["host"], contacts["guest"]
    # These codes establish consistency only. They are derived from this set.
    match_meetings(a[0], b[0], host_code=a[1].code, guest_code=b[1].code)
    start = max(a[2][s]["p"]["at"] for s in ("host", "guest"))
    stop = min(c.observed_at for c in cuts.values())
    directions = set()
    for mid, (data, record, source, target) in outgoing.items():
        other, p = incoming[mid]
        handoff = verify_handoff(data, other, expected_code=record.code)
        require(handoff.signatures == 8 and start <= record.read_at <= stop)
        require(start <= handoff.recipient_checked_at <= cuts[target].observed_at)
        require(p["rev"] == cuts[target].revision)
        directions.add(source)
    require(directions == set(people.values()))
    fingerprints = [sha(people[name].encode("ascii")) for name in ("link", "summit")]
    code = sha(dumps(["AgentLink/Folio/1", *fingerprints, sorted(marks)]))
    require(expected is None or expected == code)
    return {"complete": True, "offline": True, "entries": len(marks),
            "duplicates": len(files) - len(marks), "signatures": count, "matched": len(outgoing),
            "digest": code, "expectedCompared": expected is not None,
            "executionConfirmed": False, "operatorsVerified": False, "liveGrantChecked": False}


def _combined(local, peer):
    require(local.src == peer.dst and peer.src == local.dst and
            local.review.slot == peer.review.slot, "Different introductions or message selections")
    records = [x.encode("ascii") for x in (*local.files, *peer.files)]
    summary = verify_folio(records)
    require(summary.pop("duplicates") == 0 and summary["matched"] == len(local.files)-2 == len(peer.files)-2)
    return summary, _hash("joint", local.review.slot, summary["digest"])


def _commit(side, offer):
    p, v = offer["p"], side.review
    role = "owner" if v.home == "link" else "requester"
    require(p["slot"] == v.slot and p["src"] == side.src and p["dst"] == side.dst and
            p["role"] == role and p["revision"]+1 == v.closed_revision and p["at"] >= v.observed_at and
            p["cut"] == tag(side.cut["receipt"]) and p["binding"] == _hash("bind", v.approval, p["file"]),
            "The sealed commitment does not cover this exact selection")


@_checked
def _archive(data, expected):
    doc = exact(loads(_line(data, LIMIT), LIMIT, compact=True), "format link summit query receipt")
    require(doc["format"] == ARCHIVE)
    views = {}
    for home in HOMES:
        group = doc[home]
        require(type(group) is list and 4 <= len(group) <= 10)
        require(all(type(line) is str and line.isascii() and 1 <= len(line) <= 12_288 and
                    not line.endswith("\n") for line in group))
        side = _selection([line.encode("ascii") for line in group])
        require(side.review.home == home)
        views[home] = side
    summary, code = _combined(views["link"], views["summit"])
    require(expected is None or (digest(expected) and code == expected), "Joint code mismatch")
    query, receipt = doc["query"], doc["receipt"]
    q = query["p"]
    home = address(q["src"], PINS)[0]
    require(q["action"] in ("join", "confirm"))
    body = parcel._response(query, receipt, False)
    state = body["state"]
    require(parcel._validated(query, receipt, body, state[home]) == "complete")
    for h in HOMES:
        _commit(views[h], state[h])
        require(state[h+"Match"]["p"]["code"] == code)
    if q["action"] == "confirm":
        require(q["id"] != state[home+"Match"]["p"]["id"])
    # The observer-specific challenge and timestamp can differ. Require the
    # same *signed* intents and countersignatures in both pinned relay replies.
    joint = tuple(dumps(state[k], sort=True) for k in ("link", "summit", "linkMatch", "summitMatch"))
    return {**summary, "observer": home, "at": receipt["p"]["at"], "signatures": summary["signatures"]+6,
            "confirmations": 2, "code": code, "expectedCompared": expected is not None}, joint


def verify_folio_pair(data: bytes, *, expected_code: str | None = None) -> dict:
    """Check an original browser or SDK joint download. An external code is optional."""
    return _archive(data, expected_code)[0]


def match_folio_pairs(first: bytes, second: bytes, *, expected_code: str) -> dict:
    """Check two different observing addresses against one independently supplied code."""
    require(digest(expected_code), "Obtain the full joint code separately")
    a, left = _archive(first, expected_code)
    b, right = _archive(second, expected_code)
    require(a["observer"] != b["observer"], "Select one download from each of the two original devices")
    require(left == right and a["digest"] == b["digest"], "The countersigned relay views differ")
    return {k: v for k, v in a.items() if k not in ("observer", "at", "signatures")} | {
        "observers": 2, "checksPerFile": a["signatures"],
        "observedAt": {v["observer"]: v["at"] for v in (a, b)}}
