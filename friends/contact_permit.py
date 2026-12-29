"""Local owner-only, single-attempt Connect read receipts. No MCP entrypoints."""
from __future__ import annotations

from contextlib import closing, contextmanager
from dataclasses import dataclass
import hashlib
import os
from pathlib import Path
import re
import secrets
import sqlite3
import stat
import time


def _address(value):
    return type(value) is str and bool(re.fullmatch(r"al_[0-9a-f]{32}", value))


def _storage(path, *, create=False):
    # The host supplies an existing protected directory, never a tool argument.
    path = Path(path).absolute()
    if os.name == "posix":
        parent = path.parent.stat()
        if parent.st_uid != os.geteuid() or parent.st_mode & 0o077:
            raise PermissionError("Use a private owner directory")
    if create:
        try:
            os.close(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600))
        except FileExistsError:
            pass
    info = path.lstat()
    if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or
            (os.name == "posix" and (info.st_uid != os.geteuid() or info.st_mode & 0o077))):
        raise PermissionError("Use a private regular database file")
    return path


@contextmanager
def _transaction(path):
    with closing(sqlite3.connect(_storage(path).as_uri() + "?mode=rw", uri=True, timeout=1)) as db:
        db.execute("PRAGMA trusted_schema = OFF")
        db.execute("PRAGMA synchronous = FULL")
        with db:
            db.execute("BEGIN IMMEDIATE")
            yield db


@dataclass(frozen=True, repr=False)
class ReadPermit:
    database: Path
    reference: str
    actor: str
    peer: str
    deadline: float

    def _key(self):
        if not _address(self.actor) or not _address(self.peer) or self.actor == self.peer:
            raise ValueError("Two different Connect IDs required")
        pair = f"contact-read-v1/{self.reference}/{self.actor}/{self.peer}"
        return self.reference, hashlib.sha256(pair.encode("ascii")).digest()

    def _check(self, *, claim=False):
        if not time.monotonic() < self.deadline:
            return False
        with _transaction(self.database) as db:
            now = time.time_ns()
            query = "UPDATE contact_reads SET used=1" if claim else "SELECT 1 FROM contact_reads"
            result = db.execute(query + """
                WHERE reference=? AND pair_hash=? AND used=? AND revoked=0
                AND issued<=? AND ?<expires AND expires-issued BETWEEN 1 AND 300000000000
                """, (*self._key(), 0 if claim else 1, now, now))
            ok = result.rowcount == 1 if claim else result.fetchone() == (1,)
        return ok and time.monotonic() < self.deadline

    def revoke(self):
        """Owner-side withdrawal. This cannot reset or extend a permit."""
        with _transaction(self.database) as db:
            db.execute("UPDATE contact_reads SET revoked=1 WHERE reference=? AND pair_hash=?", self._key())


def issue(database: Path, actor: str, peer: str, *, seconds: int) -> ReadPermit:
    """Call ONCE after owner approval, outside the assistant and server startup.

    Keep the returned object only in the trusted host. A restart must never
    mint replacement approval. Do not restore permits from file backups.
    """
    if type(seconds) is not int or not 1 <= seconds <= 300:
        raise ValueError("Choose a lifetime of 1 to 300 seconds")
    permit = ReadPermit(Path(database).absolute(), secrets.token_hex(24), actor, peer,
                        time.monotonic() + seconds)
    identity = permit._key()
    _storage(permit.database, create=True)
    with _transaction(permit.database) as db:
        now = time.time_ns()
        db.execute("""CREATE TABLE IF NOT EXISTS contact_reads (
                reference TEXT PRIMARY KEY, pair_hash BLOB NOT NULL,
                issued INTEGER NOT NULL, expires INTEGER NOT NULL,
                used INTEGER NOT NULL DEFAULT 0, revoked INTEGER NOT NULL DEFAULT 0
            )""")
        db.execute("DELETE FROM contact_reads WHERE expires <= ?", (now,))
        db.execute("""INSERT INTO contact_reads(reference,pair_hash,issued,expires)
                      VALUES(?,?,?,?)""", (*identity, now, now + seconds * 1_000_000_000))
    return permit
