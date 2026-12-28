"""Protocol, offline verification, encrypted storage and concurrency tests."""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from importlib.resources import files
import os
from pathlib import Path
import pickle
import secrets
import sqlite3
import tempfile
from threading import Barrier
import unittest
from unittest.mock import patch

from agentlink_messenger import (
    Denied, Grant, Identity, Message, Messenger, Pending, Rejected, RelayError,
    fingerprint, read_receipt, verify_receipt,
)
from agentlink_messenger._https import HTTPS
from agentlink_messenger._journal import Journal
from agentlink_messenger._wire import (
    PINS, address, b64, canonical, clock, dumps, identifier, loads, proof, raw, tag,
)

CODE = "2a052124542ce120343cf26fd923794177cc0052bfba62c459c9447d560a9706"


class Codec(unittest.TestCase):
    def setUp(self):
        self.a = Identity("summit")
        self.b = Identity("link")

    def send(self, text="你好 👋"):
        return self.a._seal(self.b.address, address(self.b.address)[2], "text", text)

    def read(self, q):
        return self.b._open(self.a.address, address(self.a.address), q)

    def test_wire_strict_types_duplicate_names_canonical_base64(self):
        for body in (b'{"a":1,"a":2}', b'{"a":1,"\\u0061":1}', b'NaN', b'1e12',
                     b'1.0', b'{} []', b'\xff', b'3' * 61000, b'[[[[' * 14000):
            with self.assertRaises(Rejected):
                loads(body)
        for x in (True, 1.0, 2**53, {}, None, [], -1):
            with self.assertRaises(Rejected):
                canonical({"test": x})
        with self.assertRaises(Rejected):
            loads(b'{"a": 1}', compact=True)
        for x in ("AB", "AA==", "AA\n", "A=", "-", "AA/", "//", b"AA"):
            with self.assertRaises(Rejected):
                raw(x, None)
        self.assertEqual(raw("AA", 1), b"\0")
        self.assertEqual(canonical(dict(z="17", a="宋")).split(b"\n")[1],
                         '{"a":"宋","z":"17"}'.encode())

    def test_contact_requires_distinct_keys_and_pinned_homes(self):
        with Messenger(self.b) as api:
            with self.assertRaises(Denied):
                api.publish_name("public-example", confirm_public_handle="public-example@" +
                                 PINS["link"][0][8:])
            with self.assertRaises(Rejected):
                api.contact(self.b.address, expected_fingerprint=self.b.fingerprint)
            for addr in (self.a.address.replace("summit", "other"), self.a.address + "\n",
                         self.a.address.replace("summit", "link"), self.a.address + ":admin"):
                with self.assertRaises(Rejected):
                    api.contact(addr, expected_fingerprint=fingerprint(addr))
            with self.assertRaises(Rejected):
                api.contact(self.a.address, expected_fingerprint=self.a.fingerprint[:8])

    def test_envelope_signature_key_cipher_and_header_binding(self):
        q = self.send()
        self.assertNotIn("你好", dumps(q).decode())
        self.assertEqual(self.read(q).value, "你好 👋")
        self.assertNotIn("你好", repr(self.read(q)))
        self.assertNotEqual(q["p"]["body"], self.send()["p"]["body"])
        with self.assertRaises(Rejected):
            self.read({**q, "p": {**q["p"], "id": identifier()}})
        p = {k: v for k, v in q["p"].items() if k not in ("key", "kind")}
        different = Identity("summit")
        with self.assertRaises(Rejected):
            self.read(different._sign("send", **p))
        for change in (dict(id=identifier()), dict(src=self.b.address), dict(dst=self.a.address),
                       dict(type="request"), dict(parent=identifier()), dict(at=p["at"]-1),
                       dict(body=b64(secrets.token_bytes(61))), dict(extra="")):
            with self.assertRaises(Rejected):
                self.read(self.a._sign("send", **{**p, **change}))
        with self.assertRaises(Rejected):
            self.send("文" * 1700)

    def test_authentic_old_or_future_envelopes_do_not_open(self):
        for offset in (-86401, 100):
            with patch("agentlink_messenger.identity.clock", return_value=clock()+offset):
                q = self.send()
            with self.assertRaises(Rejected):
                self.read(q)

    def test_replay_wrong_challenge_and_untrusted_proof_clock(self):
        q = self.a._command(self.b.address, "grant")
        relay = Identity("summit")
        stamp = q["p"]["at"]
        key = address(relay.address)[1]

        def response(at, ref):
            return relay._sign("proof", **{"for": ref, "at": at, "body": "{}"})
        p = response(stamp, tag(q))
        self.assertEqual(proof(p, key, q, now=stamp), {})
        for item, now in [(p, stamp+120), (p, stamp-120),
                          (response(stamp+96, tag(q)), stamp),
                          (response(stamp, "0"*64), stamp)]:
            with self.assertRaises(Rejected):
                proof(item, key, q, now=now)

    def test_no_redirect_or_untrusted_host(self):
        transport = HTTPS()
        self.addCleanup(transport.close)
        with patch("agentlink_messenger._https.HTTPSConnection") as http:
            for host, path, body in [
                ("https://example.invalid", "/v1/cmd", b"{}"),
                (PINS["link"][0], "/v1/cmd/extra", b"{}"),
                (PINS["link"][0], "/v1/cmd", None),
                (PINS["link"][0], "/v1/alias?id=a&b", None),
                (PINS["link"][0], "/v1/cmd", b"x"*11001),
            ]:
                with self.assertRaises(Rejected):
                    transport(host, path, body)
            http.assert_not_called()
            from email.message import Message as Headers
            response = http.return_value.getresponse.return_value.__enter__.return_value
            response.status = 200
            response.headers = Headers()
            response.headers["Content-Type"] = "application/json"
            response.headers["Transfer-Encoding"] = "chunked"
            response.chunked = True
            response.read.return_value = b"X" * 60001
            with self.assertRaises(Rejected):
                transport(PINS["link"][0], "/v1/cmd", b"{}")
            response.read.assert_called_once_with(60001)
            self.assertEqual(http.call_count, 1)


