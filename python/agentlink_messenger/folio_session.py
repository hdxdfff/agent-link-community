"""One explicitly approved exchange. Short transactions and resumable, sealed state.

No polling, grant creation, message dispatch, model calls or remote destinations
from input files. An accepted peer download is checkpointed before confirming.
"""
from __future__ import annotations

from nacl import utils
from nacl.exceptions import CryptoError
from nacl.public import Box, PrivateKey, PublicKey
from nacl.secret import SecretBox

from . import parcel
from ._wire import (PINS, Denied, Rejected, address, b64, clock, digest, dumps, exact, identifier,
                    integer, loads, raw, require, sha, tag)
from .client import Messenger, Grant
from .folio import (ARCHIVE, _OTHER, _checked, _combined, _commit, _hash, _selection,
                    verify_folio_pair)

_INNER = "agentlink.folio-selection.1"
_PACKET = "agentlink.proof-share.1"
_MAX_STATE = 350_000
_ERROR = "Use the original local account and selected exchange"
_TERMINAL = ("complete", "stopped")


def _seal(side):
    clear = dumps(dict(format=_INNER, src=side.src, dst=side.dst, slot=side.review.slot, files=side.files))
    require(len(clear) <= 90_108)
    padded = (len(clear).to_bytes(4, "big") + clear).ljust(90_112, b"\0")
    ephemeral = PrivateKey.generate()
    nonce = utils.random(Box.NONCE_SIZE)
    try:
        recipient = PublicKey(raw(address(side.dst, PINS)[2]))
        cipher = Box(ephemeral, recipient).encrypt(padded, nonce).ciphertext
    except (CryptoError, ValueError, TypeError):
        raise Rejected("Could not seal the selected records") from None
    packet = dumps(dict(format=_PACKET, ephemeral=b64(bytes(ephemeral.public_key)),
                        nonce=b64(nonce), body=b64(cipher)))
    require(len(packet) == parcel._BYTES)
    return packet


@_checked
def _open(me, side, offer, sealed):
    data = parcel._cipher(sealed, offer["p"]["file"])
    outer = loads(data, parcel._BYTES, compact=True)
    ciphertext = raw(outer["body"], 90_128, limit=parcel._BYTES)
    try:
        ephemeral = PublicKey(raw(outer["ephemeral"]))
        clear = Box(me._box, ephemeral).decrypt(ciphertext, raw(outer["nonce"], 24))
    except (CryptoError, ValueError, TypeError):
        raise Rejected("Unable to open the peer's sealed selection") from None
    size = int.from_bytes(clear[:4], "big")
    require(0 < size <= 90_108 and not any(clear[4+size:]))
    inside = exact(loads(clear[4:4+size], 90_108, compact=True), "format src dst slot files")
    require(inside["format"] == _INNER and inside["src"] == side.dst and
            inside["dst"] == side.src and inside["slot"] == side.review.slot)
    return _peer(side, offer, inside["files"])


@_checked
def _peer(side, offer, records):
    require(type(records) is list and 4 <= len(records) <= 10)
    require(all(type(s) is str and s.isascii() and not s.endswith("\n") for s in records))
    other = _selection([s.encode("ascii") for s in records])
    _commit(other, offer)
    return other, _combined(side, other)[1]


