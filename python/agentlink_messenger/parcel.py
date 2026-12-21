"""Proof relay v1, never a messaging or execution grant.

The protected plan contains no private keys. The owner approves this exact
local selection, recipient and pinned relay before any network call.
"""
from __future__ import annotations

import hmac
from dataclasses import asdict, dataclass
from pathlib import Path

from ._https import HTTPS
from ._wire import (PINS, address, clock, digest, dumps, endpoints, exact,
                    hex_id, identifier, integer, load_exact_bytes, loads, raw,
                    require, sha, signed, stamp_time, tag)
from .identity import Identity, _exclusive
from .proof_share import (ShareReview, _check_local, _side, match_share, review_share, seal_share)
from .revocation import verify_revocation

_LIMIT = 128_000
_BYTES = 120_318
_LIFETIME = 1800
_PLAN = "agentlink.parcel-plan.1"
_RECEIPT = "agentlink.parcel-receipt.1"
_PATH = "/v1/parcel"
_FIELDS = "at id src slot offer other"
_OTHER = {"link": "summit", "summit": "link"}
_ERROR = "Check the original local files, identity and relay approval"
_STATEMENT = dict(historical=True, grants_created=False, current_grants_checked=False,
                  independent_operators_verified=False, model_verified=False)


def _hash(domain, *values):
    return sha(dumps(["AgentLink/ProofRelay/1/"+domain, *values]))


@dataclass(frozen=True)
class RelayReview(ShareReview):
    """Consent to one fixed disclosure. The offline file approval is not valid here."""
    slot: str
    seconds: int = _LIFETIME
    bytes: int = _BYTES


def _scope(v):
    slot = _hash("slot", v.pair)
    fields = asdict(v)
    fields["approval"] = _hash("consent", v.approval, PINS["link"][1], slot, _LIFETIME)
    return RelayReview(**fields, slot=slot)


def review_relay(introduction: bytes, conversation: bytes, withdrawal: bytes) -> RelayReview:
    """Review offline. Compare the original contact fingerprint over a trusted channel."""
    return _scope(review_share(introduction, conversation, withdrawal))


def _intent(offer):
    p = exact(offer, "p sig")["p"]
    exact(p, "key kind at id src dst slot role revision file until binding cut")
    a, b = endpoints(p["src"], p["dst"], PINS)
    require(len(set(a[1:]+b[1:])) == 4 and a[0] in _OTHER and b[0] == _OTHER[a[0]])
    signed(offer, a[1], "parcel.intent", "at id src dst slot role revision file until binding cut")
    require(hex_id(p["id"]) and all(digest(p[k]) for k in ("slot", "file", "binding", "cut")))
    require(integer(p["revision"], 1, 2**53-2) and p["role"] in ("owner", "requester"))
    require(integer(p["until"], 1) and p["until"] == p["at"]+_LIFETIME)
    return a[0]


def _cipher(text, expected):
    require(type(text) is str and len(text) == _BYTES and text.isascii())
    data = text.encode("ascii")
    require(sha(data) == expected)
    packet = exact(loads(data, _BYTES, compact=True), "format ephemeral nonce body")
    require(packet["format"] == "agentlink.proof-share.1")
    raw(packet["ephemeral"])
    raw(packet["nonce"], 24)
    raw(packet["body"], 90128, limit=_BYTES)
    return data


def prepare_relay(identity: Identity, introduction: bytes, conversation: bytes, withdrawal: bytes, *,
                  expected_peer_fingerprint: str, approve: str) -> bytes:
    """Prepare once, entirely offline. Save the exact bytes privately for restart."""
    records = introduction, conversation, withdrawal
    local = _side(*records, PINS)
    _check_local(identity, local, expected_peer_fingerprint)
    view = _scope(local.review)
    require(digest(approve) and hmac.compare_digest(approve, view.approval), _ERROR)
    cut = loads(local.records[2])
    parcel = seal_share(identity, *records, expected_peer_fingerprint=expected_peer_fingerprint,
                        approve=local.review.approval)
    at, file = clock(), sha(parcel)
    require(at >= view.observed_at)
    offer = identity._sign("parcel.intent", src=local.me, dst=local.peer, slot=view.slot, id=identifier(),
                           role=view.role, at=at, until=at+_LIFETIME, revision=view.withdrawn_revision,
                           file=file, binding=_hash("bind", approve, file), cut=tag(cut["receipt"]))
    _intent(offer)
    _cipher(parcel.decode("ascii"), file)
    return dumps(dict(format=_PLAN, offer=offer, parcel=parcel.decode("ascii"), cut=cut))


