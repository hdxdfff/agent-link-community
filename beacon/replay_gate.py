"""Offline test gate. Historical Beacon evidence never enables a live action."""
from contextlib import closing
from hashlib import sha256
from pathlib import Path
import json
import sqlite3
from cryptography.exceptions import InvalidSignature
from verify import verify_receipt


def db(path):
    # Refuse to create a missing journal during recovery. The test must seed it once.
    conn = sqlite3.connect(Path(path).resolve().as_uri()+"?mode=rw", uri=True,
                           timeout=15, isolation_level=None)
    conn.execute("PRAGMA foreign_keys=ON")
    conn.execute("PRAGMA synchronous=FULL")
    return conn


def seed(path, expected_id, marker):
    """Create one pending message before accepting any untrusted input."""
    Path(path).touch(mode=0o600, exist_ok=False)
    with closing(db(path)) as conn:
        conn.executescript("""
            PRAGMA journal_mode=DELETE;
            BEGIN IMMEDIATE;
            CREATE TABLE pending(id TEXT PRIMARY KEY NOT NULL, input_hash TEXT NOT NULL);
            CREATE TABLE accepted(id TEXT PRIMARY KEY NOT NULL, input_hash TEXT NOT NULL,
                                  proof_hash TEXT NOT NULL);
        """)
        conn.execute("INSERT INTO pending VALUES(?,?)", (expected_id, sha256(marker.encode()).hexdigest()))
        conn.commit()


def snapshot(path):
    with closing(db(path)) as conn:
        p, a = conn.execute("SELECT (SELECT count(*) FROM pending),"
                            "(SELECT count(*) FROM accepted)").fetchone()
        if (p, a) not in ((1, 0), (0, 1)) or conn.execute("PRAGMA integrity_check").fetchone() != ("ok",):
            raise ValueError("inconsistent fixture state")
        return {"pending": p, "accepted": a}


def identity(raw, expected_id, marker):
    # Validate before checking for duplicates. Use the semantic receipt, so a
    # whitespace-only re-encoding cannot trick the gate into a new decision.
    value = verify_receipt(raw, expected_id, marker, archive=True)
    message = json.dumps(json.loads(raw), sort_keys=True, separators=(",", ":")).encode()
    return value["digest"], sha256(message).hexdigest()


def accept(path, raw, expected_id, marker, checkpoint=lambda phase: None):
    """One synthetic input. The checkpoint locates the worker's intentional exit."""
    try:
        expected_hash, proof_hash = identity(raw, expected_id, marker)
    except (ValueError, RecursionError, InvalidSignature):
        return "invalid"
    checkpoint("validated")
    with closing(db(path)) as conn:
        try:
            conn.execute("BEGIN IMMEDIATE")
            changed = conn.execute("DELETE FROM pending WHERE id=? AND input_hash=?",
                                   (expected_id, expected_hash)).rowcount
            if changed == 0:
                prior = conn.execute("SELECT input_hash,proof_hash FROM accepted WHERE id=?",
                                     (expected_id,)).fetchone()
                conn.rollback()
                if prior is None:
                    return "not_pending"
                return "already_accepted" if prior == (expected_hash, proof_hash) else "conflict"
            checkpoint("after_claim")
            conn.execute("INSERT INTO accepted VALUES(?,?,?)", (expected_id, expected_hash, proof_hash))
            checkpoint("after_insert")
            conn.commit()
        except BaseException:
            if conn.in_transaction:
                conn.rollback()
            raise
        checkpoint("after_commit")
        return "accepted_now"
