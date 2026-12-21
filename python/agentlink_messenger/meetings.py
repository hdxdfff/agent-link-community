"""Private, bilateral contact discovery. These methods cannot send messages or change grants."""
from __future__ import annotations

from dataclasses import dataclass

from nacl.exceptions import CryptoError
from nacl.secret import SecretBox

from ._wire import (PINS, Rejected, address, clock, dumps, exact, identifier,
                    loads, require, tag)
from .cards import SavedContact, _confirmed, _name
from .identity import fingerprint
from .meeting_receipt import (MeetingReceipt, _code, _inspect, _locator,
                              _matches, _pair_fields, _parse, _participants,
                              _record, verify_meeting)


@dataclass(frozen=True, repr=False)
class MeetingPreview:
    """The public invitation and its signed challenge response. No guest fields."""
    locator: str
    inviter_fingerprint: str
    expires: int
    _reply: bytes


@dataclass(frozen=True, repr=False)
class Meeting:
    """Only your own public code is displayed. Get the other code independently."""
    role: str
    locator: str
    expires: int
    peer_fingerprint: str | None
    code: str | None
    confirmed: bool
    peer_confirmed: bool
    contact: SavedContact | None
    receipt: MeetingReceipt | None

    @property
    def status(self):
        if self.contact:
            return "saved"
        if self.code is None:
            return "invited"
        return "waiting" if self.confirmed else "compare"


@dataclass(frozen=True)
class PendingIntroduction:
    """A local hint only. A different participant may already have cancelled."""
    label: str
    role: str
    status: str
    expires: int