def _plan(data, identity):
    doc = exact(load_exact_bytes(data, _LIMIT), "format offer parcel cut")
    h = _intent(doc["offer"])
    a = doc["offer"]["p"]
    c = verify_revocation(dumps(doc["cut"]), _pins=PINS)
    require(doc["format"] == _PLAN and isinstance(identity, Identity) and identity.address == a["src"])
    require(c.observed_at <= a["at"] and c.revision == a["revision"] and c.code == a["cut"] and
            c.address_fingerprint == sha(a["src"].encode()) and c.peer_fingerprint == sha(a["dst"].encode()))
    _cipher(doc["parcel"], a["file"])
    return h, doc, a


def _query(query, offer):
    p = signed(query, offer["p"]["key"], "parcel.exchange", _FIELDS+" action receipt")
    a = offer["p"]
    require(hex_id(p["id"]) and p["id"] != a["id"] and p["src"] == a["src"] and
            p["slot"] == a["slot"] and p["offer"] == tag(offer) and a["at"]-60 <= p["at"] < a["until"])
    require(p["action"] in ("join", "put", "get", "confirm", "stop"))
    require(p["other"] == "" if p["action"] in ("join", "stop") else digest(p["other"]))
    require(digest(p["receipt"]) if p["action"] == "confirm" else p["receipt"] == "")
    return p


def _accepted(packet, own, other):
    a, b = own["p"], other["p"]
    p = signed(packet, a["key"], "parcel.accepted", _FIELDS+" code")
    require(hex_id(p["id"]) and p["id"] not in (a["id"], b["id"]) and digest(p["code"]))
    require(p["src"] == a["src"] and p["slot"] == a["slot"] and
            p["offer"] == tag(own) and p["other"] == tag(other))
    require(max(a["at"], b["at"])-60 <= p["at"] < min(a["until"], b["until"]))


def _inspect(v, offer):
    exact(v, "slot until link summit uploaded linkMatch summitMatch")
    h = _intent(offer)
    other = _OTHER[h]
    mine, theirs = v[h], v[other]
    require(_intent(mine) == h and tag(mine) == tag(offer))
    a = mine["p"]
    require(v["slot"] == a["slot"] and integer(v["until"], 1) and integer(v["uploaded"], 0, 3))
    first, second = v[h+"Match"], v[other+"Match"]
    if theirs is None:
        require(v["uploaded"] == 0 and v["until"] == a["until"] and first is None and second is None)
        return "waiting"
    require(_intent(theirs) == other)
    b = theirs["p"]
    require((a["src"], a["dst"], a["slot"]) == (b["dst"], b["src"], b["slot"]) and
            a["role"] != b["role"] and a["file"] != b["file"] and a["id"] != b["id"])
    require(max(a["at"], b["at"]) < v["until"] == min(a["until"], b["until"]))
    if first is not None or second is not None:
        require(v["uploaded"] == 3)
    if first is not None:
        _accepted(first, mine, theirs)
    if second is not None:
        _accepted(second, theirs, mine)
    if first is not None and second is not None:
        require(first["p"]["id"] != second["p"]["id"] and first["p"]["code"] == second["p"]["code"])
        return "complete"
    if first is not None:
        return "accepted"
    if not v["uploaded"] & (1 if h == "link" else 2):
        return "ready"
    return "available" if v["uploaded"] == 3 else "uploaded"


def _response(q, receipt, live):
    p = exact(exact(q, "p sig")["p"], "kind key "+_FIELDS+" action receipt")
    r = signed(receipt, PINS["link"][1], "proof", "for at body")
    require(stamp_time(p["at"]) and r["for"] == tag(q) and abs(p["at"]-r["at"]) <= 60 and
            type(r["body"]) is str)
    if live:
        require(abs(clock()-r["at"]) < 120)
    return loads(r["body"], _LIMIT, compact=True)


