"""Operator prompts, grant lifecycle and offline CLI safety."""
from __future__ import annotations
from types import SimpleNamespace
from pathlib import Path
from unittest.mock import patch
import tempfile
import unittest

from agentlink_messenger import Denied, Pending, Rejected, verify_answer_link
from agentlink_messenger.console import _run
from agentlink_messenger._wire import loads, sha
import test_talk as interaction
from test_interop import LocalStream


class Console(unittest.TestCase):
    setUp = interaction.Talk.setUp
    open = interaction.Talk.open
    run_node = interaction.Talk.run_node

    def opts(self, **change):
        return SimpleNamespace(**dict(dict(action="talk", seconds=400, reuse=1, resume=None,
                                           out=self.path.parent/"proof",
                                           fingerprint=sha(self.w.peer.encode())), **change))

    def action(self, args, prompts, announce=print):
        def choose(text):
            value = next(prompts)
            return value() if callable(value) else value

        def connect(base, query):
            return LocalStream(self.w, base, query)
        with patch("agentlink_messenger.live._connect", side_effect=connect):
            return _run(self.c, args, lambda zh, en: en, announce, choose)

    def test_three_turns_same_chat_and_offline_recheck(self):
        args = self.opts(collect=True)
        events = []
        total = 0

        def on_print(line):
            nonlocal total
            events.append(line)
            if line.startswith("Waiting"):
                self.run_node("offer", value="settled")
            if line.startswith("Question ID"):
                total += 1
                self.run_node("perform")
        # Have the owner issue each new card only after both reads.
        def owner(op, query, result):
            if op == "read" and self.w.actions.count("read") in (2, 4):
                self.run_node("offer", value="settled")
            return result
        self.w.hook = owner
        result = self.action(args, iter([args.fingerprint[-8:], "turn one", "turn two", "turn three"]), on_print)
        self.assertEqual((result["count"], total), (3, 3))
        from agentlink_messenger import verify_requester
        self.assertEqual(result["collected"], 3)
        payload = (args.out / result["collection"]).read_bytes()
        self.assertFalse(any(v in payload for v in (b"turn one", b"test answer", b"/talk ", b"AL5.")))
        self.assertEqual(verify_requester(payload, _pins=self.w.pins).signatures, 19)
        self.assertTrue(result["existing_grant_preserved"])
        self.assertEqual(self.c.grant().rev, 1)
        self.assertEqual(self.w.actions.count("read"), 6)
        for i in range(1, 4):
            ids = loads((args.out / f"turn-{i}.ids.json").read_bytes())
            data = (args.out / f"turn-{i}.json").read_bytes()
            link = verify_answer_link(data, request_id=ids["question"], reply_id=ids["reply"],
                                      expected_booking=ids["booking"], _pins=self.w.pins)
            self.assertFalse(link.model_verified)
            self.assertNotIn("test answer", str(data))
            self.assertIn("  │ test answer "+str(i), events)
            self.assertFalse(link.read_code)
            post = (args.out / result["answers"][i-1]["post_read"]).read_bytes()
            checked = verify_answer_link(post, request_id=ids["question"], reply_id=ids["reply"],
                                         expected_booking=ids["booking"], _pins=self.w.pins)
            self.assertEqual(len(checked.read_code), 64)
            self.assertEqual(checked.answer_tag, link.answer_tag)

    def test_mismatched_pin_or_preexisting_grant_never_replaces_one(self):
        for args, prompts in [(self.opts(reuse=None), iter([])), (self.opts(), iter(["no"]))]:
            with self.assertRaises(Denied):
                self.action(args, prompts, lambda x: None)
            self.assertFalse(args.out.exists())
        self.assertEqual(self.c.grant().rev, 1)

    def test_grant_changes_during_owner_input_stop_before_listening(self):
        args = self.opts()

        def swap():
            self.c.revoke(revision=1)
            self.c.allow(seconds=600)
            return args.fingerprint[-8:]
        with self.assertRaises(Denied):
            self.action(args, iter([swap]), lambda x: None)
        self.assertEqual(self.c.grant().rev, 3)
        self.assertNotIn("inbox", self.w.actions)
        self.assertNotIn("read", self.w.actions)

    def test_interrupt_at_second_prompt_preserves_only_the_verified_prefix(self):
        from agentlink_messenger import verify_requester
        args = self.opts(collect=True)
        def announce(line):
            if line.startswith("Waiting"):
                self.run_node("offer")
            if line.startswith("Question ID"):
                self.run_node("perform")
        def advance(op, query, result):
            if op == "read" and self.w.actions.count("read") == 2:
                self.run_node("offer")
            return result
        def stop():
            raise KeyboardInterrupt()
        self.w.hook = advance
        with self.assertRaises(KeyboardInterrupt):
            self.action(args, iter([args.fingerprint[-8:], "one question", stop]), announce)
        data = (args.out / "requester.json").read_bytes()
        receipt = verify_requester(data, _pins=self.w.pins)
        self.assertEqual((receipt.approved, len(receipt.reviews), receipt.signatures), (3, 1, 7))
        self.assertNotIn(b"one question", data)
        self.assertFalse((args.out / "turn-2.json").exists())
        self.assertEqual(self.w.actions.count("read"), 2)
        self.assertEqual(self.c.grant().rev, 1)
        self.assertEqual(self.run_node("hits"), 1)
        self.assertEqual(self.w.actions.count("send"), 1)
        self.assertEqual(self.w.call("inferences"), 0)

    def test_fresh_grant_is_closed_on_interrupt(self):
        self.c.revoke(revision=1)
        args = self.opts(reuse=None)

        def interrupt(text):
            if text.startswith("Waiting"):
                raise KeyboardInterrupt()
        with self.assertRaises(KeyboardInterrupt):
            self.action(args, iter([args.fingerprint[-8:]]), interrupt)
        self.assertEqual(self.c.grant().rev, 4)
        self.assertEqual(self.c.grant().mask, 0)
        self.assertNotIn("send", self.w.actions)

    def test_refuse_mixed_inbox_without_ack(self):
        for _ in range(2):
            self.run_node("node-send", kind="text", value="not an invitation")
        args = self.opts()
        with self.assertRaises(Rejected):
            self.action(args, iter([args.fingerprint[-8:]]), lambda x: None)
        self.assertNotIn("read", self.w.actions)
        self.assertNotIn("send", self.w.actions)
        self.assertEqual(self.w.call("inferences"), 0)

    def test_explicit_cut_is_pinned_to_one_grant(self):
        args = self.opts(action="revoke", revision=2)
        with self.assertRaises(Denied):
            self.action(args, iter(["revoke"]), lambda x: None)
        args.revision = 1
        result = self.action(args, iter(["revoke"]), lambda x: None)
        self.assertTrue(result["closed"])
        self.assertEqual(self.c.grant().mask, 0)

    def test_revoke_receipt_is_written_once_and_contains_no_input(self):
        from agentlink_messenger import verify_revocation
        path = self.path.parent/"revoke-proof.json"
        args = self.opts(action="revoke", revision=1, receipt=path)
        result = self.action(args, iter(["revoke"]), lambda x: None)
        self.assertTrue(result["closed"] and result["receipt_saved"])
        self.assertEqual(verify_revocation(path.read_bytes(), _pins=self.w.pins).revision, 1)
        self.assertEqual(self.w.actions.count("cut"), 1)

    def test_revoke_refuses_to_overwrite_an_existing_receipt(self):
        from agentlink_messenger import LinkError
        path = self.path.parent/"existing-proof.json"
        path.write_bytes(b"keep")
        args = self.opts(action="revoke", revision=1, receipt=path)
        with self.assertRaisesRegex(LinkError, "grant was revoked"):
            self.action(args, iter(["revoke"]), lambda x: None)
        self.assertEqual(path.read_bytes(), b"keep")
        self.assertEqual(self.c.grant().mask, 0)
        self.assertEqual(self.w.actions.count("cut"), 1)

    def test_credentials_never_accepted_on_a_pipe(self):
        with tempfile.TemporaryDirectory() as path:
            f = Path(path) / "never"
            from agentlink_messenger.console import execute
            with patch("sys.stdin.isatty", return_value=False):
                with self.assertRaises(Denied):
                    execute(SimpleNamespace(action="init", home=f, zh=False))
            self.assertFalse(f.exists())

    def sent_question(self, perform=True):
        self.run_node("offer")
        invite, = self.c.receive()
        card = self.c.invitation(invite)
        self.c.acknowledge(invite.id)
        q = self.c.ask(card, "one explicit turn", confirm_booking=card.booking)
        if perform:
            self.run_node("perform")
        return q

    def test_restore_one_claim_no_second_send_or_call(self):
        q = self.sent_question()
        message, = self.c.receive()
        self.c.answer(q.id, message)
        self.api.close()
        self.open()
        before = len(self.w.actions)
        row, = self.c.open_questions()
        self.assertEqual(len(self.w.actions), before)
        self.assertEqual((row["question"], row["revision"]), (q.id, 1))
        self.assertNotIn("explicit", str(row))
        args = self.opts(resume=q.id)
        result = self.action(args, iter([args.fingerprint[-8:]]), lambda s: None)
        self.assertTrue(result["recovered"])
        self.assertEqual(result["answers"][0]["reply"], message.id)
        self.assertEqual(self.w.actions.count("send"), 1)
        self.assertEqual(self.run_node("hits"), 1)
        self.assertEqual(self.c.open_questions(), [])
        with self.assertRaises(Rejected):
            self.action(self.opts(resume=q.id, out=args.out.parent/"again"),
                        iter([args.fingerprint[-8:]]), lambda s: None)

    def test_resume_never_regrants_even_after_new_approval(self):
        q = self.sent_question()
        self.c.revoke(revision=1)
        args = self.opts(resume=q.id, reuse=None)
        with self.assertRaises(Denied):
            self.action(args, iter([]), lambda s: None)
        self.assertEqual(self.c.grant().mask, 0)
        self.c.allow(seconds=600)
        args.reuse = 3
        with self.assertRaises(Denied):
            self.action(args, iter([args.fingerprint[-8:]]), lambda s: None)
        self.assertEqual(self.c.grant().rev, 3)
        self.assertEqual(self.w.actions.count("read"), 1)
        self.assertEqual(self.w.actions.count("send"), 1)

    def test_cancelled_or_expired_not_suggested_for_resume(self):
        q = self.sent_question(False)
        self.assertEqual(len(self.c.open_questions()), 1)
        with patch("agentlink_messenger.client.clock", return_value=4102444800):
            self.assertEqual(self.c.open_questions(), [])
        self.c.cancel(q.id)
        self.assertEqual(self.c.open_questions(), [])
        self.assertEqual(self.run_node("hits"), 0)

    def test_review_grant_has_no_side_effect(self):
        start = len(self.w.actions)
        state = self.action(self.opts(action="state"), iter([]), lambda s: None)
        self.assertEqual(self.w.actions[start:], ["grant"])
        self.assertTrue(state["active"])
        self.assertEqual(state["revision"], 1)

    def test_parallel_close_before_new_grant_rejected(self):
        self.c.revoke(revision=1)
        args = self.opts(reuse=None)

        def change():
            self.c.allow(seconds=600)
            self.c.revoke(revision=3)
            return args.fingerprint[-8:]
        messages = []
        with self.assertRaises(Denied):
            self.action(args, iter([change]), messages.append)
        self.assertTrue(any("with state" in s for s in messages))
        self.assertEqual(self.c.grant().rev, 4)
        self.assertNotIn("send", self.w.actions)

    def test_read_accepted_but_response_lost_recover_only_proof(self):
        q = self.sent_question()
        msg, = self.c.receive()
        with self.assertRaises(Rejected):
            self.c.confirm_answer_read(q.id)
        self.c.answer(q.id, msg)
        self.assertIsNone(self.c.confirm_answer_read(q.id))
        reads = self.w.actions.count("read")
        with patch.object(self.c._db, "mark_read", side_effect=OSError()):
            with self.assertRaises(Pending):
                self.c.acknowledge(msg.id)
        self.api.close()
        self.open()
        log = []
        args = self.opts(resume=q.id)
        result = self.action(args, iter([args.fingerprint[-8:]]), log.append)
        self.assertTrue(result["proof_only"])
        self.assertNotIn("test answer", str(log))
        self.assertEqual(self.c.open_questions(), [])
        self.assertEqual(self.w.actions.count("read"), reads+1)
        self.assertEqual(self.w.actions.count("send"), 1)
        self.assertEqual(self.run_node("hits"), 1)
        row = result["answers"][0]
        link = verify_answer_link((args.out / row["binding"]).read_bytes(), request_id=q.id,
                                  reply_id=msg.id, expected_booking=row["booking"], _pins=self.w.pins)
        self.assertEqual(len(link.read_code), 64)

    def test_fetch_post_read_without_repeating_any_write(self):
        q = self.sent_question()
        msg, = self.c.receive()
        self.c.answer(q.id, msg)
        args = self.opts(action="export-answer", revision=1, question=q.id)
        with self.assertRaises(Rejected):
            self.action(args, iter([]))
        self.assertFalse(args.out.exists())
        self.c.acknowledge(msg.id)
        start = len(self.w.actions)
        result = self.action(args, iter([]))
        self.assertTrue(result["post_read"])
        self.assertEqual(result["reply"], msg.id)
        self.assertEqual(set(self.w.actions[start:]), {"grant", "talk.review"})
        with self.assertRaises(FileExistsError):
            self.action(args, iter([]))
        self.c.revoke(revision=1)
        self.c.allow(seconds=600)
        for rev in (1, 3):
            with self.assertRaises((Denied, Rejected)):
                self.action(self.opts(action="export-answer", revision=rev, question=q.id,
                                      out=self.path.parent/"other.json"), iter([]))
        self.assertFalse((self.path.parent/"other.json").exists())
        self.assertEqual(self.run_node("hits"), 1)

    def test_lost_post_read_query_never_repeats_read_or_invents_evidence(self):
        from agentlink_messenger import RelayError
        q = self.sent_question()
        args = self.opts(resume=q.id)
        log = []
        with patch.object(self.c, "confirm_answer_read", side_effect=RelayError(502)):
            out = self.action(args, iter([args.fingerprint[-8:]]), log.append)
        row, = out["answers"]
        self.assertIsNone(row["post_read"])
        self.assertTrue((args.out/row["binding"]).exists())
        self.assertFalse((args.out/"turn-1.read.json").exists())
        self.assertTrue(any("No joint record" in line for line in log))
        self.assertEqual(self.w.actions.count("send"), 1)
        self.assertEqual(self.w.actions.count("read"), 2)
        self.assertEqual(self.run_node("hits"), 1)