class Meetings:
    """One address per role, one live attempt per label, no implicit outbound retries."""

    def __init__(self, api):
        self._api = api
        self._book = api.contacts
        self._me, self._db = api.identity, api._db
        self._sql = self._db.db
        self._box = SecretBox(bytes.fromhex(self._me._index("meetings-1")))
        require(dict(api._pins) == dict(PINS))
        with self._db._write():
            self._sql.execute("""CREATE TABLE IF NOT EXISTS meetings (
              slot TEXT PRIMARY KEY, room TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL,
              ciphertext BLOB NOT NULL)""")
            self._sql.execute("DELETE FROM meetings WHERE expires<=?", (clock(),))

    def _request(self, home, q, *, preview=False):
        wire = self._api._request(PINS[home][0], "/v1/meet", dumps(q))
        record = _record(q, loads(wire, 6500))
        return _inspect(record, home, current=clock(), preview=preview), record

    def _slot(self, label):
        return self._me._index("meetings-label-1", _name(label))

    def _room(self, state):
        return self._me._index("meetings-room-1", tag(state["offer"]))

    def _row(self, label):
        return self._sql.execute("SELECT room, expires, ciphertext FROM meetings WHERE slot=?",
                                 (self._slot(label),)).fetchone()

    def _save(self, s, old):
        label = s["label"]
        require(self._row(label) == old, "Local introduction changed. Resume it on this device")
        until = s["offer"]["p"]["until"]
        require(clock() < until, "This invitation expired")
        sealed = bytes(self._box.encrypt(dumps(s)))
        if old is None:
            require(not self._book._row(self._book._label(label)),
                    "Use an unused private name. Existing and retired labels cannot be reassigned")
            require(not self._sql.execute("SELECT 1 FROM meetings WHERE room=?", (self._room(s),)).fetchone(),
                    "Invitation already in progress. Use resume")
            require(self._sql.execute("SELECT count(*) FROM meetings").fetchone()[0] < 16,
                    "Wait for a pending introduction to expire")
            self._sql.execute("INSERT INTO meetings VALUES(?,?,?,?)",
                              (self._slot(label), self._room(s), until, sealed))
        else:
            self._sql.execute("UPDATE meetings SET ciphertext=? WHERE slot=?", (sealed, self._slot(label)))
        return self._row(label)

    def _load(self, label):
        row = self._row(label)
        require(row is not None, "No pending introduction with this name. Check the name and expiry")
        return self._open(row, self._slot(label)), row

    def _open(self, row, slot):
        room, until, cipher = row
        require(type(cipher) is bytes and 16 < len(cipher) <= 18000)
        try:
            s = loads(self._box.decrypt(cipher), 18000, compact=True)
        except (CryptoError, TypeError, ValueError):
            raise Rejected("Cannot open this introduction") from None
        exact(s, "label role offer join host guest approved final")
        require(self._slot(s["label"]) == slot and s["role"] in ("host", "guest"))
        home = address(s["offer"]["p"]["src"])[0]
        _pair_fields(s["offer"], s["join"], home)
        require(room == self._room(s) and until == s["offer"]["p"]["until"])
        require(until - 660 <= clock() < until, "This invitation expired")
        mine = s["offer"] if s["role"] == "host" else s["join"]
        require(mine and mine["p"]["src"] == self._me.address)
        return s

    def pending(self) -> list[PendingIntroduction]:
        """List locally unfinished introductions without a request, code or address."""
        rows = self._sql.execute("""SELECT slot, room, expires, ciphertext FROM meetings
                                 WHERE expires>? ORDER BY expires, slot LIMIT 17""", (clock(),)).fetchall()
        require(len(rows) <= 16)
        result = []
        for slot, *row in rows:
            s = self._open(row, slot)
            if s["final"] is None:
                stage = "check" if s["approved"] else "compare" if s["join"] else "invite"
                result.append(PendingIntroduction(s["label"], s["role"], stage, s["offer"]["p"]["until"]))
        return result

    def _free(self, src):
        require(not self._sql.execute("SELECT 1 FROM contact_entries WHERE peer_id=?",
                                      (self._book._peer(src),)).fetchone(),
                "This key has already been bound. Use its original label and the card workflow")

    def _sign(self, verb, **fields):
        return self._me._sign("meet." + verb, src=self._me.address, id=identifier(), at=clock(), **fields)

    def _start(self, label, offer, join):
        role = "guest" if join else "host"
        s = dict(label=label, role=role, offer=offer, join=join, host=None, guest=None, approved=[], final=None)
        with self._db._write():
            if join:
                self._free(offer["p"]["src"])
            row = self._save(s, None)
        return self._advance(s, row, join or offer)

    def invite(self, label: str) -> Meeting:
        """Publish just this public address for ten minutes at its own pinned home."""
        now = clock()
        q = self._me._sign("meet.offer", src=self._me.address, id=identifier(), at=now, until=now+600)
        return self._start(label, q, None)

    def preview(self, locator: str) -> MeetingPreview:
        """Read the signed invitation without disclosing the guest's Agent address."""
        home, room = _parse(locator)
        require(home != self._me.home, "Choose an identity on the other relay")
        q = dict(p=dict(kind="meet.preview", id=identifier(), at=clock(), room=room))
        state, reply = self._request(home, q, preview=True)
        a = state["offer"]["p"]
        _participants(a["src"], self._me.address)
        self._free(a["src"])
        return MeetingPreview(locator, fingerprint(a["src"]), a["until"], reply)

    def join(self, label: str, preview: MeetingPreview) -> Meeting:
        """Reveal this public address to the inviter. This does not confirm the other Agent."""
        require(isinstance(preview, MeetingPreview))
        home, room = _parse(preview.locator)
        offer = _inspect(preview._reply, home, current=clock(), preview=True)["offer"]
        a = offer["p"]
        require(tag(offer) == room and fingerprint(a["src"]) == preview.inviter_fingerprint and
                preview.expires == a["until"])
        _participants(a["src"], self._me.address)
        return self._start(label, offer, self._sign("join", room=room))

    def _peer(self, s):
        return s["join"] if s["role"] == "host" else s["offer"]

    def _snapshot(self, s):
        role, offer, join = s["role"], s["offer"], s["join"]
        other = "guest" if role == "host" else "host"
        mine, theirs = s[role] is not None, s[other] is not None
        peer = self._peer(s)
        pin = receipt = None
        if s["final"] is not None:
            receipt = verify_meeting(s["final"].encode("ascii"))
            require(receipt.role == role and mine and theirs)
            pin = self._book.get(s["label"])
            require(pin.address == peer["p"]["src"])
        return Meeting(role, _locator(offer), offer["p"]["until"],
                       fingerprint(peer["p"]["src"]) if peer else None,
                       _code(role, tag(offer), join) if join else None, mine, theirs, pin, receipt)

    def _advance(self, s, row, q):
        home = address(s["offer"]["p"]["src"])[0]
        body, record = self._request(home, q)
        with self._db._write():
            require(self._row(s["label"]) == row, "Introduction changed. Resume from this device")
            for name in ("offer", "join", "host", "guest"):
                if s[name] is not None:
                    require(s[name] == body[name], "Earlier signed introduction step changed")
                s[name] = body[name]
            own = s[s["role"]]
            require(own is None or own in s["approved"], "This device did not approve the other address")
            if s["host"] and s["guest"]:
                # An authenticated live reply, two approvals and our prior
                # local decision are all necessary. No import from a file.
                peer = self._peer(s)["p"]
                offer = s["offer"]["p"]
                self._free(peer["src"])
                self._book._pin(s["label"], self._book._label(s["label"]), peer["src"], peer["id"],
                                offer["at"], offer["until"])
                s["final"] = record.decode("ascii")
            self._save(s, row)
            return self._snapshot(s)

    def resume(self, label: str) -> Meeting:
        """Fresh signed view. A completed, saved pin needs no new request."""
        s, row = self._load(label)
        if s["final"] is not None:
            return self._snapshot(s)
        return self._advance(s, row, self._sign("view", room=tag(s["offer"])))

    def confirm(self, label: str, *, expected_peer_code: str | None = None,
                expected_fingerprint: str | None = None) -> Meeting:
        """Confirm once using one independent trust input. Never derive it from the preview."""
        s, row = self._load(label)
        require(s["join"] and s[s["role"]] is None, "Resume to check both parties first")
        require((expected_fingerprint is None) != (expected_peer_code is None),
                "Use one independent verification method")
        room = tag(s["offer"])
        src = self._peer(s)["p"]["src"]
        if expected_peer_code is not None:
            other = "guest" if s["role"] == "host" else "host"
            _matches(expected_peer_code, _code(other, room, s["join"]))
        else:
            _confirmed(expected_fingerprint, fingerprint(src))
        q = self._sign("confirm", room=room, join=tag(s["join"]))
        with self._db._write():
            self._free(src)
            require(not self._book._row(self._book._label(label)), "This label has already been bound")
            # Preserve an earlier local approval across an ambiguous transport failure.
            require(len(s["approved"]) < 4, "Resume to check the pending confirmations")
            s["approved"].append(q)
            row = self._save(s, row)
        return self._advance(s, row, q)

    def cancel(self, label: str) -> None:
        """Invalidate a pending introduction. Existing contacts and grants are separate."""
        s, row = self._load(label)
        require(s["final"] is None, "Already saved. Check grants and use forget instead")
        home = address(s["offer"]["p"]["src"])[0]
        self._request(home, self._sign("cancel", room=tag(s["offer"])))
        with self._db._write():
            require(self._row(label) == row, "The local state changed during cancellation")
            self._sql.execute("DELETE FROM meetings WHERE slot=?", (self._slot(label),))
