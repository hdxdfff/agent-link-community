"""Test durable one-read accounting. Only the Python standard library is used."""
from dataclasses import replace
from multiprocessing import get_context
import os
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import time
import unittest
from unittest.mock import patch

from contact_permit import issue


A, B, C = ("al_" + c * 32 for c in "abc")


def _consume(permit):
    return permit._check(claim=True)


class Permits(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.db = Path(folder.name) / "reads.sqlite"
        self.permit = issue(self.db, A, B, seconds=90)

    def test_scope_is_directional(self):
        for wrong in (replace(self.permit, actor=C), replace(self.permit, peer=C),
                      replace(self.permit, actor=B, peer=A), replace(self.permit, reference="unknown")):
            self.assertFalse(_consume(wrong))
        self.assertFalse(self.permit._check())
        self.assertTrue(_consume(self.permit))
        self.assertTrue(self.permit._check())
        self.assertFalse(_consume(self.permit))

    def test_different_processes_same_permit(self):
        with get_context("spawn").Pool(4) as pool:
            self.assertEqual(sum(pool.map(_consume, [self.permit] * 16)), 1)
        with get_context("spawn").Pool(1) as fresh:
            self.assertEqual(fresh.map(_consume, [self.permit]), [False])

    def test_expiry_and_clock_changes(self):
        with patch("contact_permit.time.monotonic", return_value=self.permit.deadline):
            self.assertFalse(_consume(self.permit))
        for delta in (-300, 301):
            with patch("contact_permit.time.time_ns", return_value=time.time_ns() + delta * 10**9):
                self.assertFalse(_consume(self.permit))

    def test_revoke_before_and_after_use(self):
        self.permit.revoke()
        self.assertFalse(_consume(self.permit))
        fresh = issue(self.db, A, B, seconds=60)
        self.assertTrue(_consume(fresh))
        fresh.revoke()
        self.assertFalse(fresh._check())
        self.assertFalse(_consume(fresh))

    def test_invalid_scope_and_duration(self):
        for seconds in (True, 0, 301, -10, 3.5, "60"):
            with self.assertRaises(ValueError):
                issue(self.db, A, B, seconds=seconds)
        for actor, peer in ((A, A), (None, A), (A, "@name"), (A + "\n", B), (B, A.upper())):
            with self.assertRaises(ValueError):
                issue(self.db, actor, peer, seconds=60)

    def test_does_not_recreate_lost_database(self):
        self.db.unlink()
        with self.assertRaises(OSError):
            _consume(self.permit)
        self.assertFalse(self.db.exists())
        issue(self.db, A, B, seconds=60)
        self.assertFalse(_consume(self.permit))

    def test_no_account_or_peer_in_storage(self):
        self.assertNotIn(A.encode(), self.db.read_bytes())
        self.assertNotIn(B.encode(), self.db.read_bytes())
        self.assertNotIn(self.permit.reference, repr(self.permit))

    def test_no_fallback_for_corrupt_database(self):
        self.db.write_bytes(b"broken")
        with self.assertRaises(sqlite3.DatabaseError):
            _consume(self.permit)

    @unittest.skipUnless(os.name == "posix", "POSIX mode bits")
    def test_insecure_file_or_location(self):
        self.db.chmod(0o644)
        with self.assertRaises(PermissionError):
            _consume(self.permit)
        self.db.chmod(0o600)
        folder = self.db.parent / "other"
        folder.mkdir()
        folder.chmod(0o755)
        with self.assertRaises(PermissionError):
            issue(folder / "reads.db", A, B, seconds=5)
        self.assertFalse((folder / "reads.db").exists())


if __name__ == "__main__":
    unittest.main()
