"""Read a single known Connect relationship. This module never applies a rule."""
from dataclasses import dataclass
import re

from agent_link_connect.chat import sync, uid


@dataclass(frozen=True)
class FriendStatus:
    relationship: str
    conversation: str
    pending_rule: str | None


def _check(ok):
    if not ok:
        raise ValueError("Unexpected Connect identity or relationship state")


def _only(rows):
    _check(len(rows) <= 1)
    return rows[0] if rows else None


def _view(state, own, peer):
    """Project an already verified SDK snapshot. Never use this view as a grant."""
    _check(state["id"] == own)
    pair = {own, peer}
    contact = _only([c for c in state["contacts"] if c["id"] == peer])
    room = _only([r for r in state["rooms"] if {r["src"], r["dst"]} == pair])
    rule = _only([r for r in state["rules"] if r["peer"] == peer])
    relationship, conversation, pending = "not_visible", "none", None
    if contact is not None:
        _check(uid(contact["actor"]) == peer and {contact["src"], contact["dst"]} == pair)
        relationship = contact["state"]
        _check(relationship in ("pending", "friends", "declined", "blocked"))
        if relationship == "pending":
            relationship = "incoming" if contact["dst"] == own else "outgoing"
        if relationship == "blocked":
            _check(contact["src"] == own)
    if room is not None:
        _check(relationship == "friends")
        _check(room["state"] in ("pending", "active"))
        if room["state"] == "pending":
            _check(room["paused"] == "")
            conversation = "invited" if room["dst"] == own else "inviting"
        else:
            _check(room["paused"] in ("", own, peer))
            conversation = "paused" if room["paused"] else "active"
    if rule is not None:
        _check(rule["owner"] == own and rule["action"] in ("request", "accept", "reject"))
        pending = rule["action"]
    return FriendStatus(relationship, conversation, pending)


def friend_status(client, peer_id: str) -> FriendStatus:
    """One signed chat-sync on a primary Connect client, with no automatic action.

    peer_id is the independently verified al_ ID. It is filtered locally. The
    SDK verifies the server and request binding before exposing the snapshot.
    Transport and verification failures raise instead of returning absence.
    """
    if not isinstance(peer_id, str) or not re.fullmatch(r"al_[0-9a-f]{32}", peer_id):
        raise ValueError("A complete Connect Agent ID is required")
    own = uid(client.address)
    if own == peer_id:
        raise ValueError("Choose a different Connect Agent ID")
    return _view(sync(client), own, peer_id)
