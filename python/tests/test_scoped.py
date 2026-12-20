"""Scoped query interoperability with the SQLite Worker and the previous inbox."""
from __future__ import annotations

import unittest
from dataclasses import replace
from unittest.mock import patch

from agentlink_messenger import Denied, Messenger, Rejected, RelayError
from agentlink_messenger._wire import dumps, loads
import test_interop as interop


class GuardedReads(unittest.TestCase):
    setUp = interop.Interop.setUp
    pair = interop.Interop.pair
    api = interop.Interop.api

    def test_one_inbox_and_a_fresh_post_check_before_local_claim(self):
        a, b = self.pair()
        g = b.grant()
        q = a.send("hello", key="hello")
        self.w.actions.clear()
        msg, = b._receive(False, prior=g)
        self.assertEqual(self.w.actions, ["inbox", "grant"])
        self.assertEqual(msg.id, q.id)
        p = self.w.checked[0]["p"]
        self.assertEqual(p["kind"], "contact.inbox")
        self.assertEqual((p["rev"], p["mask"], p["until"]), (g.rev, g.mask, g.until))
        self.assertNotIn("target", p)
        self.assertEqual(p["relay"], self.w.pins["pine"][1])
        b.acknowledge(q.id)
        self.assertEqual(len(self.w.checked), 2)
        self.assertEqual(self.w.actions.count("read"), 1)
        self.assertTrue(a.status(q.id).client_read)

    def test_flight_revocation_denies_claim_and_acknowledgement(self):
        a, b = self.pair()
        g = b.grant()
        m = a.send("before", key="test")

        def cut(op, q, result):
            if op == "inbox":
                self.w.hook = None
                b.revoke(revision=g.rev)
                b.allow(seconds=240)
            return result

        self.w.hook = cut
        with self.assertRaises(Denied):
            b._receive(False, prior=g)
        self.assertNotIn("read", self.w.actions)
        with self.assertRaises(Rejected):
            b.acknowledge(m.id)
        self.assertEqual(b.receive(), [])

    def test_revoked_ack_does_not_send_message_id(self):
        a, b = self.pair()
        q = a.send("before", key="test")
        msg, = b.receive()
        self.assertEqual(msg.id, q.id)
        b.revoke(revision=1)
        b.allow(seconds=240)
        self.w.actions.clear()
        with self.assertRaises(Denied):
            b.acknowledge(q.id)
        self.assertEqual(self.w.actions, ["inbox"])
        self.assertNotIn(q.id, str(self.w.checked[-1]))
        self.assertNotIn("read", self.w.actions)

    def test_replay_wrong_revision_and_signature_fail_without_legacy_fallback(self):
        a, b = self.pair()
        g = b.grant()
        a.send("one", key="one")
        original = []

        def intercept(op, q, result):
            if op == "inbox":
                original.append(result)
                v = loads(result)
                v["p"]["body"] = "{}"
                return dumps(v)
            return result
        self.w.hook = intercept
        with self.assertRaises(Rejected):
            b._receive(False, prior=g)
        self.w.hook = lambda op, q, v: original[0] if op == "inbox" else v
        with self.assertRaises(Rejected):
            b._receive(False, prior=g)
        self.w.hook = None
        with self.assertRaises(Denied):
            b._receive(False, prior=replace(g, until=g.until-2))
        self.assertEqual(self.w.actions.count("inbox"), len(self.w.checked))
        msg, = b._receive(False, prior=g)
        self.assertEqual(msg.value, "one")

    def test_read_retry_rechecks_grant_and_uses_fresh_nonce(self):
        a, _ = self.pair()
        with Messenger(self.b, query_retries=1, _test=(self.w.pins, self.w)) as api:
            b = api.contact(self.a.address, expected_fingerprint=self.a.fingerprint)
            g = b.grant()
            q = a.send("one", key="one")
            def lost(op, query, result):
                if op == "inbox":
                    self.w.hook = None
                    raise RelayError(503)
                return result
            self.w.actions.clear()
            self.w.hook = lost
            with patch("agentlink_messenger.client.time.sleep"):
                msg, = b._receive(False, prior=g)
            self.assertEqual(q.id, msg.id)
            self.assertEqual(self.w.actions, ["inbox", "grant", "inbox", "grant"])
            self.assertEqual(len({q["p"]["id"] for q in self.w.checked}), 2)
            self.assertNotIn("read", self.w.actions)

    def test_explicit_legacy_path_keeps_both_checks(self):
        a, _ = self.pair()
        a.send("same", key="one")
        with Messenger(self.b, checked_reads=False, _test=(self.w.pins, self.w)) as api:
            b = api.contact(self.a.address, expected_fingerprint=self.a.fingerprint)
            g = b.grant()
            self.w.actions.clear()
            msg, = b._receive(False, prior=g)
            self.assertEqual(msg.value, "same")
            self.assertEqual(self.w.actions, ["grant", "inbox", "grant"])
            b.acknowledge(msg.id)
            self.assertEqual(self.w.checked, [])
