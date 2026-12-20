"""Optional local counting of completed operator trials. No receipts, identities or secrets stored."""
from __future__ import annotations

from contextlib import closing
from dataclasses import dataclass
import os
from pathlib import Path
import sqlite3
import stat
import tempfile
import time

from ._wire import Rejected, require
from .operator_trial import OperatorReceipt, verify_operator_receipt, verify_operator_records


@dataclass(frozen=True)
class OperatorEntry:
    receipt: OperatorReceipt
    first_seen: int
    new: bool

    @property
    def counted(self) -> bool:
        """One distinct non-example trial. This never establishes independent custody."""
        return self.new and not self.receipt.published_sample


_APP = 0x414C4F31  # ALO1
_SCHEMA = ("CREATE TABLE completed (code TEXT PRIMARY KEY, summary TEXT NOT NULL UNIQUE, "
           "first_seen INTEGER NOT NULL) WITHOUT ROWID")


def _record(path: Path, receipt: OperatorReceipt) -> OperatorEntry:
    # Call only after a full signature check, including the separately known code.
    # Use an explicitly chosen private local path, never a path from either record.
    path = Path(path).absolute()
    require(path.name and not path.is_symlink())
    if not path.exists():
        # Publish only an initialized, closed database. Two first writers
        # can race without either replacing the other's file or an empty file.
        with tempfile.TemporaryDirectory(dir=path.parent, prefix=".al-count-") as tmp:
            pending = Path(tmp) / "ledger"
            pending.touch(mode=0o600, exist_ok=False)
            with closing(sqlite3.connect(pending)) as db:
                db.execute(_SCHEMA)
                db.execute(f"PRAGMA application_id={_APP}")
                db.execute("PRAGMA user_version=1")
                db.commit()
            try:
                os.link(pending, path)
                pending.unlink()
            except FileExistsError:
                pass
    info = path.lstat()
    # Another first writer may be between link() and unlink(). Bound the wait,
    # then reject permanent extra names or an identity change.
    if info.st_nlink == 2 and stat.S_ISREG(info.st_mode):
        for _ in range(5):
            time.sleep(0.01)
            new = path.lstat()
            require(os.path.samestat(info, new))
            info = new
            if info.st_nlink != 2:
                break
    require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1)
    if os.name == "posix":
        require(info.st_uid == os.getuid() and not info.st_mode & 0o077,
                "Use a private trial ledger owned by the current user")
    with closing(sqlite3.connect(path.as_uri() + "?mode=rw", uri=True, timeout=5,
                                 isolation_level=None)) as db:
        db.execute("PRAGMA trusted_schema=OFF")
        db.execute("PRAGMA temp_store=MEMORY")
        db.execute("BEGIN IMMEDIATE")
        # Reject other applications' databases and unexpected SQL objects.
        app = db.execute("PRAGMA application_id").fetchone()[0]
        version = db.execute("PRAGMA user_version").fetchone()[0]
        schemas = db.execute("SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL LIMIT 2").fetchall()
        require((app, version, schemas) == (_APP, 1, [("table", "completed", _SCHEMA)]),
                "Use a dedicated Agent Link operator ledger")
        row = db.execute("SELECT summary,first_seen FROM completed WHERE code=?", (receipt.code,)).fetchone()
        if row is None:
            at = int(time.time())
            try:
                db.execute("INSERT INTO completed VALUES(?,?,?)", (receipt.code, receipt.summary, at))
            except sqlite3.IntegrityError:
                raise Rejected("Conflicting exchange summary") from None
        else:
            require(row[0] == receipt.summary and type(row[1]) is int and row[1] > 0,
                    "This agreement already has a different recorded outcome")
            at = row[1]
        db.execute("COMMIT")
    return OperatorEntry(receipt, at, row is None)


def record_operator_trial(path: Path, first: bytes, second: bytes | None = None, *,
                          expected_code: str) -> OperatorEntry:
    """Verify, then index an agreement once. Published examples never increase counted."""
    if second is None:
        result = verify_operator_receipt(first, expected_code=expected_code)
    else:
        result = verify_operator_records(first, second, expected_code=expected_code)
    return _record(path, result)
