"""Check the same two signing addresses through introduction, replies and revocation."""
from __future__ import annotations

from dataclasses import dataclass

from ._wire import PINS, dumps, load_exact_bytes, require, sha, tag
from .conversation import Conversation, match_requester
from .identity import fingerprint
from .meeting_receipt import MeetingReceipt, _match_meetings
from .revocation import Revocation, verify_revocation


@dataclass(frozen=True, repr=False)
class ContactConversation:
    """Historical agreement only. Evidence cannot identify people or a model."""
    host: MeetingReceipt
    guest: MeetingReceipt
    conversation: Conversation
    owner_revocation: Revocation
    requester_revocation: Revocation
    code: str

    @property
    def requester_role(self):
        return ("host" if fingerprint(self.conversation.requester) == self.host.host_fingerprint
                else "guest")

    @property
    def model_verified(self):
        return False

    @property
    def independent_operators_verified(self):
        return False


def verify_contact_conversation(meeting_a: bytes, meeting_b: bytes, owner: bytes, requester: bytes,
                                revocation_a: bytes, revocation_b: bytes, *, host_code: str,
                                guest_code: str, conversation_code: str) -> ContactConversation:
    """Require two meeting records, two complete talk records and both exact revocations.

    Use the two original introduction codes and the owner's final comparison code
    from independent sources. An introduction and a revocation may each cover
    multiple conversations. Verification neither imports a contact nor checks
    present access. New grants may postdate both receipts.
    """
    return _verify_chain(meeting_a, meeting_b, owner, requester, revocation_a, revocation_b,
                         host_code, guest_code, conversation_code, PINS)


def _verify_chain(meeting_a, meeting_b, owner, requester, revocation_a, revocation_b,
                  host_code, guest_code, conversation_code, pins):
    for item in (meeting_a, meeting_b):
        load_exact_bytes(item, 7600)
    host, guest = _match_meetings(meeting_a, meeting_b, host_code, guest_code, pins)
    a, b = (load_exact_bytes(record, limit) for record, limit in
            ((owner, 76_000), (requester, 32_000)))
    conversation = match_requester(owner, requester, expected_code=conversation_code, _pins=pins)
    require(conversation.confirmed == conversation.approved and conversation.paired,
            "The original plan needs a paired read for every turn")
    service = fingerprint(conversation.owner)
    visitor = fingerprint(conversation.requester)
    require({host.host_fingerprint, host.guest_fingerprint} == {service, visitor},
            "Introduction and signed conversation used different addresses")
    require(max(host.observed_at, guest.observed_at) <= a["plan"]["p"]["at"],
            "The meeting observations must precede or coincide with the original plan")
    cuts = [verify_revocation(item, _pins=pins) for item in (revocation_a, revocation_b)]
    by_src = {item.address_fingerprint: item for item in cuts}
    require(set(by_src) == {service, visitor}, "Provide one signed cut from each side")
    s, v = by_src[service], by_src[visitor]
    require(s.peer_fingerprint == visitor and v.peer_fingerprint == service and
            all((t.owner_revision, t.requester_revision) == (s.revision, v.revision)
                for t in conversation.rounds), "Wrong contact or revoked grant revision")
    reviewed = [item["review"]["receipt"] for item in b["pairs"]]
    last = max(a["end"]["p"]["at"], *(t.confirmed_at for t in conversation.rounds),
               *(r["p"]["at"] for r in reviewed))
    require(min(s.observed_at, v.observed_at) >= last,
            "Signed revocations must cover the completed plan and all read observations")
    # Hash signed message references in fixed role order. Outer indentation and
    # the order of the two meeting or revocation files never select the roles.
    codes = [tag(load_exact_bytes(item.to_bytes(), 7600)["receipt"]) for item in (host, guest)]
    code = sha(dumps(["AgentLink/ContactConversation/1", *codes, conversation.session,
                      conversation.code, tag(a["end"]), *map(tag, reviewed), s.code, v.code]))
    return ContactConversation(host, guest, conversation, s, v, code)
