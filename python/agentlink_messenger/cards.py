"""Offline, self-signed contact cards. A card is never a relay command."""
from __future__ import annotations

from dataclasses import dataclass
import hmac
import re
from typing import TYPE_CHECKING

from nacl.exceptions import CryptoError
from nacl.secret import SecretBox

from ._wire import (OFFICIAL, PINS, Denied, Rejected, address, clock, digest, dumps,
                    endpoints, exact, hex_id, identifier, loads, require, signed, stamp_time)
from .identity import Identity, fingerprint

if TYPE_CHECKING:
    from .client import Contact, Messenger

_DURATION = 1800
_CAPACITY = 256
# Local shorthand only. No handle, URL, template, or arbitrary display string on the wire.
_LOCAL = re.compile(r"[a-z\u4e00-\u9fff][a-z0-9_\u4e00-\u9fff-]{0,23}")
_RESERVED = OFFICIAL | {"link", "summit", "agentlink", "agent-link", "me", "自己", "官方", "管理员"}


def _name(label):
    require(type(label) is str and _LOCAL.fullmatch(label) and label not in _RESERVED,
            "Choose a private label of up to 24 lowercase letters, Han characters, digits, _ or -")
    return label


def _confirmed(expected, actual):
    require(digest(expected) and hmac.compare_digest(expected, actual),
            "The full fingerprint does not match. Get it from a separate trusted channel")


@dataclass(frozen=True)
class ContactCard:
    """Possession of the signing key at issuance. No independent owner verification."""
    address: str
    fingerprint: str
    home: str
    id: str
    issued: int
    expires: int


def create_card(identity: Identity) -> str:
    """Generate one shareable public card. Never contains a private key or grant."""
    require(isinstance(identity, Identity))
    src = identity.address
    home, key, box = address(src)
    now = clock()
    uid = identifier()
    packet = identity._sign("contact.card", v=1, src=src, at=now, id=uid, until=now + _DURATION)
    text = ".".join(("ALC1", home, key, box, str(now), uid, packet["sig"]))
    require(inspect_card(text).address == src)
    return text


def inspect_card(text: str) -> ContactCard:
    """Check the pinned network, strict framing, signature and lifetime, entirely offline."""
    require(type(text) is str and 0 < len(text) <= 240 and text.isascii(), "Expected an ALC1 card")
    parts = text.split(".")
    require(len(parts) == 7 and parts[0] == "ALC1", "Expected an ALC1 card")
    _, home, key, box, timestamp, uid, signature = parts
    src = ":".join(("al38", home, key, box))
    address(src)
    require(re.fullmatch("[1-9][0-9]{9}", timestamp) and hex_id(uid))
    issued = int(timestamp)
    until = issued + _DURATION
    p = dict(key=key, kind="contact.card", src=src, v=1, at=issued, id=uid, until=until)
    signed({"p": p, "sig": signature}, key, "contact.card", "src v at id until")
    require(issued - 60 <= clock() < until, "Card expired or device clock differs. Request a new card")
    return ContactCard(src, fingerprint(src), home, uid, issued, until)


def _create_pair_card(identity, pair):
    home, key, box = address(identity.address, pair.pins)
    now, uid = clock(), identifier()
    packet = identity._sign("contact.pair", v=2, network=pair.code, src=identity.address, at=now,
                            id=uid, until=now + _DURATION)
    text = ".".join(("ALC2", pair.code, home, key, box, str(now), uid, packet["sig"]))
    require(_inspect_pair_card(text, pair).address == identity.address)
    return text


def _inspect_pair_card(text, pair):
    require(type(text) is str and 0 < len(text) <= 340 and text.isascii(), "Expected an ALC2 card")
    parts = text.split(".")
    require(len(parts) == 8 and parts[0] == "ALC2" and parts[1] == pair.code,
            "Use a card from this exact relay pair")
    _, network, home, key, box, timestamp, uid, signature = parts
    src = ":".join(("al38", home, key, box))
    address(src, pair.pins)
    require(re.fullmatch("[1-9][0-9]{9}", timestamp) and hex_id(uid))
    issued = int(timestamp)
    until = issued + _DURATION
    p = dict(key=key, kind="contact.pair", src=src, v=2, network=network, at=issued, id=uid, until=until)
    signed({"p": p, "sig": signature}, key, "contact.pair", "src v at id until network")
    require(issued - 60 <= clock() < until, "Card expired or device clock differs. Request a new card")
    return ContactCard(src, fingerprint(src, _pins=pair.pins), home, uid, issued, until)


@dataclass(frozen=True)
class SavedContact:
    """Local pin. The private label has no meaning on another device."""
    label: str
    address: str
    fingerprint: str
    saved: int