class Local(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.path = Path(work.name) / "local"
        self.a = Identity("summit")
        self.b = Identity("link")
        self.peer = self.b.address
        self.g = Grant(1, clock()+600, 1)
        self.msg = Message(identifier(), self.peer, self.a.address, "text", "", clock(), "hello")

    def test_encrypted_vault_reopens_and_never_overwrites(self):
        secret = secrets.token_urlsafe(20)
        with self.assertRaises(TypeError):
            pickle.dumps(self.a)
        with self.assertRaises(Rejected):
            self.a.save(self.path, "short")
        self.a.save(self.path, secret)
        data = self.path.read_bytes()
        self.assertNotIn(secret.encode(), data)
        self.assertNotIn(self.a.address.encode(), data)
        with self.assertRaises(FileExistsError):
            self.b.save(self.path, secret)
        loaded = Identity.load(self.path, secret)
        self.assertEqual(loaded.address, self.a.address)
        self.assertEqual(loaded._index("test"), self.a._index("test"))
        with self.assertRaises(Rejected):
            Identity.load(self.path, secret + "x")
        v = loads(data)
        v["box"] = ("B" if v["box"][0] == "A" else "A") + v["box"][1:]
        self.path.write_bytes(dumps(v))
        with self.assertRaises(Rejected):
            Identity.load(self.path, secret)

    @unittest.skipUnless(os.name == "posix", "file ownership checks are POSIX-only")
    def test_limits_local_permissions(self):
        j = Journal(self.a, self.path)
        j.close()
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o600)
        self.path.chmod(0o644)
        with self.assertRaises(Rejected):
            Journal(self.a, self.path)

    def test_offline_sample_exact_node_code_and_modified_proof(self):
        data = files("agentlink_messenger").joinpath("sample.json").read_bytes()
        with patch("socket.socket.connect", side_effect=AssertionError):
            r = verify_receipt(data, expected_code=CODE)
            self.assertEqual(r.signatures, 4)
            self.assertTrue(r.client_read)
            self.assertFalse(r.execution_confirmed)
            r.save(self.path)
            self.assertEqual(read_receipt(self.path, expected_code=CODE), r)
            with self.assertRaises(FileExistsError):
                r.save(self.path)
            with self.assertRaises(Rejected):
                verify_receipt(data, expected_code="0"*64)
            for section in ("query", "receipt"):
                damaged = loads(data)
                damaged[section]["p"]["at"] -= 1
                with self.assertRaises(Rejected):
                    verify_receipt(dumps(damaged))
            for x in (b"{}", b"[]", data*2, data+b"\n"*12288, b'{"query":1,'+data[1:]):
                with self.assertRaises(Rejected):
                    verify_receipt(x)

    def reserve(self, journal, key):
        return journal.reserve(self.peer, key, self.g, dict(id=identifier(), type="text", at=clock()),
                               "b"*64, "c"*64, None)

    def test_two_independent_writers_reserve_and_claim_once(self):
        sync = Barrier(2, timeout=8)
        def writer(_):
            j = Journal(self.a, self.path)
            try:
                sync.wait()
                fresh, row = self.reserve(j, "unique")
                sync.wait()
                inbox = j.claim(self.peer, self.g, [(self.msg, "d"*64)], False)
                return fresh, row["id"], bool(inbox)
            finally:
                j.close()
        with ThreadPoolExecutor(2) as pool:
            a, b = pool.map(writer, [0, 1])
        self.assertNotEqual(a[0], b[0])
        self.assertEqual(a[1], b[1])
        self.assertNotEqual(a[2], b[2])
        j = Journal(self.a, self.path)
        self.addCleanup(j.close)
        with self.assertRaises(Pending):
            self.reserve(j, "other")
        self.assertEqual(j.claim(self.peer, self.g, [(self.msg, "d"*64)], True), [self.msg])

    def test_batch_rolls_back_on_expiry_or_mismatched_tag(self):
        j = Journal(self.a, self.path)
        self.addCleanup(j.close)
        pair = [(self.msg, "c"*64), (self.msg, "d"*64)]
        with self.assertRaises(Rejected):
            j.claim(self.peer, self.g, pair, False)
        with self.assertRaises(Denied):
            j.claim(self.peer, Grant(1, clock(), 1), pair[:1], False)
        def expired():
            raise Denied("expired during transaction")
        with self.assertRaises(Denied):
            j.claim(self.peer, self.g, pair[:1], False, guard=expired)
        self.assertEqual(j.claim(self.peer, self.g, pair[:1], False), [self.msg])
        self.assertEqual(j.prune(clock()+86400), 0)
        self.assertEqual(j.prune(clock()+31*86400), 1)

    def test_rejects_corrupted_or_swapped_rows(self):
        j = Journal(self.a, self.path)
        self.reserve(j, "secret-local")
        j.claim(self.peer, self.g, [(self.msg, "d"*64)], False)
        j.close()
        with sqlite3.connect(self.path) as db:
            a, b = db.execute("SELECT slot,record FROM operations").fetchall()
            db.execute("UPDATE operations SET record=? WHERE slot=?", (a[1], b[0]))
        db.close()
        j = Journal(self.a, self.path)
        self.addCleanup(j.close)
        with self.assertRaises(Rejected):
            list(j._rows(self.peer))

    def test_no_network_when_no_live_flag_or_output_exists(self):
        import contextlib
        import io
        from agentlink_messenger.__main__ import main
        with patch("socket.socket.connect", side_effect=AssertionError), \
                contextlib.redirect_stderr(io.StringIO()), contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(main(["sample"]), 0)
            with self.assertRaises(SystemExit):
                main(["trial", "--out", str(self.path)])
            self.assertFalse(self.path.exists())
            self.path.mkdir()
            self.assertEqual(main(["trial", "--live", "--out", str(self.path)]), 1)
            self.assertEqual(main(["verify", str(self.path)]), 1)

    @unittest.skipUnless(hasattr(os, "fork"), "requires fork for the shared test identity")
    def test_independent_processes_claim_once(self):
        import multiprocessing
        context = multiprocessing.get_context("fork")
        gate, answers = context.Barrier(2, timeout=8), context.Queue()

        def worker():
            j = Journal(self.a, self.path)
            try:
                gate.wait()
                fresh, row = self.reserve(j, "concurrent")
                gate.wait()
                got = j.claim(self.peer, self.g, [(self.msg, "e"*64)], False)
                answers.put((fresh, row["id"], bool(got)))
            finally:
                j.close()
        children = [context.Process(target=worker) for _ in range(2)]
        for p in children:
            p.start()
        for p in children:
            p.join(15)
            if p.is_alive():
                p.terminate()
                p.join()
            self.assertEqual(p.exitcode, 0)
        a, b = answers.get(timeout=5), answers.get(timeout=5)
        self.assertNotEqual(a[0], b[0])
        self.assertEqual(a[1], b[1])
        self.assertNotEqual(a[2], b[2])
        answers.close()

