"""MARC return window tests. All I/O is in temporary files or over loopback."""
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from io import BytesIO
from tempfile import TemporaryDirectory
from threading import Barrier
from unittest.mock import patch

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

import reverse as r
from reverse_local import exercise
from verify_signed import check_envelope

Reject = (ValueError, InvalidSignature)


@unittest.skipUnless(os.getenv("MARC_FIXTURE"), "requires pinned MARC v1.0 lifecycle JSON")
class ReturnTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.fixture = Path(os.environ["MARC_FIXTURE"]).read_bytes()
        self.a, self.b = Ed25519PrivateKey.generate(), Ed25519PrivateKey.generate()
        t = int(time.time())
        self.scope = r.Window("https://return.example.test", r.public(self.a), r.public(self.b), t-20, t+80)
        self.local = r.Journal(self.root/"s", "send", self.scope, create=True)
        self.peer = r.Journal(self.root/"r", "receive", self.scope, create=True)
        self.app = r.Receiver(self.peer, self.fixture, self.b)
        self.approval = self.app.approval()
        self.calls = []

    def send(self, post=None, **kw):
        def count(data):
            self.calls.append(data)
            return (post or self.app.accept)(data)
        params = dict(journal=self.local, fixture=self.fixture, key=self.a,
                      signed_approval=self.approval, post_once=count)
        return r.deliver(**{**params, **kw})

    def req(self, i, key=None, **fields):
        w = self.scope
        obj = self.app.objects[r.ORDER[i-1]]
        msg = dict(run=w.run, sender=w.sender, step=i, object=obj,
                   signature=r.b64((key or self.a).sign(r.step_bytes(w.run, i, obj))))
        return r.canonical({**msg, **fields})

    def node(self, folder, good=True, **kwargs):
        w = self.scope
        args = dict(sender=w.sender, receiver=w.receiver, origin=w.origin, start=w.start, until=w.until)
        args.update(kwargs)
        res = subprocess.run(["node", str(Path(__file__).with_name("verify_return.mjs")), str(folder),
                              *map(str, args.values())], capture_output=True, timeout=15)
        if good:
            self.assertEqual(res.returncode, 0)
            return json.loads(res.stdout)
        self.assertNotEqual(res.returncode, 0)
        self.assertNotIn(w.sender.encode(), res.stderr + res.stdout)

    def test_both_signed_journals_and_final_reader(self):
        result = self.send()
        self.assertEqual(self.local.read(), self.peer.read())
        self.assertTrue(result["complete"] and result["answerUnchanged"])
        self.assertEqual(result["steps"], ["inserted"]*3 + ["duplicate"])
        self.assertEqual((result["senderSignatures"], result["receiverSignatures"]), (4, 4))
        self.assertEqual(len(self.calls), 4)
        w = self.scope
        rows = self.local.read()["receipts"]
        verified = check_envelope(rows[-1], self.fixture, w.run, w.sender, receiver=w.receiver)
        self.assertEqual(verified["logical"], 3)
        with self.assertRaises(Reject):
            check_envelope(rows[2], self.fixture, w.run, w.sender, receiver=w.receiver)
        with self.assertRaises(Reject):
            self.send()
        self.assertEqual(len(self.calls), 4)

    def test_key_and_window_are_external_pins(self):
        other = r.public(Ed25519PrivateKey.generate())
        for d in (dict(origin="https://other.example.test"), dict(start=self.scope.start+1),
                  dict(until=self.scope.until-1), dict(receiver=other), dict(sender=other)):
            scope = replace(self.scope, **d)
            self.assertNotEqual(self.scope.run, scope.run)
            with self.assertRaises(Reject):
                scope.verify(self.approval)
            with self.assertRaises(Reject):
                r.Journal(self.root/"r", "receive", scope)
        with self.assertRaises(Reject):
            self.send(key=self.b)
        with self.assertRaises(Reject):
            r.Receiver(self.peer, self.fixture, self.a)
        with self.assertRaises(Reject):
            r.Receiver(self.local, self.fixture, self.b)
        self.assertEqual(self.calls, [])

    def test_constraints_rejected_before_outbound(self):
        for origin in ["http://a.test", "https://a.test/v1", "https://a.test:8181",
                       "https://a.test#anchor", "https://a.test?x", "https://u@a.test",
                       "https://127.0.0.1", "https://a..test", "https://a.test\n"]:
            with self.assertRaises(Reject):
                replace(self.scope, origin=origin)
        for d in [dict(sender=self.scope.receiver), dict(start=True), dict(until=self.scope.start),
                  dict(until=self.scope.start+3601)]:
            with self.assertRaises(Reject):
                replace(self.scope, **d)
        x = json.loads(self.approval)
        x["p"]["count"] = 5
        with self.assertRaises(Reject):
            self.send(signed_approval=r.canonical(x))
        with self.assertRaises(Reject):
            self.send(fixture=self.fixture+b" ")
        self.assertEqual(self.calls, [])

    def test_expiry_half_open_and_stop(self):
        w = self.scope
        for at in [w.start-1, w.until, w.until+1]:
            with patch.object(r.time, "time", return_value=at):
                with self.assertRaises(Reject):
                    self.send()
                with self.assertRaises(Reject):
                    self.app.accept(self.req(1))
        self.assertEqual(self.calls, [])
        with patch.object(r.time, "time", return_value=w.start):
            self.app.accept(self.req(1))
        self.peer.stop()
        with self.assertRaises(Reject):
            self.app.accept(self.req(2))
        self.local.stop()
        with self.assertRaises(Reject):
            self.send()
        self.assertEqual(self.calls, [])

    def test_opt_in_is_required_even_with_valid_sender(self):
        empty = r.Journal(self.root/"opt", "receive", self.scope, create=True)
        receiver = r.Receiver(empty, self.fixture, self.b)
        with self.assertRaises(Reject):
            receiver.accept(self.req(1))
        self.assertEqual(receiver.approval(), self.approval)
        receiver.accept(self.req(1))
        with self.assertRaises(Reject):
            receiver.approval()

    def test_forgery_sequence_and_payload(self):
        msg = self.req(1)
        for bad in (self.req(2), self.req(1, self.b), self.req(1, step=True),
                    self.req(1, object=self.app.objects[2]), self.req(1, run="a"*32),
                    self.req(1, extra="x"), self.req(1, signature=""), b'{"step":1,'+msg[1:],
                    b"[]", b"\xff", b" "*2049):
            with self.assertRaises(Reject):
                self.app.accept(bad)
        self.assertEqual(self.peer.read()["attempted"], 0)
        self.app.accept(msg)
        with self.assertRaises(Reject):
            self.app.accept(msg)
        self.assertEqual(self.peer.read()["attempted"], 1)

    def test_restart_after_step_two(self):
        def process(body):
            if len(self.calls) < 3:
                return self.app.accept(body)
            receiver = r.Receiver(r.Journal(self.root/"r", "receive", self.scope), self.fixture, self.b)
            return receiver.accept(body)
        self.assertTrue(self.send(process)["complete"])
        with self.assertRaises(FileExistsError):
            r.Journal(self.root/"s", "send", self.scope, create=True)
        with self.assertRaises(Reject):
            self.send(journal=r.Journal(self.root/"s", "send", self.scope))
        self.assertEqual(len(self.calls), 4)

    def test_lost_reply_never_reposts(self):
        def lose(body):
            out = self.app.accept(body)
            if len(self.calls) == 3:
                raise TimeoutError()
            return out
        with self.assertRaises(TimeoutError):
            self.send(lose)
        self.assertEqual(len(self.calls), 3)
        self.assertEqual(len(self.local.read()["receipts"]), 2)
        self.assertEqual(len(self.peer.read()["receipts"]), 3)
        reopened = r.Journal(self.root/"s", "send", self.scope)
        self.assertTrue(reopened.read()["pending"])
        with self.assertRaises(Reject):
            self.send(journal=reopened)
        prefix = r.export_receipts(self.root/"prefix", reopened, self.fixture, self.approval)
        self.assertTrue(prefix["uncertain"])
        self.assertFalse(prefix["complete"])
        self.assertEqual(len(self.calls), 3)

    def test_interruption_after_reservation(self):
        def interrupt(_):
            raise SystemExit()
        with self.assertRaises(SystemExit):
            self.send(interrupt)
        with self.assertRaises(Reject):
            self.send()
        self.assertEqual(len(self.calls), 1)
        self.assertTrue(self.local.read()["pending"])
        self.assertEqual(self.peer.read()["attempted"], 0)

    def test_sender_revoked_during_flight(self):
        def halt(body):
            self.local.stop()
            return self.app.accept(body)
        with self.assertRaises(Reject):
            self.send(halt)
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(self.local.read()["attempted"], 1)
        self.assertFalse(self.local.read()["pending"])

    def test_time_expires_before_second_post(self):
        t = [self.scope.start]
        def change(body):
            data = self.app.accept(body)
            t[0] = self.scope.until
            return data
        with patch.object(r.time, "time", side_effect=lambda: t[0]):
            with self.assertRaises(Reject):
                self.send(change)
        self.assertEqual(len(self.calls), 1)

    def test_different_signed_prefix(self):
        def diverge(body):
            envelope = json.loads(self.app.accept(body))
            if len(self.calls) == 1:
                return r.canonical(envelope)
            p = envelope["p"]
            old = json.loads(p["records"])
            old[0]["at"] -= 1
            p["records"] = r.canonical(old).decode()
            return r.packet(self.b, p)
        with self.assertRaises(Reject):
            self.send(diverge)
        self.assertEqual(len(self.calls), 2)
        self.assertTrue(self.local.read()["pending"])

    def test_untrusted_or_oversized_response(self):
        with self.assertRaises(Reject):
            self.send(lambda _: b"x"*12000)
        self.assertEqual(len(self.calls), 1)
        self.assertFalse(self.local.read()["receipts"])

    def test_receiver_rejects_contention(self):
        gate = Barrier(2)
        body = self.req(1)
        def one(_):
            gate.wait(timeout=5)
            try:
                self.app.accept(body)
            except ValueError:
                return False
            return True
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sum(pool.map(one, range(2))), 1)
        self.assertEqual(self.peer.read()["attempted"], 1)

    def test_sender_only_reserves_once_under_contention(self):
        gate = Barrier(2)
        def run(_):
            gate.wait(timeout=5)
            try:
                self.send()
            except ValueError:
                return False
            return True
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sum(pool.map(run, range(2))), 1)
        self.assertEqual(len(self.calls), 4)
        self.assertEqual(self.local.read(), self.peer.read())

    def test_receiver_db_rollback(self):
        self.app.accept(self.req(1))
        with self.peer.transaction() as (db, _):
            db.execute("CREATE TRIGGER fail BEFORE INSERT ON log BEGIN SELECT RAISE(ABORT,'test'); END")
        with self.assertRaises(sqlite3.Error):
            self.app.accept(self.req(2))
        with self.peer.transaction() as (db, _):
            self.assertEqual(db.execute("SELECT count(*) FROM associations").fetchone()[0], 1)
            self.assertEqual(db.execute("SELECT count(*) FROM log").fetchone()[0], 1)

    def test_http_surface(self):
        def call(**kw):
            body = self.req(1)
            env = dict(REQUEST_METHOD="POST", PATH_INFO=r.PATH, QUERY_STRING="", CONTENT_LENGTH=str(len(body)),
                       HTTP_HOST="return.example.test", CONTENT_TYPE="application/json")
            env.update(kw)
            env["wsgi.input"] = BytesIO(body)
            results = []
            self.app(env, lambda status, headers: results.append(status))
            return results[0]
        for args in [dict(CONTENT_LENGTH="2049"), dict(CONTENT_LENGTH="1"), dict(CONTENT_TYPE="text/plain"),
                     dict(HTTP_HOST="other.example.test"), dict(PATH_INFO="/"), dict(REQUEST_METHOD="GET"),
                     dict(QUERY_STRING="x=1"), dict(HTTP_AUTHORIZATION="x"), dict(HTTP_COOKIE="x"),
                     dict(HTTP_TRANSFER_ENCODING="chunked"), dict(HTTP_CONTENT_ENCODING="gzip")]:
            self.assertEqual(call(**args), "400 Bad Request")
        self.assertFalse(self.peer.read()["attempted"])
        self.assertEqual(call(), "200 OK")
        self.assertEqual(call(), "400 Bad Request")

    def test_final_response_lost_compare_no_resend(self):
        def lose(body):
            result = self.app.accept(body)
            if len(self.calls) == 4:
                raise TimeoutError()
            return result
        with self.assertRaises(TimeoutError):
            self.send(lose)
        local = self.local.read()["receipts"]
        remote = self.peer.read()["receipts"]
        after = r.compare_receipts(self.scope, self.fixture, local, remote)
        self.assertEqual(after, dict(common=3, receiverOnly=1, receiverComplete=True,
                                     matchedComplete=False, deliveryRetryAuthorized=False))
        self.assertTrue(self.local.read()["pending"])
        self.assertEqual(len(self.calls), 4)
        with self.assertRaises(Reject):
            r.compare_receipts(self.scope, self.fixture, local[:2], remote)
        with self.assertRaises(Reject):
            r.compare_receipts(self.scope, self.fixture, remote, local)
        self.assertTrue(r.compare_receipts(self.scope, self.fixture, remote, remote)["matchedComplete"])

    def test_noncanonical_and_repeated_grant(self):
        with self.assertRaises(Reject):
            self.send(signed_approval=self.approval+b" ")
        self.assertFalse(self.calls)
        with self.assertRaises(Reject):
            self.send(lambda b: self.app.accept(b)+b" ")
        self.assertEqual(len(self.calls), 1)

    def test_split_history_does_not_reconcile(self):
        self.send()
        local = self.local.read()["receipts"]
        alternate = []
        for msg in local:
            p = json.loads(msg)["p"]
            records = json.loads(p["records"])
            records[0]["at"] -= 1
            if p["step"] == 1:
                p["at"] -= 1
            p["records"] = r.canonical(records).decode()
            alternate.append(r.packet(self.b, p))
        self.assertTrue(r.verify_history(self.scope, self.fixture, alternate)["complete"])
        with self.assertRaises(Reject):
            r.compare_receipts(self.scope, self.fixture, local, alternate)

    def test_exported_traces_reconcile_offline(self):
        import verify_return
        self.send()
        left, right = self.root/"one", self.root/"two"
        r.export_receipts(left, self.local, self.fixture, self.approval)
        r.export_receipts(right, self.peer, self.fixture, self.approval)
        data = verify_return.review(self.fixture, self.scope, left, right)
        self.assertTrue(data["comparison"]["matchedComplete"])
        (left/"step-4.json").unlink()
        data = verify_return.review(self.fixture, self.scope, left, right)
        self.assertTrue(data["comparison"]["receiverComplete"])
        self.assertFalse(data["complete"])
        self.assertFalse(data["comparison"]["matchedComplete"])
        for a, b in [(left, left), (right, left)]:
            with self.assertRaises(Reject):
                verify_return.review(self.fixture, self.scope, a, b)
        (right/"unknown").write_bytes(b"extra")
        with self.assertRaises(Reject):
            verify_return.review(self.fixture, self.scope, right)

    def test_strict_offline_folder(self):
        import verify_return
        self.send()
        root = self.root/"prefix"
        r.export_receipts(root, self.local, self.fixture, self.approval)
        with self.assertRaises(FileExistsError):
            r.export_receipts(root, self.local, self.fixture, self.approval)
        (root/"step-2.json").write_bytes(b"x"*12000)
        with self.assertRaises(Reject):
            verify_return.review(self.fixture, self.scope, root)
        (root/"step-2.json").unlink()
        with self.assertRaises(Reject):
            verify_return.review(self.fixture, self.scope, root)

    def test_listener_exits_after_final_commit(self):
        import interrupt_local
        result = interrupt_local.exercise(self.fixture, self.root/"lost")
        self.assertEqual(result["statuses"], [200, 200, 200, "disconnected"])
        self.assertEqual(result["listenerExit"], 47)
        self.assertTrue(result["pendingAtSender"])
        self.assertEqual(result["furtherTransportCalls"], 0)
        self.assertEqual(result["comparison"]["common"], 3)
        self.assertFalse(result["comparison"]["matchedComplete"])

    def test_local_http(self):
        d = exercise(self.fixture, self.root/"isolated")
        self.assertEqual(d["httpStatus"], [200]*4)
        self.assertFalse(d["independentOperator"])
        self.assertTrue(d["journalMatch"])

    @unittest.skipUnless(shutil.which("node"), "Node.js required")
    def test_node_prefix_and_full(self):
        self.send()
        folder = self.root/"evidence"
        r.export_receipts(folder, self.local, self.fixture, self.approval)
        self.assertTrue(self.node(folder)["complete"])
        self.node(folder, False, receiver=r.public(Ed25519PrivateKey.generate()))
        self.node(folder, False, until=self.scope.until-1)
        (folder/"step-4.json").unlink()
        self.assertFalse(self.node(folder)["complete"])
        (folder/"step-2.json").unlink()
        self.node(folder, False)

    @unittest.skipUnless(shutil.which("node"), "Node.js required")
    def test_node_rejects_noncanonical_and_mixed_evidence(self):
        self.send()
        folder = self.root/"evidence"
        r.export_receipts(folder, self.local, self.fixture, self.approval)
        path = folder/"step-2.json"
        data = path.read_bytes()
        path.write_bytes(data+b" ")
        self.node(folder, False)
        path.write_bytes((folder/"step-1.json").read_bytes())
        self.node(folder, False)
        (folder/"unexpected.txt").write_text("extra")
        path.write_bytes(data)
        self.node(folder, False)


if __name__ == "__main__":
    unittest.main()
