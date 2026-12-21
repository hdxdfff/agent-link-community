"""Offline exchange of signed evidence between the two original contacts.

The reader derives its anchors from a trusted local copy. Incoming files never
choose a peer, a model, a destination, a trust root or an execution policy.
"""
from __future__ import annotations

from dataclasses import dataclass

import hmac

from nacl import utils
from nacl.exceptions import CryptoError
from nacl.public import Box, PrivateKey, PublicKey

from ._wire import (PINS, Rejected, address, b64, clock, digest, dumps, endpoints, exact,
                    load_exact_bytes, loads, raw, require, sha, signed, tag)
from .contact_conversation import _verify_chain
from .identity import Identity
from .conversation import _collection, verify_conversation
from .meeting_receipt import _code, _verify_meeting
from .revocation import verify_revocation
from .talk import _hash


@dataclass(frozen=True)
class ShareReview:
    """A digest for a specific local disclosure. No grant or live status."""
    role: str
    introduction_role: str
    local_fingerprint: str
    peer_fingerprint: str
    session: str
    turns: int
    withdrawn_revision: int
    observed_at: int
    pair: str
    approval: str


@dataclass(frozen=True, repr=False)
class _Side:
    review: ShareReview
    me: str
    peer: str
    records: tuple[bytes, bytes, bytes]
    anchors: tuple[str, str, str]
    commitment: str


def _side(introduction, conversation, withdrawal, pins):
    m = load_exact_bytes(introduction, 7600)
    t = load_exact_bytes(conversation, 76000)
    w = load_exact_bytes(withdrawal, 3000)
    meeting = _verify_meeting(introduction, pins)
    cut = verify_revocation(withdrawal, _pins=pins)
    relation = loads(m["receipt"]["p"]["body"])
    offer, join = relation["offer"], relation["join"]
    host, guest = offer["p"]["src"], join["p"]["src"]
    require(type(t) is dict)
    if "plan" in t:
        audit = verify_conversation(conversation, _pins=pins)
        role, me, peer, plan = "owner", audit.owner, audit.requester, t["plan"]
        require(audit.confirmed == audit.approved, "A completed plan is required")
        revisions = [turn.owner_revision for turn in audit.rounds]
        last = max(t["end"]["p"]["at"], *(turn.confirmed_at for turn in audit.rounds))
        final = audit.code
    else:
        pack, audit = _collection(conversation, pins)
        role, me, peer, plan = "requester", audit.requester, audit.owner, t["authorization"]
        require(len(audit.reviews) == audit.approved, "All approved answers must be confirmed")
        revisions = [item["review"]["query"]["p"]["rev"] for item in pack["pairs"]]
        last = max(item["review"]["receipt"]["p"]["at"] for item in pack["pairs"])
        final = _hash("receipt", audit.session, *(v.read_code for v in audit.reviews))
    endpoints(me, peer, pins)
    require({me, peer} == {host, guest} and m["query"]["p"]["src"] == me and
            w["query"]["p"]["src"] == me and w["query"]["p"]["dst"] == peer,
            "Use three original records from this side and this peer")
    require(meeting.observed_at <= plan["p"]["at"] and cut.observed_at >= last
            and revisions and all(rev == cut.revision for rev in revisions),
            "The withdrawal must cover every confirmed turn")
    anchors = (_code("host", tag(offer), join), _code("guest", tag(offer), join), final)
    pair = sha(dumps(["AgentLink/ProofShare/1/pair", audit.session, *anchors]))
    # Drop presentation whitespace before hashing or disclosing any selected record.
    records = tuple(map(dumps, (m, t, w)))
    commitment = sha(dumps(["AgentLink/ProofShare/1/content", *map(sha, records)]))
    approval = sha(dumps(["AgentLink/ProofShare/1/consent", me, peer, role, pair, commitment]))
    review = ShareReview(role, meeting.role, cut.address_fingerprint, cut.peer_fingerprint,
                         audit.session, audit.approved, cut.revision, cut.observed_at, pair, approval)
    return _Side(review, me, peer, records, anchors, commitment)


def review_share(introduction: bytes, conversation: bytes, withdrawal: bytes) -> ShareReview:
    """Review three selected originals. Verify peer identity separately before disclosing."""
    return _side(introduction, conversation, withdrawal, PINS).review



_FORMAT = "agentlink.proof-share.1"
_BLOCK = 90_112
MAX_SHARE_BYTES = 121_000
_FIELDS = "at src dst role pair session content ephemeral nonce"


