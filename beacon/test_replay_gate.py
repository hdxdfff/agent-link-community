"""Only local synthetic input. No remote service or ledger."""
from base64 import urlsafe_b64encode
from contextlib import closing
from hashlib import sha256
import json
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
import verify
from replay_gate import accept, db, seed, snapshot
from replay_race import ACCEPTED, EXPECTED, MARKER, PENDING, inputs, run


class Receiver(unittest.TestCase):
    def setUp(self):
        d = TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.path = Path(d.name)/"local.db"
        seed(self.path, EXPECTED, MARKER)

    def test_state_is_preexisting_never_setup_from_an_incoming_receipt(self):
        with self.assertRaises(FileExistsError):
            seed(self.path, EXPECTED, MARKER)
        missing = self.path.with_name("absent.db")
        with self.assertRaises(sqlite3.OperationalError):
            accept(missing, *inputs("original"))
        self.assertFalse(missing.exists())

    def test_invalid_content_rejected_even_while_writer_holds_lock(self):
        with closing(db(self.path)) as other:
            other.execute("BEGIN IMMEDIATE")
            with patch("replay_gate.db", side_effect=AssertionError("invalid proof reached DB")):
                for kind in ("substituted", "wrong_text"):
                    self.assertEqual(accept(self.path, *inputs(kind)), "invalid")
                self.assertEqual(accept(self.path,b"{}",EXPECTED,MARKER), "invalid")
            other.rollback()
        self.assertEqual(snapshot(self.path), PENDING)

    def test_signed_unrelated_id_and_semantic_duplicate(self):
        self.assertEqual(accept(self.path,*inputs("different")), "not_pending")
        self.assertEqual(snapshot(self.path), PENDING)
        self.assertEqual(accept(self.path,*inputs("original")), "accepted_now")
        self.assertEqual(accept(self.path,*inputs("reencoded")), "already_accepted")
        self.assertEqual(accept(self.path,*inputs("substituted")), "invalid")
        self.assertEqual(snapshot(self.path), ACCEPTED)

    def test_separately_signed_alternate_result_for_same_id(self):
        # This synthetic unit test uses its own temporary key, never Beacon's.
        sk=Ed25519PrivateKey.generate()
        enc=lambda raw: urlsafe_b64encode(raw).rstrip(b"=").decode()
        pub=enc(sk.public_key().public_bytes_raw())
        def local(marker, second):
            obj={"op":"checksum","id":EXPECTED,"digest":sha256(marker.encode()).hexdigest(),"time":second}
            payload=json.dumps(obj,sort_keys=True,separators=(",",":")).encode()
            body=json.dumps(dict(p=obj,key=pub,signature=enc(sk.sign(verify.PREFIX+payload)))).encode()
            return body,EXPECTED,marker
        with patch.object(verify, "PIN", pub):
            self.assertEqual(accept(self.path,*local("other",100)), "not_pending")
            self.assertEqual(snapshot(self.path), PENDING)
            self.assertEqual(accept(self.path,*local(MARKER,100)), "accepted_now")
            self.assertEqual(accept(self.path,*local(MARKER,100)), "already_accepted")
            self.assertEqual(accept(self.path,*local(MARKER,101)), "conflict")
            self.assertEqual(accept(self.path,*local("other",100)), "conflict")
            self.assertEqual(snapshot(self.path), ACCEPTED)

    def test_transaction_errors_rollback(self):
        for stage in ("after_claim","after_insert"):
            def fail(at):
                if stage==at:
                    raise RuntimeError("local simulated failure")
            with self.assertRaises(RuntimeError):
                accept(self.path,*inputs("original"),checkpoint=fail)
            self.assertEqual(snapshot(self.path), PENDING)

    def test_commit_without_return_value_is_durable(self):
        def fail(at):
            if at=="after_commit":
                raise RuntimeError("feedback interrupted")
        with self.assertRaises(RuntimeError):
            accept(self.path,*inputs("original"),checkpoint=fail)
        self.assertEqual(snapshot(self.path), ACCEPTED)
        self.assertEqual(accept(self.path,*inputs("original")), "already_accepted")

    def test_no_unbounded_process_grid(self):
        for pair in ((0,1),(17,1),(8,0),(2,21),(True,2),(4,True)):
            with self.assertRaises(RuntimeError):
                run(*pair)

    def test_incomplete_state_is_not_success(self):
        with closing(db(self.path)) as conn:
            conn.execute("DELETE FROM pending")
        with self.assertRaises(ValueError):
            snapshot(self.path)


if __name__ == "__main__":
    unittest.main()
