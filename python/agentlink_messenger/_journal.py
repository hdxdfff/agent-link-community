"""Encrypted operation metadata. Optional device ciphertext is stored separately."""
from __future__ import annotations

import contextlib
import os
from pathlib import Path
import sqlite3

from nacl.exceptions import CryptoError
from nacl.secret import SecretBox

from ._wire import (TYPE, Denied, Pending, Rejected, clock, digest, dumps, exact, hex_id, integer,
                    loads, require, sha, stamp_time)
from .receipt import TERMINAL


class Journal:
    """Short transactions only. Never hold a write lock during transport."""

    def __init__(self, identity, path):
        self.identity = identity
        self.key = SecretBox(bytes.fromhex(identity._index("journal-encryption")))
        self.owner = identity._index("owner", identity.address)
        self.persistent = path is not None
        if path is None:
            path = ":memory:"
        else:
            path = Path(path).expanduser().absolute()
            path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            require(not path.is_symlink(), "Refusing linked journal")
            try:
                os.close(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600))
            except FileExistsError:
                pass
            require(path.is_file(), "Expected a regular journal file")
            if os.name == "posix":
                stat = path.stat()
                require(stat.st_uid == os.getuid() and stat.st_mode & 0o077 == 0,
                        "Use a journal owned by this user with mode 0600")
        self.db = sqlite3.connect(path, isolation_level=None, timeout=4)
        try:
            self.db.execute("PRAGMA trusted_schema=OFF")
            self.db.execute("PRAGMA synchronous=FULL")
            with self._write():
                self.db.execute("CREATE TABLE IF NOT EXISTS owner (id INTEGER PRIMARY KEY CHECK(id=1), tag TEXT)")
                self.db.execute("INSERT OR IGNORE INTO owner VALUES(1,?)", (self.owner,))
                require(self.db.execute("SELECT tag FROM owner WHERE id=1").fetchone() == (self.owner,),
                        "This journal belongs to a different identity")
                self.db.execute("""CREATE TABLE IF NOT EXISTS operations (
                    slot TEXT PRIMARY KEY, scope TEXT NOT NULL, msg TEXT NOT NULL UNIQUE, record BLOB NOT NULL)""")
                self.db.execute("CREATE INDEX IF NOT EXISTS by_scope ON operations(scope)")
                # At most one active service per encrypted owner journal. Multiple NULLs
                # denote completed or stopped runs. The slot is a keyed local name.
                self.db.execute("""CREATE TABLE IF NOT EXISTS owner_runs (
                    slot TEXT PRIMARY KEY, scope TEXT NOT NULL, active INTEGER UNIQUE
                    CHECK(active IS NULL OR active=1), record BLOB NOT NULL)""")
                self.db.execute("""CREATE TABLE IF NOT EXISTS request_runs (
                    slot TEXT PRIMARY KEY, scope TEXT NOT NULL, record BLOB NOT NULL)""")
                self.db.execute("""CREATE INDEX IF NOT EXISTS request_scope ON request_runs(scope)""")
                # Only the latest, encrypted one-shot approval per contact.
                self.db.execute("""CREATE TABLE IF NOT EXISTS checksum_runs (
                    scope TEXT PRIMARY KEY, record BLOB NOT NULL)""")
                self.db.execute("""CREATE TABLE IF NOT EXISTS device_mail (
                    slot TEXT PRIMARY KEY, envelope BLOB NOT NULL)""")
        except BaseException:
            self.db.close()
            raise

    @contextlib.contextmanager
    def _write(self):
        self.db.execute("BEGIN IMMEDIATE")
        try:
            yield
            self.db.execute("COMMIT")
        except BaseException:
            if self.db.in_transaction:
                self.db.execute("ROLLBACK")
            raise

    def close(self):
        self.db.close()

    def scope(self, peer):
        return self.identity._index("scope", self.identity.address, peer)

    def _decode(self, row):
        require(row is not None, "No local record for this operation")
        slot, scope, key, data = row
        try:
            require(type(data) is bytes and len(data) <= 2048)
            r = loads(self.key.decrypt(data), 2048)
        except (ValueError, CryptoError, TypeError):
            raise Rejected("Damaged local journal") from None
        require(type(r) is dict and r.get("owner") == self.owner and r.get("slot") == slot)
        require(r.get("scope") == scope and hex_id(r.get("id")) and digest(r.get("tag")))
        require(self.identity._index("msg", r["id"]) == key)
        return r

    def checksum_record(self, scope, data):
        require(digest(scope))
        try:
            require(type(data) is bytes and len(data) <= 1024)
            r = exact(loads(self.key.decrypt(data), 1024),
                      "format owner scope role rev until nonce incoming")
        except (ValueError, CryptoError, TypeError):
            raise Rejected("Damaged local exchange") from None
        require(r["format"] == "checksum.1" and r["owner"] == self.owner
                and r["scope"] == scope and r["role"] in ("request", "result")
                and integer(r["rev"], 1) and stamp_time(r["until"])
                and (hex_id(r["nonce"]) if r["role"] == "request" else r["nonce"] == "")
                and (r["incoming"] == "" or hex_id(r["incoming"])))
        return r

    def _by_slot(self, slot):
        row = self.db.execute("SELECT * FROM operations WHERE slot=?", (slot,)).fetchone()
        return None if row is None else self._decode(row)

    def row(self, peer, mid, direction):
        require(hex_id(mid))
        r = self._decode(self.db.execute("SELECT * FROM operations WHERE msg=?",
                                        (self.identity._index("msg", mid),)).fetchone())
        require(r["scope"] == self.scope(peer) and r["dir"] == direction and r["id"] == mid,
                "Wrong contact or message direction")
        return r

    def _rows(self, peer):
        return (self._decode(row) for row in self.db.execute(
            "SELECT * FROM operations WHERE scope=?", (self.scope(peer),)))

    def _store(self, row, *, new=False):
        cipher = bytes(self.key.encrypt(dumps(row)))
        require(len(cipher) <= 2048)
        if new:
            require(self.db.execute("SELECT count(*) FROM operations").fetchone()[0] < 8192,
                    "Journal is full. Review and prune old records first")
            self.db.execute("INSERT INTO operations VALUES(?,?,?,?)",
                            (row["slot"], row["scope"], self.identity._index("msg", row["id"]), cipher))
        else:
            self.db.execute("UPDATE operations SET record=? WHERE slot=?", (cipher, row["slot"]))

    def _base(self, peer, slot, mid, tag, kind, grant, direction, at):
        return dict(owner=self.owner, scope=self.scope(peer), slot=slot, dir=direction,
                    id=mid, tag=tag, kind=kind, rev=grant.rev, until=grant.until, at=at)

    @staticmethod
    def require_grant(row, grant):
        grant.require(TYPE[row["kind"]] if row["kind"] == "text" else TYPE["request"] | TYPE["result"])
        if (row["rev"], row["until"]) != (grant.rev, grant.until):
            raise Denied("The contact grant changed. Do not resend")

    def _slot(self, peer, key):
        require(type(key) is str and 1 <= len(key) <= 160 and key.strip(),
                "Use a nonempty, stable operation key")
        return self.identity._index("out", self.scope(peer), key)

    def find(self, peer, key):
        entry = self._by_slot(self._slot(peer, key))
        if entry is not None:
            require(entry["dir"] == "out" and entry["scope"] == self.scope(peer))
        return entry

    def pending(self, peer, mask):
        return [r["id"] for r in self._rows(peer) if r["dir"] == "out"
                and r["waiting"] and TYPE[r["kind"]] & mask]

    def retire(self, peer, mid):
        with self._write():
            r = self.row(peer, mid, "out")
            require(r["waiting"], "Not awaiting confirmation")
            r.update(waiting=False, retired=True)
            self._store(r)

    def reserve(self, peer, key, grant, data, tag, fingerprint, expected, *, talk=None, guard=None):
        with self._write():
            grant.require(grant.mask)
            if guard is not None:
                guard()
            slot = self._slot(peer, key)
            saved = self._by_slot(slot)
            if saved is not None:
                self.require_grant(saved, grant)
                require(saved.get('talk') == talk and saved["input"] == fingerprint, "Operation key has different content")
                return False, saved
            for r in self._rows(peer):
                if r["dir"] == "out" and r["rev"] == grant.rev and r["waiting"]:
                    raise Pending(r["id"])
            r = self._base(peer, slot, data["id"], tag, data["type"], grant, "out", data["at"])
            r.update(input=fingerprint, expected=expected, state="pending", waiting=True,
                     cancellation=False, checked=0, attempts=0, expires=None, code=None)
            if data["type"] == "result":
                r["parent"] = data["parent"]
            if talk is not None:
                r["talk"] = talk
            self._store(r, new=True)
            return True, r

    def record_refusal(self, peer, refusal, packet):
        with self._write():
            row = self.row(peer, refusal.id, "out")
            require(row["tag"] == refusal.tag and row["state"] == "pending" and row["waiting"])
            row.update(waiting=False, state="refused", refusal=packet, checked=refusal.refused_at)
            self._store(row)

    def mark_cancel(self, peer, grant, mid):
        with self._write():
            r = self.row(peer, mid, "out")
            self.require_grant(r, grant)
            if r["cancellation"] or r["waiting"]:
                raise Pending(mid)
            require(r["state"] in ("queued", "delivered"), "Already stopped")
            r.update(waiting=True, cancellation=True)
            self._store(r)

    def commit(self, peer, grant, status):
        with self._write():
            r = self.row(peer, status.id, "out")
            self.require_grant(r, grant)
            require(r["tag"] == status.tag and r["checked"] <= status.checked_at)
            require(r["attempts"] <= status.attempts and r["expires"] in (None, status.expires))
            require(r["state"] != "delivered" or status.state != "queued")
            if r["state"] in TERMINAL:
                require(r["state"] == status.state and r["code"] == status.code)
            # Keep signed transport times through subsequent reads and restarts.
            # A later status query cannot move the original delivery forward.
            if r["kind"] == "text":
                for field in ("delivered_at", "read_at"):
                    value = getattr(status, field, None)
                    if value is not None:
                        require(stamp_time(value))
                        r.setdefault(field, value)
            r.update(state=status.state, checked=status.checked_at, code=status.code,
                     attempts=status.attempts, expires=status.expires, waiting=False)
            self._store(r)

    def claim(self, peer, grant, batch, recover, *, guard=None, stage=None):
        answer = []
        with self._write():
            grant.require(grant.mask)
            for m, tag in batch:
                if not (TYPE[m.kind] & grant.mask) or m.at <= clock() - 86400:
                    raise Denied("Expired message or incompatible scope")
                slot = self.identity._index("in", self.scope(peer), m.id)
                r = self._by_slot(slot)
                if r is not None:
                    self.require_grant(r, grant)
                    require(r["id"] == m.id and r["tag"] == tag and r["dir"] == "in")
                    if stage is not None and not r.get("device"):
                        raise Denied("Already claimed outside the device inbox. Resolve that claim first")
                    if recover and not r["read"] and not r.get("device"):
                        answer.append(m)
                    continue
                if m.kind == "result":
                    req = self.row(peer, m.parent, "out")
                    self.require_grant(req, grant)
                    require(req["kind"] == "request" and m.value["digest"] == req["expected"])
                r = self._base(peer, slot, m.id, tag, m.kind, grant, "in", m.at)
                r.update(read=False, expected=None if m.kind != "request" else
                         _response(m.value["nonce"]))
                if m.kind == "result":
                    r["parent"] = m.parent
                if m.kind == "text":
                    r["text_binding"] = self.identity._index("received", m.id, m.value)
                if stage is not None:
                    stage(r)
                self._store(r, new=True)
                answer.append(m)
            grant.require(grant.mask)
            if guard is not None:
                guard()
        return answer

    def record_answer(self, peer, mid, rid, grant):
        with self._write():
            row = self.row(peer, mid, "out")
            self.require_grant(row, grant)
            self.require_grant(self.row(peer, rid, "in"), grant)
            require(row.get("talk") and row.get("matched", rid) == rid)
            if row["talk"]["until"] <= clock():
                raise Denied("The reply window ended")
            row["matched"] = rid
            self._store(row)

    def mark_read(self, peer, mid, grant):
        with self._write():
            r = self.row(peer, mid, "in")
            self.require_grant(r, grant)
            r["read"] = True
            self._store(r)

    def prune(self, now):
        """Delete only records beyond the documented 30-day deduplication period."""
        require(stamp_time(now))
        with self._write():
            old = [r["slot"] for r in map(self._decode, self.db.execute("SELECT * FROM operations"))
                   if r["at"] < now - 30 * 86400]
            self.db.executemany("DELETE FROM device_mail WHERE slot=?", [(key,) for key in old])
            self.db.executemany("DELETE FROM operations WHERE slot=?", [(key,) for key in old])
            done = []
            for slot, data in self.db.execute("SELECT slot,record FROM owner_runs WHERE active IS NULL"):
                try:
                    r = loads(self.key.decrypt(data), 96000)
                except (ValueError, CryptoError, TypeError):
                    raise Rejected("Invalid service journal") from None
                require(r.get("owner") == self.owner and r.get("slot") == slot and r.get("end"))
                end = r["end"]["p"]["at"]
                require(stamp_time(end))
                if end < now - 30 * 86400:
                    done.append((slot,))
            self.db.executemany("DELETE FROM owner_runs WHERE slot=? AND active IS NULL", done)
            expired = []
            for slot, data in self.db.execute("SELECT slot,record FROM request_runs"):
                try:
                    require(digest(slot) and type(data) is bytes and len(data) <= 64040)
                    box = SecretBox(bytes.fromhex(self.identity._index("request-data/v1", slot)))
                    r = loads(box.decrypt(data), 64000)
                    plan = r["plan"]
                    require(plan["src"] == self.identity.address and stamp_time(plan["until"])
                            and slot == self.identity._index("request/v1", plan["dst"], plan["session"])
                            and r["code"] == self.identity._index("request-plan/v1", slot, plan))
                except (ValueError, KeyError, CryptoError, TypeError):
                    raise Rejected("Invalid request journal") from None
                if plan["until"] < now - 30 * 86400:
                    expired.append((slot,))
            self.db.executemany("DELETE FROM request_runs WHERE slot=?", expired)
            inactive = []
            for scope, data in self.db.execute("SELECT scope,record FROM checksum_runs"):
                if self.checksum_record(scope, data)["until"] < now - 30 * 86400:
                    inactive.append((scope,))
            self.db.executemany("DELETE FROM checksum_runs WHERE scope=?", inactive)
        return len(old) + len(done) + len(expired) + len(inactive)


def _response(nonce):
    return sha(nonce.encode("ascii"))