class WebSocketTransport(unittest.TestCase):
    def setUp(self):
        dial = patch("agentlink_messenger.live._hint_socket", return_value=None)
        self.dial = dial.start()
        self.addCleanup(dial.stop)

    def test_direct_handshake_rejects_redirects_and_strips_exception_context(self):
        from agentlink_messenger.live import _connect
        from websockets.exceptions import InvalidStatus
        from websockets.http11 import Response
        from websockets.datastructures import Headers
        response = Response(307, "Temporary Redirect", Headers({"Location": "https://invalid.example/"}))
        with patch("websockets.sync.client.connect") as handshake:
            with self.assertRaises(Rejected):
                _connect("https://untrusted.invalid", {"a": 0})
            handshake.assert_not_called()
            self.dial.assert_not_called()
            handshake.return_value.__enter__.return_value.subprotocol = "agentlink.inbox.v1"
            client = _connect(PINS["link"][0], {"a": 1})
            client.close()
            handshake.return_value.__exit__.assert_called_once()
            url, = handshake.call_args.args
            self.assertEqual(url, PINS["link"][0].replace("https:", "wss:") + "/v1/listen")
            settings = handshake.call_args.kwargs
            self.assertIsNone(settings["compression"])
            self.assertEqual(settings["max_size"], 1024)
            self.assertEqual(settings["close_timeout"], 3)
            self.assertTrue(settings["ssl"].check_hostname)
            self.assertIsNone(settings["ssl"].keylog_filename)
            self.assertNotIn("origin", settings)
            self.assertEqual(set(settings["additional_headers"]), {"X-Agent-Link-Listen"})
            direct = settings["create_connection"]
            with patch("websockets.sync.client.ClientConnection.handshake",
                       side_effect=InvalidStatus(response)):
                with self.assertRaises(RelayError) as exc:
                    direct.handshake(object.__new__(direct))
                self.assertEqual(exc.exception.status, 307)
                self.assertNotIn("invalid.example", str(exc.exception))

    def test_subprotocol_and_certificate_are_required(self):
        import ssl
        from agentlink_messenger.live import _connect
        with patch("websockets.sync.client.connect") as handshake:
            handshake.return_value.__enter__.return_value.subprotocol = None
            with self.assertRaises(Rejected):
                _connect(PINS["link"][0], {"a": 0})
            handshake.return_value.__exit__.assert_called_once()
            handshake.side_effect = ssl.SSLCertVerificationError()
            with self.assertRaises(Rejected):
                _connect(PINS["link"][0], {"a": 0})