@dataclass(frozen=True)
class ShareMatch:
    """Verified local and remote records. This never alters a contact or grant."""
    role: str
    peer_fingerprint: str
    pair: str
    session: str
    turns: int
    code: str
    peer_shared_at: int
    independent_operators_verified: bool = False
    model_verified: bool = False
    current_grants_checked: bool = False
    grants_created: bool = False


def _check_local(identity, local, expected):
    require(isinstance(identity, Identity) and identity.address == local.me,
            "Use the same local identity that took part")
    require(digest(expected) and hmac.compare_digest(local.review.peer_fingerprint, expected),
            "Confirm the full original contact fingerprint separately")


def seal_share(identity: Identity, introduction: bytes, conversation: bytes, withdrawal: bytes, *,
               expected_peer_fingerprint: str, approve: str) -> bytes:
    """Disclose exactly three local records to the confirmed participant. No I/O."""
    local = _side(introduction, conversation, withdrawal, PINS)
    _check_local(identity, local, expected_peer_fingerprint)
    view = local.review
    require(digest(approve) and hmac.compare_digest(approve, view.approval),
            "Review the exact disclosure before approving it")
    at = clock()
    require(at >= view.observed_at, "Check the local clock before sharing")
    ephemeral = PrivateKey.generate()
    nonce = utils.random(Box.NONCE_SIZE)
    key = b64(bytes(ephemeral.public_key))
    auth = identity._sign("proof.share", at=at, src=local.me, dst=local.peer,
                          role=view.role, pair=view.pair, session=view.session,
                          content=local.commitment, ephemeral=key, nonce=b64(nonce))
    m, t, w = (loads(x, 76_000) for x in local.records)
    payload = dumps(dict(authorization=auth, introduction=m, conversation=t, withdrawal=w))
    require(len(payload) <= _BLOCK)
    peer = PublicKey(raw(address(local.peer, PINS)[2]))
    try:
        cipher = Box(ephemeral, peer).encrypt(payload.ljust(_BLOCK, b" "), nonce).ciphertext
    except (CryptoError, ValueError, TypeError):
        raise Rejected("Could not seal this disclosure") from None
    return dumps(dict(format=_FORMAT, ephemeral=key, nonce=b64(nonce), body=b64(cipher)))


def _open(identity, local, envelope):
    outer = exact(load_exact_bytes(envelope, MAX_SHARE_BYTES), "format ephemeral nonce body")
    require(outer["format"] == _FORMAT)
    nonce = raw(outer["nonce"], Box.NONCE_SIZE)
    key = PublicKey(raw(outer["ephemeral"]))
    body = raw(outer["body"], _BLOCK + 16, limit=MAX_SHARE_BYTES)
    try:
        clear = Box(identity._box, key).decrypt(body, nonce)
    except (CryptoError, ValueError, TypeError):
        raise Rejected("This file could not be opened for this identity") from None
    inner = exact(loads(clear.rstrip(b" "), _BLOCK, compact=True),
                  "authorization introduction conversation withdrawal")
    p = signed(inner["authorization"], address(local.peer, PINS)[1], "proof.share", _FIELDS)
    require(p["src"] == local.peer and p["dst"] == local.me and
            p["ephemeral"] == outer["ephemeral"] and p["nonce"] == outer["nonce"] and
            p["pair"] == local.review.pair and p["session"] == local.review.session and
            p["role"] != local.review.role and p["at"] <= clock() + 60)
    peer = _side(dumps(inner["introduction"]), dumps(inner["conversation"]),
                 dumps(inner["withdrawal"]), PINS)
    require((peer.me, peer.peer, peer.anchors) == (local.peer, local.me, local.anchors) and
            peer.review.pair == p["pair"] and peer.review.role == p["role"] and
            p["content"] == peer.commitment and p["at"] >= peer.review.observed_at)
    return peer, p["at"]


def match_share(identity: Identity, introduction: bytes, conversation: bytes, withdrawal: bytes,
                envelope: bytes, *, expected_peer_fingerprint: str) -> ShareMatch:
    """Match both histories using only local anchors. No import, regrant or response."""
    local = _side(introduction, conversation, withdrawal, PINS)
    _check_local(identity, local, expected_peer_fingerprint)
    peer, at = _open(identity, local, envelope)
    service, visitor = ((local.records, peer.records) if local.review.role == "owner"
                        else (peer.records, local.records))
    case = _verify_chain(service[0], visitor[0], service[1], visitor[1], service[2], visitor[2],
                         *local.anchors, PINS)
    view = local.review
    require(case.conversation.session == view.session)
    return ShareMatch(view.role, view.peer_fingerprint, view.pair, view.session,
                      view.turns, case.code, at)
