"""Python requester and two JS relays, with a bounded local answer fixture."""
from __future__ import annotations

from dataclasses import replace
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from agentlink_messenger import (Denied, Identity, Messenger, Pending, Rejected, RelayError,
                                 verify_answer_link)
from agentlink_messenger._wire import dumps, loads, sha
from test_interop import Fixture


class Talk(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.path = Path(d.name) / "turns.sqlite"
        self.w = Fixture()
        self.addCleanup(self.w.close)
        self.me = Identity("cedar", _pins=self.w.pins)
        self.open()
        self.c.allow(seconds=3600)
        self.run_node("node-grant", scopes=["text"])

    def open(self):
        self.api = Messenger(self.me, journal=self.path, _test=(self.w.pins, self.w))
        self.addCleanup(self.api.close)
        self.c = self.api.contact(self.w.peer, expected_fingerprint=sha(self.w.peer.encode()))

    def run_node(self, action, **params):
        return self.w.call(action, peer=self.me.address, **params)

    def invite(self, change=None, read=True):
        issued = self.run_node("offer", value=change)
        msg, = self.c.receive()
        self.assertEqual(issued["id"], msg.id)
        before = len(self.w.actions)
        inv = self.c.invitation(msg)
        self.assertEqual(len(self.w.actions), before)
        self.assertEqual((inv.booking, inv.turn), (issued["booking"], issued["turn"]))
        if read:
            self.c.acknowledge(msg.id)
        return inv

    def ask(self, inv, text="今天是周几？"):
        return self.c.ask(inv, text, confirm_booking=inv.booking)

    def question(self):
        inv = self.invite()
        q = self.ask(inv)
        self.assertEqual(q.state, "delivered")
        result = self.run_node("perform")
        self.assertEqual(result["request"], q.id)
        msg, = self.c.receive()
        self.assertEqual(msg.id, result["reply"])
        return inv, q, msg

    def test_three_turns_with_restart_idempotency_and_four_signatures(self):
        records = []
        for i in range(1, 4):
            inv, q, msg = self.question()
            self.api.close()
            self.open()
            self.assertEqual(self.c.question_id(inv.session, i), q.id)
            self.assertEqual(self.ask(inv).id, q.id)
            with self.assertRaises(Rejected):
                self.ask(inv, "different text")
            self.assertNotIn(msg, self.c.receive())
            recovered, = self.c.receive(include_claimed=True)
            ans = self.c.answer(q.id, recovered)
            self.assertEqual(ans.text, f"test answer {i}")
            self.assertNotIn(ans.text, repr(ans))
            self.assertEqual((ans.turn, ans.session), (i, inv.session))
            self.assertEqual(self.run_node("hits"), i)
            before = len(self.w.actions)
            link = verify_answer_link(ans.proof, request_id=q.id, reply_id=msg.id,
                                      expected_booking=inv.booking, _pins=self.w.pins)
            self.assertFalse(link.model_verified)
            self.assertEqual(len(self.w.actions), before)
            self.assertEqual(link.signatures, 4)
            self.assertEqual(link.read_code, "")
            self.assertEqual(self.w.actions.count("read"), 2*i-1)
            self.c.acknowledge(msg.id)
            x = self.c.answer(q.id, recovered)
            live = verify_answer_link(x.proof, request_id=q.id, reply_id=msg.id,
                                      expected_booking=inv.booking, _pins=self.w.pins)
            self.assertEqual(len(live.read_code), 64)
            records.append((inv, q, msg, live.read_code))
        self.assertEqual(self.w.actions.count("send"), 3)
        self.assertEqual(len(set(r[3] for r in records)), 3)
        self.assertEqual(len(set(r[0].session for r in records)), 1)
        with self.assertRaises(RelayError):
            self.c.answer(records[0][1].id, records[-1][2])
        db = self.path.read_bytes()
        for value in ["今天是周几？", "test answer", "/talk ", records[0][0].booking, self.w.peer]:
            self.assertNotIn(value.encode(), db)

    def test_same_prefix_same_peer_cannot_stand_in_for_response(self):
        _, q, msg = self.question()
        self.run_node("node-send", kind="text", value=msg.value)
        fake, = self.c.receive()
        with self.assertRaises(RelayError):
            self.c.answer(q.id, fake)
        for bad in [replace(msg, value=msg.value+"x"), replace(msg, at=msg.at-1),
                    replace(msg, sender=self.api.address), replace(msg, id="1"*32)]:
            with self.assertRaises(Rejected):
                self.c.answer(q.id, bad)
        self.assertEqual(self.c.answer(q.id, msg).reply_id, msg.id)
        self.assertEqual(self.w.actions.count("read"), 1)

    def test_approval_bound_to_original_card_cannot_be_forged_or_from_another_scope(self):
        inv = self.invite(read=False)
        with self.assertRaises(Rejected):
            self.ask(inv)
        self.c.acknowledge(inv.message.id)
        for bad in [replace(inv, session="0"*64), replace(inv, turn=2), replace(inv, until=inv.until+1),
                    replace(inv, message=replace(inv.message, value=inv.message.value.replace("1/3", "2/3")))]:
            with self.assertRaises(Rejected):
                self.ask(bad)
        with self.assertRaises(Rejected):
            self.c.ask(inv, "ok", confirm_booking="1"*64)
        other = self.api.contact(self.w.peer, expected_fingerprint=sha(self.w.peer.encode()), mode="checksum")
        with self.assertRaises(Denied):
            other.invitation(inv.message)
        self.assertEqual(self.w.actions.count("send"), 0)
        self.assertEqual(self.run_node("hits"), 0)

    def test_only_signed_approved_invitations_no_nested_commands_or_obvious_credentials(self):
        inv = self.invite()
        for text in ["/ask nested", "/later nested", "/talk x", "↪ Agent · answer", "↗ Agent Link",
                     "a\n\x00", "\u202e", "a"*481, "字"*161, " ", "ok ",
                     "access_token=synthetic-example", "\udcff"]:
            with self.assertRaises(Rejected):
                self.ask(inv, text)
        for text in ["/ask test", "/later test", "/talk something"]:
            with self.assertRaises(Denied):
                self.c.send(text, key="msg1")
        with self.assertRaises(Rejected):
            self.c.send("hello", key="talk:v1:"+inv.session+":1")
        self.assertEqual(self.w.actions.count("send"), 0)
        self.assertEqual(self.c.send("prefix /ask example", key="ordinary").state, "delivered")
        self.assertIsNone(self.run_node("perform"))
        self.assertEqual(self.run_node("hits"), 0)

    def test_owner_closure_and_expiry_prevent_submission(self):
        inv = self.invite()
        with patch("agentlink_messenger.talk.clock", return_value=inv.until-15):
            with self.assertRaises(Rejected):
                self.ask(inv)
        self.run_node("release")
        with self.assertRaises(RelayError):
            self.ask(inv)
        self.assertEqual(self.w.actions.count("send"), 0)
        self.assertIsNone(self.c.question_id(inv.session, inv.turn))
        self.assertEqual(self.run_node("hits"), 0)

    def test_remote_revocation_regrant_never_revalidates_an_original_pair(self):
        _, q, msg = self.question()
        self.run_node("node-cut")
        self.run_node("node-grant", scopes=["text"])
        with self.assertRaises(RelayError):
            self.c.answer(q.id, msg)
        self.assertEqual(self.w.actions.count("read"), 1)

    def test_a_follow_up_requires_matching_acknowledged_previous_turn(self):
        _, q, msg = self.question()
        self.c.answer(q.id, msg)
        self.c.acknowledge(msg.id)
        changed = self.invite("broken")
        with self.assertRaisesRegex(Rejected, "Broken conversation chain"):
            self.ask(changed)
        self.assertIsNone(self.c.question_id(changed.session, 2))
        self.assertEqual(self.w.actions.count("send"), 1)
        self.assertEqual(self.run_node("hits"), 1)

    def test_no_follow_up_from_an_empty_journal(self):
        _, q, msg = self.question()
        self.c.answer(q.id, msg)
        self.c.acknowledge(msg.id)
        self.api.close()
        self.path = self.path.with_name("separate.sqlite")
        self.open()
        inv = self.invite()
        with self.assertRaisesRegex(Rejected, "original journal"):
            self.ask(inv)
        self.assertEqual(self.run_node("hits"), 1)

    def test_lost_submission_response_after_restart_reconciles_one_original_id(self):
        inv = self.invite()

        def cut(op, query, data):
            if op == "send":
                raise RelayError()
            return data

        self.w.hook = cut
        with self.assertRaises(Pending) as pending:
            self.ask(inv)
        self.w.hook = None
        self.api.close()
        self.open()
        q = self.ask(inv)
        self.assertEqual(q.id, pending.exception.message_id)
        self.run_node("perform")
        msg, = self.c.receive()
        self.assertEqual(self.c.answer(q.id, msg).reply_id, msg.id)
        self.assertEqual(self.w.actions.count("send"), 1)
        self.assertEqual(self.run_node("hits"), 1)

    def test_counterfeit_or_stale_review_does_not_allow_a_question(self):
        inv = self.invite()
        old = []

        def substitute(op, query, data):
            if op == "talk.review":
                if old:
                    return old[0]
                old.append(data)
                raise RelayError()
            return data

        self.w.hook = substitute
        with self.assertRaises(RelayError):
            self.ask(inv)
        with self.assertRaises(Rejected):
            self.ask(inv)
        self.assertEqual(self.w.actions.count("send"), 0)
        self.assertEqual(self.run_node("hits"), 0)
        self.assertIsNone(self.c.question_id(inv.session, 1))

    def test_historical_bindings_refuse_alteration_and_wrong_pins_or_pair(self):
        inv, q, msg = self.question()
        answer = self.c.answer(q.id, msg)
        opts = dict(request_id=q.id, reply_id=msg.id, expected_booking=inv.booking, _pins=self.w.pins)
        for change in [dict(request_id=msg.id), dict(reply_id=q.id),
                       dict(expected_booking="f"*64), dict(_pins={})]:
            with self.assertRaises(Rejected):
                verify_answer_link(answer.proof, **{**opts, **change})
        self.assertEqual(verify_answer_link(answer.proof + b"\n", **opts),
                         verify_answer_link(answer.proof, **opts))
        for suffix in (b"\r\n", b"\n\n", b" \n"):
            with self.assertRaises(Rejected):
                verify_answer_link(answer.proof + suffix, **opts)
        for part in ("query", "receipt"):
            bad = loads(answer.proof)
            bad[part]["p"]["at"] -= 1
            with self.assertRaises(Rejected):
                verify_answer_link(dumps(bad), **opts)
        with self.assertRaises(Rejected):
            verify_answer_link(answer.proof + b" ", **opts)
        with self.assertRaises(Rejected):
            verify_answer_link(b"{}", **opts)

    def test_forwarded_and_damaged_cards_never_become_invitations(self):
        inv = self.invite()
        original = inv.message.value
        body, blob = original.split("\nAL5.")
        for attack in (body, body+"\nAL5."+blob[:-5], original+" ", original.replace("1/3", "2/3"),
                       body+"\nAL5."+blob+"\nAL5."+blob[:50]):
            self.run_node("node-send", kind="text", value=attack)
            msg, = self.c.receive()
            with self.assertRaises(Rejected):
                self.c.invitation(msg)
            self.c.acknowledge(msg.id)
        self.assertEqual(self.run_node("hits"), 0)
        self.assertEqual(self.w.actions.count("send"), 0)