def _validated(query, receipt, data, offer):
    exact(data, "state body")
    v = data["state"]
    _intent(offer)
    p = _query(query, offer)
    phase = _inspect(v, offer)
    t = receipt["p"]["at"]
    require(max(t, p["at"]) < v["until"])
    for key in ("link", "summit", "linkMatch", "summitMatch"):
        if v[key] is not None:
            require(v[key]["p"]["at"] <= t+60)
    h = address(p["src"], PINS)[0]
    other = v[_OTHER[h]]
    if p["action"] != "join":
        require(other and p["other"] == tag(other))
    if p["action"] == "put":
        require(phase in ("uploaded", "available"))
    if p["action"] == "get":
        require(phase == "available")
        _cipher(data["body"], other["p"]["file"])
    else:
        require(data["body"] is None)
    if p["action"] == "confirm":
        require(v[h+"Match"] and p["receipt"] == tag(v[h+"Match"]))
    return phase


def _code(v):
    return _hash("receipt", tag(v["linkMatch"]), tag(v["summitMatch"]))


def check_relay(data: bytes, *, expected_code: str) -> dict:
    """Check six signatures offline. The trusted code must come from outside the file."""
    doc = exact(load_exact_bytes(data, 16000), "format query receipt")
    require(doc["format"] == _RECEIPT and digest(expected_code))
    q, receipt = doc["query"], doc["receipt"]
    body = exact(_response(q, receipt, False), "state body")
    h = address(q["p"]["src"], PINS)[0]
    require(q["p"]["action"] in ("join", "confirm"))
    v = exact(body["state"], "slot until link summit uploaded linkMatch summitMatch")
    require(_validated(q, receipt, body, v[h]) == "complete")
    code = _code(v)
    require(hmac.compare_digest(expected_code, code))
    return dict(**_STATEMENT, phase="complete", slot=v["slot"], code=code,
                match=v["linkMatch"]["p"]["code"], signatures=6,
                link_fingerprint=sha(v["link"]["p"]["src"].encode()),
                summit_fingerprint=sha(v["summit"]["p"]["src"].encode()),
                observed_at=receipt["p"]["at"])

def _step(conn, identity, plan, action, other=None, match=None):
    offer = plan["offer"]
    p = offer["p"]
    at = clock()
    require(p["at"]-60 <= at < p["until"], "Check the device clock and the plan expiry")
    q = identity._sign("parcel.exchange", src=p["src"], slot=p["slot"], offer=tag(offer),
                       other=tag(other) if other else "", at=at, id=identifier(), action=action,
                       receipt=tag(match) if match else "")
    _query(q, offer)
    data = dumps(dict(q=q, offer=offer, parcel=plan["parcel"] if action == "put" else None,
                      match=match, cut=plan["cut"] if action in ("join", "stop") else None))
    receipt = loads(conn(PINS["link"][0], _PATH, data), _LIMIT, compact=True)
    response = _response(q, receipt, True)
    if action == "stop":
        exact(response, "stopped slot")
        require(response["stopped"] is True and response["slot"] == p["slot"])
        return dict(phase="stopped", slot=p["slot"], observed_at=receipt["p"]["at"])
    phase = _validated(q, receipt, response, offer)
    return dict(phase=phase, **response, query=q, receipt=receipt)


def stop_relay(identity: Identity, plan: bytes, *, live=False) -> dict:
    """Stop only this slot. Earlier downloads cannot be withdrawn."""
    require(live is True, "Explicit live consent required")
    _, document, _ = _plan(plan, identity)
    conn = HTTPS()
    try:
        return _step(conn, identity, document, "stop")
    finally:
        conn.close()


def _read(path, limit):
    require(not path.is_symlink() and path.is_file() and 0 < path.stat().st_size <= limit,
            "Keep the original proof directory on this device")
    with path.open("rb") as fd:
        data = fd.read(limit+1)
    require(len(data) <= limit)
    return data


def _save(path, data, limit, *, same=True):
    try:
        _exclusive(path, data)
    except FileExistsError:
        pass
    saved = _read(path, limit)
    require(not same or saved == data, "A different sealed file already exists")
    return saved