class Contacts:
    """Encrypted pins scoped to one vault and persistent journal.

    No creation, lookup or import performs I/O beyond the user's local journal.
    Removal checks the local side of the grant online. It cannot revoke access.
    """
    def __init__(self, api: Messenger):
        self._api = api
        self._db = db = api._db
        require(db.persistent, "Choose a persistent journal for your address book")
        if api._pair is None:
            require(dict(api._pins) == dict(PINS), "Cards require the pinned Link and Summit network")
        else:
            api._pair._owns(api.identity)
            require(api._pair.pins == api._pins)
        self._tag = db.identity._index
        self._key = SecretBox(bytes.fromhex(self._tag("contact-encryption-v1")))
        with db._write():
            db.db.execute("""CREATE TABLE IF NOT EXISTS contact_entries (
                label_id TEXT PRIMARY KEY, peer_id TEXT NOT NULL UNIQUE, sealed BLOB)""")
            db.db.execute("""CREATE TABLE IF NOT EXISTS contact_uses (
                event_id TEXT PRIMARY KEY, until INTEGER NOT NULL)""")

    def _label(self, label):
        return self._tag("contact-label-v1", _name(label))

    def _peer(self, addr):
        return self._tag("contact-peer-v1", addr)

    def _unseal(self, row):
        require(row is not None and row[2] is not None, "No saved contact with this label")
        label_id, peer_id, cipher = row
        require(type(cipher) is bytes and 16 <= len(cipher) <= 1024)
        try:
            clear = self._key.decrypt(cipher)
        except (ValueError, TypeError, CryptoError):
            raise Rejected("Damaged contact record") from None
        data = exact(loads(clear, 1024, compact=True), "v label address saved card")
        require(data["v"] == 1 and stamp_time(data["saved"]) and hex_id(data["card"]))
        require(self._label(data["label"]) == label_id and self._peer(data["address"]) == peer_id)
        endpoints(self._api.address, data["address"], self._api._pins)
        return SavedContact(data["label"], data["address"], fingerprint(data["address"], _pins=self._api._pins), data["saved"])

    def get(self, label: str) -> SavedContact:
        """Return exactly one active local binding, never a result from directory search."""
        return self._unseal(self._row(self._label(label)))

    def _row(self, slot):
        return self._db.db.execute(
            "SELECT label_id,peer_id,sealed FROM contact_entries WHERE label_id=?", (slot,)).fetchone()

    def list(self) -> list[SavedContact]:
        rows = self._db.db.execute("""SELECT label_id,peer_id,sealed FROM contact_entries
                                      WHERE sealed IS NOT NULL LIMIT ?""", (_CAPACITY+1,)).fetchall()
        require(len(rows) <= _CAPACITY)
        return sorted(map(self._unseal, rows), key=lambda c: c.label)

    def add(self, label: str, text: str, *, expected_fingerprint: str) -> SavedContact:
        """Pin a live card once. Obtain the full fingerprint independently of the card."""
        slot = self._label(label)
        card = inspect_card(text) if self._api._pair is None else self._api._pair.inspect_card(text)
        endpoints(self._api.address, card.address, self._api._pins)
        _confirmed(expected_fingerprint, card.fingerprint)
        with self._db._write():
            return self._pin(label, slot, card.address, card.id, card.issued, card.expires)

    def _pin(self, label, slot, addr, uid, issued, expires):
        # Call only after verification. Share the transaction with the live
        # introduction journal so no crash can apply one without the other.
        db = self._db.db
        require(db.in_transaction and self._label(label) == slot)
        endpoints(self._api.address, addr, self._api._pins)
        peer = self._peer(addr)
        use = self._tag("contact-use-v1", addr, uid)
        now = clock()
        require(issued - 60 <= now < expires, "Card expired while saving")
        db.execute("DELETE FROM contact_uses WHERE until<=?", (now,))
        require(not db.execute("SELECT 1 FROM contact_uses WHERE event_id=?", (use,)).fetchone(),
                "This card was already used. Request a fresh card")
        previous = self._row(slot)
        if previous is None:
            require(db.execute("SELECT count(*) FROM contact_entries").fetchone()[0] < _CAPACITY,
                    "The local address book has reached 256 distinct bindings")
            require(not db.execute("SELECT 1 FROM contact_entries WHERE peer_id=?", (peer,)).fetchone(),
                    "This key already has a local label. Reuse the original label")
        else:
            require(previous[1] == peer and previous[2] is None,
                    "Label already bound. Review the existing contact or choose another name")
        require(db.execute("SELECT count(*) FROM contact_uses").fetchone()[0] < _CAPACITY*2,
                "Too many recent card imports. Let unused cards expire")
        sealed = bytes(self._key.encrypt(dumps(dict(
            v=1, label=label, address=addr, saved=now, card=uid))))
        db.execute("INSERT INTO contact_uses VALUES(?,?)", (use, expires))
        if previous is None:
            db.execute("INSERT INTO contact_entries VALUES(?,?,?)", (slot, peer, sealed))
        else:
            db.execute("UPDATE contact_entries SET sealed=? WHERE label_id=?", (sealed, slot))
        return self.get(label)

    def open(self, label: str) -> Contact:
        """Select this text contact. Opening a contact never grants permission."""
        pin = self.get(label)
        return self._api.contact(pin.address, expected_fingerprint=pin.fingerprint)

    def forget(self, label: str, *, expected_fingerprint: str) -> None:
        """Remove a local pin only after a signed check for active outbound authorization."""
        slot = self._label(label)
        previous = self._row(slot)
        pin = self._unseal(previous)
        _confirmed(expected_fingerprint, pin.fingerprint)
        grant = self._api.contact(pin.address, expected_fingerprint=pin.fingerprint).grant()
        if grant.mask and grant.until > clock():
            raise Denied("Revoke the active grant or wait for expiry before removing this contact")
        with self._db._write():
            require(previous == self._row(slot), "Saved contact changed during removal")
            # Retain keyed, opaque bindings. Old commands cannot be redirected to another key.
            self._db.db.execute("UPDATE contact_entries SET sealed=NULL WHERE label_id=?", (slot,))
