"""Owner and requester over two SQLite-backed JS relays. No external calls."""
from __future__ import annotations

from dataclasses import replace
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

from agentlink_messenger import (Identity, Messenger, Handler, Denied, LinkError, Pending, Rejected,
                                 RelayError, match_conversation, verify_conversation)
from agentlink_messenger._wire import clock, dumps, loads, tag
from agentlink_messenger import service
from test_interop import Fixture, LocalStream


def bounded_answer(question):
    # An installed local agent. Check that every subsequent turn sees exactly this session.
    if question.text == "reject":
        return "/talk loop"
    if question.text == "take-time":
        import time
        time.sleep(25)
    assert question.text == "Test utterance #" + str(question.number)
    assert question.history == tuple(("Test utterance #" + str(i), "Synthetic reply #" + str(i))
                                     for i in range(1, question.number))
    return "Synthetic reply #" + str(question.number)


class ServicePair(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.dir = Path(t.name)
        self.w = Fixture()
        self.addCleanup(self.w.close)
        self.streams = []

        def open_socket(base, query):
            sock = LocalStream(self.w, base, query)
            self.streams.append(sock)
            return sock
        live = patch("agentlink_messenger.live._connect", side_effect=open_socket)
        live.start()
        self.addCleanup(live.stop)
        self.a = Identity("pine", _pins=self.w.pins)
        self.b = Identity("cedar", _pins=self.w.pins)
        self.owner = self.connect(self.a, self.b)
        self.requester = self.connect(self.b, self.a)
        self.grant = self.owner.allow(seconds=3600)
        self.remote = self.requester.allow(seconds=3600)
        self.job = self.owner.responder(key="service-test")
        self.handler = Handler(bounded_answer, revision="test-1")
        self.questions = []
        self.answers = []
        self.events = []
        self.prompts = ["Test utterance #" + str(i) for i in range(1, 4)]
        self.expected = ["Synthetic reply #" + str(i) for i in range(1, 4)]

    def connect(self, who, peer):
        m = Messenger(who, journal=self.dir/who.home, _test=(self.w.pins, self.w))
        self.addCleanup(m.close)
        return m.contact(peer.address, expected_fingerprint=peer.fingerprint)

    def question(self):
        c = self.requester
        message, = c.receive()
        inv = c.invitation(message)
        c.acknowledge(message.id)
        result = c.ask(inv, self.prompts[inv.turn-1], confirm_booking=inv.booking)
        self.assertEqual(result.state, "delivered")
        self.questions.append(result.id)

    def read(self, s):
        c = self.requester
        msg, = c.receive()
        self.assertEqual(msg.id, s.reply_id)
        self.assertEqual(self.questions[-1], s.question_id)
        answer = c.answer(s.question_id, msg)
        self.assertEqual(answer.text, self.expected[s.confirmed])
        c.acknowledge(msg.id)
        proof = c.confirm_answer_read(s.question_id)
        self.assertTrue(proof)
        self.answers.append(proof)

    def interact(self, s):
        self.events.append(s.phase)
        if s.phase == "listening":
            self.question()
        if s.phase == "submitted":
            self.read(s)

    def go(self, turns=1, *, notify=None, **kwargs):
        return self.job.run(self.handler, expected_grant=self.grant, turns=turns,
                            notify=notify or self.interact, **kwargs)

    def test_three_turns_38_signatures_and_node_verifier(self):
        self.assertEqual(self.job.capacity(turns=3).available, 16)
        result = self.go(turns=3)
        self.assertEqual(result.confirmed, 3)
        self.assertEqual(result.signatures, 26)
        self.assertEqual(self.events, ["authorized"]+["listening", "invoking", "submitted", "read"]*3)
        self.assertEqual(self.w.actions.count("agent.take"), 3)
        self.assertEqual(self.w.actions.count("agent.finish"), 3)
        self.assertGreaterEqual(self.w.actions.count("agent.check"), 9)
        self.assertEqual(self.job.capacity(turns=3).available, 13)
        self.assertEqual(self.w.call("inferences"), 0)
        owner = self.connect(self.a, self.b)
        job = owner.responder(key=self.job.status().name)
        self.assertEqual(job.status().phase, "complete")
        self.assertEqual(owner.service_runs(), [job.status()])
        data = job.export()
        self.assertEqual(verify_conversation(data, _pins=self.w.pins), result)
        checked = self.w.call("verify-talk", value=loads(data))
        self.assertEqual((checked["code"], checked["signatures"]), (result.code, 26))
        paired = match_conversation(data, self.answers, expected_code=result.code, _pins=self.w.pins)
        self.assertEqual(paired.signatures, 38)
        from agentlink_messenger import match_requester, verify_requester
        orig = loads(data)
        packet = dict(format="agent-link/requester/1", authorization=orig["plan"],
                      pairs=[dict(approval=item["approval"], review=loads(review))
                             for item, review in zip(orig["rounds"], self.answers)])
        packed = dumps(packet)
        checked = verify_requester(packed, _pins=self.w.pins)
        self.assertEqual((checked.approved, len(checked.reviews), checked.signatures), (3, 3, 19))
        self.assertEqual(checked.session, paired.session)
        self.assertEqual(match_requester(data, packed, expected_code=result.code, _pins=self.w.pins), paired)
        partial = dumps(dict(packet, pairs=packet["pairs"][:2]))
        self.assertEqual(verify_requester(partial, _pins=self.w.pins).signatures, 13)
        with self.assertRaises(Rejected):
            match_requester(data, partial, expected_code=result.code, _pins=self.w.pins)
        with self.assertRaises(Rejected):
            match_requester(data, packed, expected_code="f"*64, _pins=self.w.pins)
        for items in [[], list(reversed(packet["pairs"])), packet["pairs"][1:],
                      [packet["pairs"][0]]*3, packet["pairs"]*2]:
            with self.assertRaises(Rejected):
                verify_requester(dumps(dict(packet, pairs=items)), _pins=self.w.pins)
        for bad in [packed+b" "*32000, packed.replace(b"requester/1", b"requester/2"),
                    packed.replace(b"requester/1", b"requester/\\u0031"),
                    dumps(dict(packet, memo="not a proof")), b'{"format":"x",'+packed[1:]]:
            with self.assertRaises(Rejected):
                verify_requester(bad, _pins=self.w.pins)
        for path in ("approval", "review"):
            for field in ("query", "receipt"):
                obj = loads(packed)
                obj["pairs"][1][path][field]["p"]["at"] += 1
                with self.assertRaises(Rejected):
                    verify_requester(dumps(obj), _pins=self.w.pins)
        self.assertFalse(paired.model_verified)
        for question, answer in zip(self.prompts, self.expected):
            for raw in (data, (self.dir/self.a.home).read_bytes(), (self.dir/self.b.home).read_bytes()):
                self.assertNotIn(question.encode(), raw)
                self.assertNotIn(answer.encode(), raw)
        with self.assertRaises(Denied):
            self.go()
        self.assertEqual(self.w.actions.count("agent.reserve"), 3)

    def test_lost_submit_response_uses_one_original_status_no_resubmit(self):
        lost = []
        def cut(op, q, response):
            if op == "agent.finish":
                lost.append(loads(q["p"]["packet"])["p"]["id"])
                raise RelayError()
            return response
        self.w.hook = cut
        result = self.go()
        self.assertEqual(result.confirmed, 1)
        self.assertEqual(lost, [result.rounds[0].reply_id])
        self.assertEqual(self.w.actions.count("agent.take"), 1)
        self.assertEqual(self.w.actions.count("agent.finish"), 1)
        self.assertEqual(self.events.count("invoking"), 1)
        self.assertNotIn("agent.release", self.w.actions)

    def test_tampered_submit_reply_is_not_a_timeout_or_a_read(self):
        def corrupt(op, q, response):
            if op == "agent.finish":
                d = loads(response)
                d["p"]["at"] += 1
                return dumps(d)
            return response
        self.w.hook = corrupt
        with self.assertRaises(Rejected):
            self.go()
        self.assertEqual(self.job.status().phase, "stopped")
        self.assertEqual(self.job.status().release, "unconfirmed")
        self.assertEqual(self.job.status().confirmed, 0)
        self.assertEqual(self.w.actions.count("agent.finish"), 1)
        self.assertNotIn("submitted", self.events)

    def test_cancel_before_inference_and_stale_id_do_not_touch_other_jobs(self):
        def cancel(s):
            if s.phase == "invoking":
                other = self.connect(self.a, self.b).responder(key=s.name)
                with self.assertRaises(Rejected):
                    other.stop(confirm_id="0"*32)
                stopped = other.stop(confirm_id=s.operator_id)
                self.assertEqual(stopped.release, "confirmed")
                self.assertEqual(other.stop(confirm_id=s.operator_id), stopped)
            else:
                self.interact(s)
        with self.assertRaises(Denied):
            self.go(notify=cancel)
        self.assertEqual(self.w.actions.count("agent.take"), 1)
        self.assertNotIn("agent.finish", self.w.actions)
        self.assertEqual(self.w.actions.count("agent.release"), 1)
        self.assertEqual(self.job.status().confirmed, 0)
        self.assertEqual(self.job.capacity().busy, False)

    def test_remote_revoked_after_claim_no_worker_input_or_reply(self):
        def cut(s):
            if s.phase == "invoking":
                self.requester.revoke(revision=self.remote.rev)
            else:
                self.interact(s)
        with self.assertRaises(RelayError):
            self.go(notify=cut)
        self.assertNotIn("agent.finish", self.w.actions)
        self.assertEqual(self.job.status().phase, "stopped")
        self.assertEqual(self.job.status().release, "confirmed")

    def test_cancel_after_first_read_seals_valid_prefix(self):
        stop = threading.Event()
        def cancel(s):
            self.interact(s)
            if s.phase == "read":
                stop.set()
        # An earlier Denied (clock, grant, capacity) is not a cancellation.
        with self.assertRaisesRegex(Denied, "^The service was cancelled$"):
            self.go(turns=3, stop=stop, notify=cancel)
        self.assertTrue(stop.is_set())
        self.assertEqual(self.events.count("read"), 1)
        self.assertEqual(self.w.actions.count("agent.take"), 1)
        self.assertEqual(self.w.actions.count("agent.finish"), 1)
        self.assertEqual(self.w.actions.count("agent.reserve"), 1)
        part = self.w.call("verify-talk", value=loads(self.job.export()))
        self.assertEqual((part["state"], part["confirmed"], part["signatures"]), ("stopped", 1, 10))
        self.assertEqual(self.job.status().release, "none")

    def test_backstep_after_reservation_stops_before_cancellation_or_first_read(self):
        from agentlink_messenger import _wire
        from types import SimpleNamespace
        import time
        pending = []
        stop = threading.Event()
        def notify(state):
            self.interact(state)
            if state.phase == "read":
                stop.set()

        def after_reserve(op, query, response):
            if op == "agent.reserve":
                pending.append(_wire.clock()-1.15)
            return response

        self.w.hook = after_reserve
        timer = SimpleNamespace(time=lambda: pending.pop() if pending else time.time(),
                                monotonic=time.monotonic, sleep=time.sleep)
        with patch.object(_wire, "time", timer), self.assertRaisesRegex(Denied, "UTC moved backwards"):
            self.go(turns=3, stop=stop, notify=notify)
        self.assertFalse(stop.is_set())
        self.assertNotIn("read", self.events)
        self.assertNotIn("invoking", self.events)
        self.assertNotIn("agent.take", self.w.actions)
        self.assertNotIn("agent.finish", self.w.actions)
        self.assertEqual(self.w.actions.count("agent.reserve"), 1)
        part = self.w.call("verify-talk", value=loads(self.job.export()))
        self.assertEqual((part["state"], part["confirmed"], part["signatures"]), ("stopped", 0, 2))
        self.assertFalse(hasattr(_wire._clock_state, "second"))
        self.owner.revoke(revision=self.grant.rev)
        self.assertEqual(self.owner.grant().mask, 0)

    def test_revoke_and_regrant_forbid_new_round(self):
        def rotate(s):
            self.interact(s)
            if s.phase == "read":
                self.requester.revoke(revision=self.remote.rev)
                self.requester.allow(seconds=900)
        with self.assertRaises(LinkError):
            self.go(turns=2, notify=rotate)
        self.assertEqual(self.w.actions.count("agent.finish"), 1)
        self.assertEqual(self.job.status().confirmed, 1)
        self.assertEqual(self.events.count("listening"), 1)
        self.assertEqual(self.job.status().release, "confirmed")

    def test_handler_refusal_and_timeout_end_the_claim(self):
        for i, prompt in enumerate(("reject", "take-time")):
            self.prompts[0] = prompt
            self.handler = Handler(bounded_answer, revision="test-1", timeout=1)
            self.job = self.owner.responder(key=f"bad-{i}")
            with self.assertRaises(LinkError):
                self.go()
            self.assertEqual(self.job.status().phase, "stopped")
            self.assertEqual(self.job.status().release, "confirmed")
            self.assertFalse(self.job.capacity().busy)
        self.assertEqual(self.w.actions.count("agent.take"), 2)
        self.assertNotIn("agent.finish", self.w.actions)

    def test_no_effect_without_prior_grant_budget_or_policy(self):
        for g in (None, replace(self.grant, rev=0), replace(self.grant, mask=4),
                  replace(self.grant, until=clock()+30), replace(self.grant, rev=True)):
            with self.assertRaises(LinkError):
                self.job.run(self.handler, expected_grant=g)
        for turns in (0, 4, "2", True):
            with self.assertRaises(Rejected):
                self.go(turns=turns)
        for seconds in (179, 901, True):
            with self.assertRaises(Rejected):
                self.go(seconds=seconds)
        stop = threading.Event()
        stop.set()
        with self.assertRaises(Denied):
            self.go(stop=stop)
        cap = replace(self.job.capacity(), enough=False, available=0)
        with patch.object(self.job, "capacity", return_value=cap), self.assertRaises(Denied):
            self.go()
        with self.assertRaises(Rejected):
            self.job.run("remote-name", expected_grant=self.grant)
        self.owner.revoke(revision=self.grant.rev)
        with self.assertRaises(Denied):
            self.go()
        self.assertNotIn("agent.reserve", self.w.actions)
        self.assertNotIn("send", self.w.actions)
        self.assertEqual(self.owner.service_runs(), [])

    def test_ignore_ordinary_text_other_commands_and_forged_turns_leave_unread(self):
        unrelated = []
        def stray(s):
            if s.phase == "listening":
                token = loads(self.job._log.db.key.decrypt(self.job._log.db.db.execute(
                    "SELECT record FROM owner_runs WHERE active=1").fetchone()[0]))["opening"]["receipt"]
                from agentlink_messenger.talk import _hash
                match = "/talk " + _hash("question", s.booking, tag(token))[:16] + " "
                for i, text in enumerate(("ordinary text", "/talk fake hello", "↪ Agent · follow",
                                          match+"/talk chain", match+"↪ reply", match+"x"*481,
                                          match+"separator\u202econtrol")):
                    r = self.requester._send("text", text, f"extra-{i}")
                    unrelated.append(r.id)
            self.interact(s)
        result = self.go(notify=stray)
        self.assertEqual(self.w.actions.count("agent.take"), 1)
        self.assertEqual(result.rounds[0].request_id, self.questions[0])
        self.assertEqual(self.w.actions.count("agent.get"), len(unrelated)+1)
        for mid in unrelated:
            self.assertEqual(self.requester.status(mid).state, "delivered")

    def test_crash_after_requester_read_collects_exact_original_once(self):
        class Interrupted(Exception):
            pass

        def abrupt(s):
            self.interact(s)
            if s.phase == "submitted":
                raise Interrupted()

        # Suppress graceful cleanup to leave a crash checkpoint in the real journal.
        with patch.object(self.job, "_close"), self.assertRaises(Interrupted):
            self.go(turns=2, notify=abrupt)
        recovered = self.connect(self.a, self.b).responder(key="service-test")
        state = recovered.status()
        self.assertTrue(state.active)
        self.assertEqual(state.phase, "submitted")
        before = len(self.w.actions)
        with self.assertRaises(Rejected):
            recovered.reconcile(confirm_id="0"*32)
        final = recovered.reconcile(confirm_id=state.operator_id)
        self.assertEqual((final.phase, final.confirmed), ("stopped", 1))
        self.assertEqual(final, recovered.reconcile(confirm_id=state.operator_id))
        self.assertEqual(self.w.actions[before:], ["grant", "agent.report", "agent.receipt", "grant"])
        self.assertEqual(self.w.actions.count("agent.finish"), 1)
        self.assertEqual(self.w.call("verify-talk", value=loads(recovered.export()))["confirmed"], 1)

    def test_reconcile_never_forces_a_missing_read(self):
        class Interrupted(Exception):
            pass
        def abrupt(s):
            if s.phase == "submitted":
                raise Interrupted()
            self.interact(s)
        with patch.object(self.job, "_close"), self.assertRaises(Interrupted):
            self.go(notify=abrupt)
        recovered = self.connect(self.a, self.b).responder(key="service-test")
        state = recovered.status()
        before = len(self.w.actions)
        with self.assertRaises(RelayError):
            recovered.reconcile(confirm_id=state.operator_id)
        self.assertEqual(self.w.actions[before:], ["grant", "agent.report", "agent.receipt"])
        self.assertTrue(recovered.status().active)
        self.read(state)
        final = recovered.reconcile(confirm_id=state.operator_id)
        self.assertEqual((final.phase, final.confirmed), ("complete", 1))

    def test_original_wait_query_may_retry_claim_may_not(self):
        failed = []
        def once(op, q, response):
            if op == "agent.waiting" and not failed:
                failed.append(op)
                raise RelayError(503)
            if op == "agent.take":
                failed.append(op)
                raise RelayError(503)
            return response
        self.w.hook = once
        with self.assertRaises(RelayError):
            self.go()
        self.assertEqual(failed, ["agent.waiting", "agent.take"])
        self.assertEqual(self.w.actions.count("agent.waiting"), 2)
        self.assertNotIn("invoking", self.events)
        self.assertEqual(self.job.status().release, "confirmed")
        self.assertFalse(self.job.capacity().busy)

    def test_expire_and_cancel_while_runtime_is_busy(self):
        stop = threading.Event()
        def cancel(s):
            self.interact(s)
            if s.phase == "invoking":
                timer = threading.Timer(0.50, stop.set)
                self.addCleanup(timer.cancel)
                timer.start()
        self.prompts[0] = "take-time"
        with self.assertRaises(Denied):
            self.go(stop=stop, notify=cancel)
        self.assertNotIn("agent.finish", self.w.actions)
        self.assertEqual(self.job.status().release, "confirmed")

    def test_stale_or_forged_proof_cannot_start(self):
        for kind in ("agent.capacity", "agent.reserve", "agent.waiting", "agent.get",
                     "agent.take", "agent.check"):
            def damage(op, q, response):
                if op != kind:
                    return response
                d = loads(response)
                d["p"]["body"] += " "
                return dumps(d)
            with self.subTest(kind=kind):
                self.w.hook = damage
                self.job = self.owner.responder(key="trial-"+kind)
                with patch.object(service.execution, "invoke", side_effect=AssertionError("invocation")), \
                     self.assertRaises(Rejected):
                    self.go()
                self.assertNotIn("agent.finish", self.w.actions)
                self.assertNotIn("invoking", self.events)

    def test_post_execution_permission_check_cannot_be_skipped(self):
        def after(*args):
            # A trusted callback finished, and the remote owner withdrew meanwhile.
            self.requester.revoke(revision=self.remote.rev)
            return "discard this output"
        with patch.object(service.execution, "invoke", side_effect=after), self.assertRaises(RelayError):
            self.go()
        self.assertNotIn("agent.finish", self.w.actions)
        self.assertEqual(self.job.status().confirmed, 0)

    def test_one_signer_sixteen_reservations_exhaust_the_shared_budget(self):
        def exhaust(s):
            if s.phase == "listening":
                raise Denied("voluntary stop")
        for i in range(16):
            self.job = self.owner.responder(key=f"short-session-{i}")
            with self.assertRaises(Denied):
                self.go(notify=exhaust)
        cap = self.job.capacity()
        self.assertEqual((cap.open, cap.claims, cap.available), (0, 0, 0))
        self.assertFalse(cap.enough)
        self.assertGreater(cap.retry_at, cap.at)
        self.job = self.owner.responder(key="over-limit")
        with self.assertRaises(Denied):
            self.go()
        self.assertEqual(self.w.actions.count("agent.reserve"), 16)
        self.assertNotIn("agent.take", self.w.actions)

    def test_live_hint_speeds_wait_without_claiming_other_mail(self):
        hints = []
        def incoming(op, query, body):
            if op == "agent.waiting" and not hints:
                hints.append(op)
                self.question()
            return body
        self.w.hook = incoming

        def late(s):
            if s.phase != "listening":
                self.interact(s)

        result = self.go(notify=late)
        self.assertEqual(result.confirmed, 1)
        self.assertEqual(self.w.actions.count("agent.waiting"), 2)
        self.assertEqual(self.w.actions.count("inbox"), 4)  # Requester only.
        self.assertTrue(self.streams[0].closed)
        self.assertEqual(len(self.streams), 1)

    def test_listener_disconnect_catches_up_from_signed_slot_once(self):
        def incoming(op, query, body):
            if op == "agent.waiting" and not self.questions:
                self.streams[0].drop = True
                self.question()
            return body
        self.w.hook = incoming
        result = self.go(notify=lambda s: None if s.phase == "listening" else self.interact(s))
        self.assertEqual(result.confirmed, 1)
        self.assertEqual(self.w.actions.count("agent.waiting"), 2)
        self.assertEqual(self.w.actions.count("agent.take"), 1)
        self.assertEqual(len(self.streams), 2)
        self.assertTrue(all(s.closed for s in self.streams))

    def test_fake_hint_is_not_a_question_and_no_poll_fallback(self):
        def forged(s):
            if s.phase == "listening":
                self.streams[0].feed.append('{"event":"question"}')
        with self.assertRaises(Rejected):
            self.go(notify=forged)
        self.assertTrue(self.streams[0].closed)
        self.assertEqual(self.job.status().release, "confirmed")
        self.assertNotIn("agent.take", self.w.actions)

    def test_http_poll_only_by_explicit_choice(self):
        self.assertEqual(self.go(realtime=False).confirmed, 1)
        self.assertFalse(self.streams)

    def test_no_second_ack_when_original_owner_read_response_is_lost(self):
        reads = []
        def drop(op, q, response):
            if op == "read" and q["p"]["src"] == self.a.address:
                reads.append(q["p"]["target"])
                raise RelayError()
            return response
        self.w.hook = drop
        result = self.go()
        self.assertEqual(reads, self.questions)
        self.assertEqual(result.confirmed, 1)
        self.assertEqual(self.w.actions.count("agent.receipt"), 1)

    def test_revocation_after_owner_sent_prevents_more_work(self):
        def cut(s):
            if s.phase == "submitted":
                self.owner.revoke(revision=self.grant.rev)
            else:
                self.interact(s)
        with self.assertRaises(LinkError):
            self.go(turns=3, notify=cut)
        self.assertEqual(self.w.actions.count("agent.finish"), 1)
        self.assertEqual(self.job.status().confirmed, 0)
        self.assertEqual(self.job.status().phase, "stopped")

    def test_correction_after_claim_never_repeats_a_job(self):
        from agentlink_messenger import _wire
        import time
        from types import SimpleNamespace

        remaining, waits = [], []

        def observe(op, query, response):
            if op == "agent.take":
                remaining.append(_wire.clock() - 0.54)
            return response

        def utc():
            return remaining.pop() if remaining else time.time()

        def pause(s):
            waits.append(s)
            time.sleep(s)

        self.w.hook = observe
        timer = SimpleNamespace(time=utc, monotonic=time.monotonic, sleep=pause)
        with patch.object(_wire, "time", timer):
            result = self.go()
        self.assertGreaterEqual(len(waits), 1)
        self.assertEqual(result.confirmed, 1)
        self.assertEqual(self.w.actions.count("agent.take"), 1)
        self.assertEqual(self.w.actions.count("agent.finish"), 1)
        self.assertEqual(self.events.count("invoking"), 1)
        self.assertFalse(hasattr(_wire._clock_state, "second"))

    def test_large_rollback_after_claim_stops_before_model_and_allows_grant_revocation(self):
        from agentlink_messenger import _wire
        from types import SimpleNamespace
        import time
        remaining = []

        def observe(op, query, response):
            if op == "agent.take":
                remaining.append(_wire.clock() - 3)
            return response

        def utc():
            return remaining.pop() if remaining else time.time()

        self.w.hook = observe
        timer = SimpleNamespace(time=utc, monotonic=time.monotonic, sleep=time.sleep)
        with patch.object(_wire, "time", timer), self.assertRaisesRegex(Denied, "UTC moved backwards"):
            self.go()
        self.assertEqual(self.w.actions.count("agent.take"), 1)
        self.assertNotIn("agent.finish", self.w.actions)
        self.assertNotIn("invoking", self.events)
        self.assertFalse(hasattr(_wire._clock_state, "second"))
        self.owner.revoke(revision=self.grant.rev)
        self.assertEqual(self.owner.grant().mask, 0)

    def test_cancellation_during_clock_wait_stops_before_inference(self):
        from agentlink_messenger import _wire
        import time
        from types import SimpleNamespace
        remaining = []
        stop = threading.Event()

        def observe(op, query, response):
            if op == "agent.take":
                remaining.append(_wire.clock() - 0.4)
            return response

        self.w.hook = observe
        timer = SimpleNamespace(time=lambda: remaining.pop() if remaining else time.time(),
                                monotonic=time.monotonic, sleep=time.sleep)
        with patch.object(_wire, "time", timer), patch.object(stop, "wait", return_value=True) as pending:
            with self.assertRaisesRegex(Denied, "cancelled"):
                self.go(stop=stop)
        pending.assert_called_once()
        self.assertNotIn("invoking", self.events)
        self.assertNotIn("agent.finish", self.w.actions)
        self.assertFalse(hasattr(_wire._clock_state, "second"))

    def test_cancel_releases_before_waiting_to_stamp_the_local_proof(self):
        from agentlink_messenger import _wire
        import time
        from types import SimpleNamespace
        stop = threading.Event()
        readings, waits = [], []
        close = self.job._log.finish

        def finish():
            # The stop fence and release are durable before local UTC recovers.
            current = self.job.status()
            self.assertEqual(current.release, "confirmed")
            self.assertTrue(current.stopped)
            at = current.events[0][1]
            readings.extend([at - 0.25, at])
            return close()

        def paused(seconds):
            self.assertEqual(self.w.actions.count("agent.release"), 1)
            waits.append(seconds)

        def cancel(s):
            if s.phase == "listening":
                stop.set()

        timer = SimpleNamespace(time=lambda: readings.pop(0) if readings else time.time(),
                                monotonic=time.monotonic, sleep=paused)
        with patch.object(_wire, "time", timer), patch.object(self.job._log, "finish", finish):
            with self.assertRaisesRegex(Denied, "cancelled"):
                self.go(stop=stop, notify=cancel)
        self.assertEqual(len(waits), 1)
        self.assertEqual(readings, [])
        self.assertEqual(self.w.actions.count("agent.release"), 1)
        self.assertNotIn("agent.finish", self.w.actions)
        self.assertNotIn("agent.take", self.w.actions)
        snapshot = loads(self.job.export())
        self.assertEqual(snapshot["end"]["p"]["at"], snapshot["plan"]["p"]["at"])
        self.assertEqual(self.job.status().phase, "stopped")
        self.assertFalse(hasattr(_wire._clock_state, "second"))

    def test_unrecoverable_close_never_fabricates_end_or_repeats_release(self):
        from agentlink_messenger import _wire
        import time
        from types import SimpleNamespace
        stop = threading.Event()
        close = self.job._log.finish

        def finish():
            current = self.job.status()
            self.assertEqual(current.release, "confirmed")
            timer = SimpleNamespace(time=lambda: current.events[0][1]-2.0, monotonic=time.monotonic,
                                    sleep=lambda _: self.fail("Long rollback must stop immediately"))
            with patch.object(_wire, "time", timer):
                return close()

        def cancel(s):
            if s.phase == "listening":
                stop.set()

        with patch.object(self.job._log, "finish", finish):
            with self.assertRaisesRegex(Denied, "UTC moved backwards"):
                self.go(stop=stop, notify=cancel)
        self.assertTrue(self.job.status().stopped)
        with self.assertRaises(Rejected):
            self.job.export()
        final = self.job.stop(confirm_id=self.job.status().operator_id)
        self.assertEqual(final.phase, "stopped")
        self.assertEqual(final.confirmed, 0)
        self.assertEqual(self.w.actions.count("agent.release"), 1)
        self.assertNotIn("agent.take", self.w.actions)
        self.assertNotIn("agent.finish", self.w.actions)

    def test_clock_correction_rechecks_opening_before_any_send(self):
        mock = unittest.mock.Mock()
        with patch.object(service.time, "time", side_effect=[10.7, 10.7, 10.98, 11.1, 11.2]), \
             patch.object(service, "clock", side_effect=[10, 11]):
            service._Session._wait_open(mock, 11)
        self.assertEqual(mock._wait.call_count, 2)
        self.assertEqual(mock._live.call_count, 2)
        with patch.object(service.time, "monotonic", side_effect=[1, 6]), \
             patch.object(service.time, "time", return_value=10), self.assertRaises(Denied):
            service._Session._wait_open(mock, 11)