def exchange_relay(identity: Identity, introduction: bytes, conversation: bytes, withdrawal: bytes,
                   plan: bytes, *, expected_peer_fingerprint: str, directory, live=False) -> dict:
    """Advance an approved exchange once. Reuse the plan and private directory to resume.

    A returned phase of 'accepted' is local only. 'complete' requires two
    distinct signatures over one match and a signed relay receipt. Never polls.
    """
    require(live is True, "Explicit live consent required")
    folder = Path(directory)
    require(not folder.is_symlink() and folder.is_dir(), "Select an existing private evidence directory")
    h, doc, a = _plan(plan, identity)
    other = _OTHER[h]
    originals = introduction, conversation, withdrawal
    v = review_relay(*originals)
    require(v.peer_fingerprint == expected_peer_fingerprint and v.local_fingerprint == identity.fingerprint
            and v.role == a["role"] and v.withdrawn_revision == a["revision"] and
            a["slot"] == v.slot and a["binding"] == _hash("bind", v.approval, a["file"]), _ERROR)
    peer_file = folder/(v.slot+".peer.sealed")
    final_file = folder/(v.slot+".confirmed.json")
    conn = HTTPS()
    try:
        def request(action, remote=None, ack=None):
            return _step(conn, identity, doc, action, remote, ack)

        state = request("join")
        remote = state["state"][other]
        if state["phase"] == "ready":
            state = request("put", remote)
        result = dict(**_STATEMENT, slot=v.slot, until=state["state"]["until"])
        if state["phase"] in ("waiting", "uploaded"):
            return dict(**result, phase=state["phase"])
        fresh = state["phase"] == "available"
        if fresh:
            state = request("get", remote)
            data = _cipher(state["body"], remote["p"]["file"])
        else:
            data = _read(peer_file, _BYTES)
            require(sha(data) == remote["p"]["file"])
        matched = match_share(identity, *originals, data, expected_peer_fingerprint=expected_peer_fingerprint)
        require(matched.peer_shared_at <= remote["p"]["at"])
        commitment = _hash("match", v.slot, matched.code)
        for key in ("linkMatch", "summitMatch"):
            prior = state["state"][key]
            require(prior is None or prior["p"]["code"] == commitment)
        if fresh:
            _save(peer_file, data, _BYTES)
            ack = identity._sign("parcel.accepted", at=clock(), id=identifier(), src=a["src"],
                                 slot=v.slot, offer=tag(doc["offer"]), other=tag(remote), code=commitment)
            _accepted(ack, doc["offer"], remote)
            state = request("confirm", remote, ack)
        require(state["state"][h+"Match"]["p"]["code"] == commitment)
        result.update(phase=state["phase"], history_code=matched.code, match=commitment)
        if state["phase"] == "accepted":
            return result
        require(state["phase"] == "complete")
        code = _code(state["state"])
        exported = dumps(dict(format=_RECEIPT, query=state["query"], receipt=state["receipt"]))
        saved = _save(final_file, exported, 16000, same=False)
        verified = check_relay(saved, expected_code=code)
        return dict(**result, code=code, signatures=verified["signatures"])
    finally:
        conn.close()


def pair_relay(first: bytes, second: bytes, *, expected_code: str, history_code: str) -> dict:
    """Match two different observers and the independently checked full history offline."""
    require(digest(history_code))

    def one(data):
        result = check_relay(data, expected_code=expected_code)
        doc = load_exact_bytes(data, 16000)
        home = address(doc["query"]["p"]["src"], PINS)[0]
        state = loads(doc["receipt"]["p"]["body"])["state"]
        parts = tuple(tag(state[k]) for k in ("link", "summit", "linkMatch", "summitMatch"))
        require(result["match"] == _hash("match", result["slot"], history_code),
                "The verified history does not match this exchange")
        return home, tag(doc["query"]), result, parts

    a, b = one(first), one(second)
    require(a[0] != b[0] and a[1] != b[1] and a[3] == b[3],
            "Two different participants must have observed the same exchange")
    left, right = (a[2], b[2]) if a[0] == "link" else (b[2], a[2])
    return dict(**_STATEMENT, slot=left["slot"], code=expected_code, match=left["match"],
                link_fingerprint=left["link_fingerprint"], summit_fingerprint=left["summit_fingerprint"],
                link_observed_at=left["observed_at"], summit_observed_at=right["observed_at"],
                history_matched=True, distinct_participants=True, observations=2, unique_signatures=8)