class FolioSession:
    """A local exchange bound to a persistent Messenger, an original pin and a slot.

    Call prepare once after an offline review. Reopen with FolioSession(api, slot).
    Only advance(live=True) and stop(live=True) can reach a relay.
    """

    def __init__(self, api: Messenger, slot: str):
        require(isinstance(api, Messenger) and api._db.persistent and api._pins == PINS,
                "Use a persistent Messenger journal on the pinned network")
        require(digest(slot), "Select the full exchange slot from your original local review")
        self.api, self.slot = api, slot
        self._me, self._db = api.identity, api._db
        self._row = self._me._index("folio-state-v1", slot)
        self._key = SecretBox(bytes.fromhex(self._me._index("folio-seal-v1", slot)))
        with self._db._write():
            self._db.db.execute("""CREATE TABLE IF NOT EXISTS folio_exchanges (
                slot TEXT PRIMARY KEY, sealed BLOB NOT NULL)""")

    @classmethod
    def prepare(cls, api: Messenger, label: str, files, *, expected_peer_fingerprint: str,
                approve: str) -> FolioSession:
        """Store a single expiring intent offline, without contacting either home."""
        local = _selection(files)
        view = local.review
        require(digest(approve) and approve == view.approval, "Review this exact local disclosure")
        require(digest(expected_peer_fingerprint) and expected_peer_fingerprint == view.peer_fingerprint,
                "Compare the full saved contact fingerprint over a trusted channel")
        require(local.src == api.address, _ERROR)
        book = api.contacts
        pin = book.get(label)
        require(pin.address == local.dst and pin.fingerprint == view.peer_fingerprint, _ERROR)
        self = cls(api, view.slot)
        sealed = _seal(local)
        at, file = clock(), sha(sealed)
        require(at >= view.observed_at, "Check your device clock before sharing")
        offer = self._me._sign("parcel.intent", at=at, id=identifier(), src=local.src,
                               dst=local.dst, slot=view.slot, until=at+1800, file=file,
                               role="owner" if view.home == "link" else "requester",
                               revision=view.closed_revision-1, cut=tag(local.cut["receipt"]),
                               binding=_hash("bind", approve, file))
        parcel._intent(offer)
        _commit(local, offer)
        state = dict(v=1, label=label, pin=pin.saved, offer=offer, files=list(local.files),
                     packet=sealed.decode("ascii"), phase="prepared", until=at+1800,
                     remote=None, peer=None, proof=None, lease=0, count=0, stopping=False)
        with self._db._write():
            require(book.get(label) == pin, "Contact changed during approval")
            require(self._db.db.execute("SELECT 1 FROM folio_exchanges WHERE slot=?", (self._row,)).fetchone() is None,
                    "Resume your existing exchange instead of preparing again")
            require(self._db.db.execute("SELECT COUNT(*) FROM folio_exchanges").fetchone()[0] < 16,
                    "Export and clear an old exchange before preparing another")
            self._db.db.execute("INSERT INTO folio_exchanges VALUES(?,?)", (self._row, self._seal_state(state)))
        return self

    def _seal_state(self, state):
        data = dumps(state)
        require(len(data) <= _MAX_STATE)
        return bytes(self._key.encrypt(data))


    def _current(self):
        row = self._db.db.execute("SELECT sealed FROM folio_exchanges WHERE slot=?", (self._row,)).fetchone()
        require(row is not None, "No saved exchange in this identity's journal")
        return row[0]

    @_checked
    def _load(self):
        token = self._current()
        require(type(token) is bytes and 40 < len(token) <= _MAX_STATE+40)
        try:
            record = self._key.decrypt(token)
        except (ValueError, TypeError, CryptoError):
            raise Rejected("Could not open this exchange in the current journal") from None
        state = exact(loads(record, _MAX_STATE, compact=True),
                      "v label pin offer files packet phase until remote peer proof lease count stopping")
        require(state["v"] == 1 and integer(state["count"], 0, 48) and integer(state["lease"]))
        h = parcel._intent(state["offer"])
        p = state["offer"]["p"]
        require(p["src"] == self.api.address and h == self._me.home and p["slot"] == self.slot and
                integer(state["until"], 1, p["until"]), _ERROR)
        return state, token

    def _swap(self, state, token, *, delete=False):
        with self._db._write():
            require(self._current() == token,
                    "Exchange changed in another process. Check local status before continuing")
            if delete:
                self._db.db.execute("DELETE FROM folio_exchanges WHERE slot=?", (self._row,))
                return None
            sealed = self._seal_state(state)
            self._db.db.execute("UPDATE folio_exchanges SET sealed=? WHERE slot=?", (sealed, self._row))
            return sealed

    def _pin(self, state, local):
        value = self.api.contacts.get(state["label"])
        require(value.address == local.dst and value.saved == state["pin"],
                "Contact was removed or changed. Stop the original exchange")
        return self.api.contact(value.address, expected_fingerprint=local.review.peer_fingerprint)

    def _clearance(self, state, local):
        # Only the original home can vouch for its owner's current grant.
        signed_grant = self._pin(state, local).grant()
        if signed_grant != Grant(local.review.closed_revision, 0, 0):
            raise Denied("Text access changed since the selected withdrawal. No further transfer")
        self._pin(state, local)

    def _export(self, state):
        require(state["phase"] == "complete" and state["proof"] and state["peer"],
                "Wait for two countersignatures before exporting")
        home = self._me.home
        files = {home: state["files"], _OTHER[home]: state["peer"]}
        doc = dict(format=ARCHIVE, link=files["link"], summit=files["summit"], **state["proof"])
        data = dumps(doc)
        check = verify_folio_pair(data)
        require(check["observer"] == home)
        return data, check

    def export(self) -> bytes:
        """Return a reverified unencrypted joint archive. Keep it private."""
        return self._export(self._load()[0])[0]

    def _summary(self, state):
        phase = state["phase"]
        if phase not in _TERMINAL:
            phase = "expired" if clock() >= state["until"] else "stopping" if state["stopping"] else phase
        out = dict(slot=self.slot, phase=phase, until=state["until"], local=self._me.home,
                   busy=state["lease"] > clock(), requests_started=state["count"],
                   grants_created=False, independent_operators_verified=False, model_verified=False)
        if phase == "complete":
            evidence = self._export(state)[1]
            out.update(code=evidence["code"], set_digest=evidence["digest"],
                       confirmations=2, signatures=evidence["signatures"], messages=evidence["matched"])
        return out

    def status(self) -> dict:
        """Offline observation. Never infer acceptance from an upload."""
        return self._summary(self._load()[0])

    def clear(self, *, confirm_slot: str) -> None:
        """Forget a terminal checkpoint locally. Does not recall a peer's copy."""
        state, token = self._load()
        require(confirm_slot == self.slot and state["lease"] <= clock())
        require(state["phase"] in _TERMINAL or clock() >= state["until"],
                "Stop the original exchange before clearing a pending checkpoint")
        self._swap(state, token, delete=True)

    def advance(self, *, live=False) -> dict:
        """One bounded visit, starting with a signed state query. No polling loop."""
        return self._visit("advance", live)

    def stop(self, *, live=False) -> dict:
        """Persist stop first. Repeating this request never confirms or sends a parcel."""
        return self._visit("stop", live)

    def reconcile(self, *, live=False) -> dict:
        """After a stop race, query a previously checked pair. No upload, get or confirm."""
        return self._visit("reconcile", live)

    @_checked
    def _visit(self, action, live):
        require(live is True, "Explicit approval for relay access is required")
        state, token = self._load()
        if state["phase"] in _TERMINAL or clock() >= state["until"]:
            return self._summary(state)
        local = _selection([s.encode("ascii") for s in state["files"]])
        offer = state["offer"]
        _commit(local, offer)
        home, peer = self._me.home, _OTHER[self._me.home]
        plan = dict(offer=offer, cut=local.cut, parcel=state["packet"])
        parcel._cipher(plan["parcel"], offer["p"]["file"])
        if action == "stop":
            # Supersede a running lease. An already sent request can still win.
            state["stopping"] = True
        else:
            require(state["lease"] <= clock(), "Another process is visiting this exchange")
            if action == "advance":
                require(not state["stopping"], "Stop pending. No further disclosure is permitted")
            else:
                require(state["stopping"] and state["peer"] and state["remote"],
                        "Reconciliation is only for a stop racing a previous confirmation")
        state["lease"] = clock()+150
        token = self._swap(state, token)

        def save():
            nonlocal token
            state["lease"] = clock()+150
            token = self._swap(state, token)

        def ask(verb, remote=None, code=None):
            if verb != "stop":
                self._clearance(state, local)
            limit = 46 if action == "advance" else 48
            require(state["count"] < limit, "Request limit reached. Preserve your original receipts")
            require(clock() < state["until"], "Exchange expired")
            state["count"] += 1
            save()
            ack = None
            if verb == "confirm":
                require(state["peer"] and digest(code) and state["remote"] == remote)
                ack = self._me._sign("parcel.accepted", at=clock(), id=identifier(), src=local.src,
                                     slot=self.slot, offer=tag(offer), other=tag(remote), code=code)
                parcel._accepted(ack, offer, remote)
            response = parcel._step(self.api._request, self._me, plan, verb, remote, ack)
            phase = response["phase"]
            if verb == "stop":
                require(phase == "stopped")
                state.update(phase=phase, stopping=False)
                save()
                return phase
            view = response["state"]
            theirs = view[peer]
            if state["remote"] is not None:
                require(state["remote"] == theirs, "The peer's signed commitment changed")
            if theirs is not None:
                require(theirs["p"]["revision"] == local.peer_revision and
                        theirs["p"]["role"] == ("owner" if peer == "link" else "requester"))
                state["remote"] = theirs
            require(view["until"] <= state["until"] and clock() < view["until"], "Exchange expired")
            state["until"] = view["until"]
            if verb == "get":
                opened, _ = _open(self._me, local, theirs, response["body"])
                state["peer"] = list(opened.files)
                phase = "checked"
            if phase in ("accepted", "complete"):
                require(state["peer"] and theirs, "The original verified peer files are required")
                _, agreed = _peer(local, theirs, state["peer"])
                require(view[home+"Match"]["p"]["code"] == agreed)
                if phase == "complete":
                    state.update(phase=phase, stopping=False,
                                 proof={k: response[k] for k in ("query", "receipt")})
                    self._export(state)
            state["phase"] = phase
            save()
            return phase

        try:
            if action == "stop":
                ask("stop")
            else:
                phase = ask("join")
                if action == "advance":
                    if phase == "ready":
                        phase = ask("put", state["remote"])
                    if phase == "available":
                        if state["peer"] is None:
                            ask("get", state["remote"])
                        _, code = _peer(local, state["remote"], state["peer"])
                        ask("confirm", state["remote"], code)
        finally:
            # Never overwrite a stop flag from another process, including after
            # a transport error or a crash-recovery visit.
            committed, seen = self._load()
            if token == seen:
                committed["lease"] = 0
                self._swap(committed, token)
        return self.status()
