"""The approved requester and owner run in isolated journals on two SQLite relays."""
from dataclasses import replace
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

from agentlink_messenger import (Denied, Handler, Identity, Messenger, Pending, Rejected, RelayError,
                                 match_requester, verify_requester)
from agentlink_messenger._wire import clock, dumps, loads
from test_interop import Fixture
from test_service import bounded_answer


class Requester(unittest.TestCase):
    def setUp(self):
        here = tempfile.TemporaryDirectory()
        self.addCleanup(here.cleanup)
        self.here = Path(here.name)
        self.w = Fixture()
        self.addCleanup(self.w.close)
        self.a = Identity("cedar", _pins=self.w.pins)
        self.b = Identity("pine", _pins=self.w.pins)
        self.requester = self.connect()
        self.owner = self.connect(reverse=True)
        self.grant = self.requester.allow(seconds=3600)
        self.host = self.owner.allow(seconds=3600)
        self.job = self.owner.responder(key="run-1")
        self.handler = Handler(bounded_answer, revision="test-1")
        self.prompts = tuple("Test utterance #"+str(i) for i in (1, 2, 3))
        self.answers = tuple("Synthetic reply #"+str(i) for i in (1, 2, 3))
        self.calls = 0

    def connect(self, reverse=False):
        me, peer = (self.b, self.a) if reverse else (self.a, self.b)
        m = Messenger(me, journal=self.here/me.home, _test=(self.w.pins, self.w))
        self.addCleanup(m.close)
        return m.contact(peer.address, expected_fingerprint=peer.fingerprint)

    def run_owner(self, notify, turns=3):
        def observed(s):
            if s.phase == "invoking":
                self.calls += 1
            if s.phase in ("listening", "submitted"):
                notify(s)
        return self.job.run(self.handler, expected_grant=self.host, turns=turns, seconds=300,
                            notify=observed, realtime=False)

    def start(self, count=3):
        message, = self.requester.receive()
        self.inv = inv = self.requester.invitation(message)
        self.session = inv.session
        self.request = self.requester.request_session(inv.session)
        self.plan = self.request.authorize(inv, questions=self.prompts[:count],
                        expected_grant=self.grant, confirm_booking=inv.booking, until=inv.until)
        self.code = self.plan.code
        return self.request

    def test_one_approval_three_turns_reopen_both_implementations(self):
        steps = []
        def respond(s):
            if not steps:
                request = self.start()
                self.assertNotIn("read", self.w.actions)
                self.assertEqual(self.plan.phase, "ready")
                self.assertEqual(self.plan.confirmed, 0)
                self.assertNotIn("Test utterance", repr(self.plan))
            else:
                request = self.connect().request_session(self.session)
            state = request.advance(confirm_code=self.code)
            steps.append(state.phase)
            self.assertEqual(state.confirmed, len(steps)//2)
            if state.confirmed:
                proof = verify_requester(request.export(), _pins=self.w.pins)
                self.assertEqual(len(proof.reviews), state.confirmed)
                self.assertEqual(proof.session, self.session)
            self.assertNotIn("Synthetic reply", repr(state))
        completed = self.run_owner(respond)
        self.assertEqual(steps, ["awaiting_reply", "awaiting_invitation"]*2 +
                         ["awaiting_reply", "complete"])
        self.assertEqual(self.calls, 3)
        self.assertEqual(self.w.actions.count("agent.finish"), 3)
        self.assertEqual(self.w.actions.count("send"), 6)
        self.assertEqual(self.w.actions.count("read"), 9)
        reopened = self.connect().request_session(self.session)
        self.assertEqual(reopened.answers(confirm_code=self.code), self.answers)
        before = self.w.actions[:]
        self.assertEqual(reopened.advance(confirm_code=self.code).phase, "complete")
        proof = reopened.export()
        self.assertNotIn(b"Test utterance", proof)
        self.assertNotIn(b"Synthetic reply", proof)
        self.assertEqual(self.w.actions, before)
        checked = match_requester(self.job.export(), proof, expected_code=completed.code, _pins=self.w.pins)
        self.assertEqual(checked.signatures, 38)
        self.assertEqual(checked.confirmed, 3)
        for file in self.here.rglob("*"):
            if file.is_file():
                payload = file.read_bytes()
                self.assertNotIn(b"Test utterance", payload)
                self.assertNotIn(b"Synthetic reply", payload)

    def test_shorter_requester_grant_survives_reopen_without_resending(self):
        self.requester.revoke(revision=self.grant.rev)
        self.grant = self.requester.allow(seconds=600)
        self.assertLess(self.grant.until, self.host.until)
        before = self.grant
        steps = []

        def device(_):
            if not steps:
                request = self.start(1)
            else:
                contact = self.connect()
                request = contact.request_session(self.session)
                self.assertEqual(request.status().question_id, steps[0].question_id)
            steps.append(request.advance(confirm_code=self.code))

        completed = self.run_owner(device, turns=1)
        self.assertEqual([s.phase for s in steps], ["awaiting_reply", "complete"])
        self.assertEqual(self.requester.grant(), before)
        self.assertEqual(self.w.actions.count("send"), 2)
        self.assertEqual(self.w.actions.count("agent.finish"), 1)
        self.assertEqual(self.calls, 1)
        packet = self.request.export()
        self.requester.revoke(revision=before.rev)
        self.owner.revoke(revision=self.host.rev)
        checked = match_requester(self.job.export(), packet, expected_code=completed.code,
                                  _pins=self.w.pins)
        self.assertEqual(checked.rounds[0].request_id, steps[0].question_id)
        self.assertEqual(checked.rounds[0].requester_revision, before.rev)
        self.assertEqual(checked.signatures, 14)

    def test_approval_requires_exact_turns_grant_scope_and_clean_inputs(self):
        def reject(s):
            message, = self.requester.receive()
            inv = self.requester.invitation(message)
            req = self.requester.request_session(inv.session)
            args = dict(questions=self.prompts, expected_grant=self.grant,
                        confirm_booking=inv.booking, until=inv.until)
            before = self.w.actions.count("send")
            for changes in [dict(questions=[]), dict(questions=self.prompts[:2]),
                            dict(questions=self.prompts+("one more",)),
                            dict(questions=("/talk bogus",)*3), dict(questions=(" private",)*3),
                            dict(questions=("password=example",)*3), dict(questions=("测"*161,)*3),
                            dict(confirm_booking="e"*64), dict(until=inv.until+1),
                            dict(until=clock()+12), dict(until=True),
                            dict(expected_grant=replace(self.grant, mask=15)),
                            dict(expected_grant=replace(self.grant, rev=self.grant.rev+1))]:
                with self.assertRaises((Rejected, Denied)):
                    req.authorize(inv, **{**args, **changes})
            for forged in [replace(inv, turn=2), replace(inv, owner_revision=inv.owner_revision+1),
                           replace(inv, message=replace(inv.message, value=inv.message.value+" "))]:
                with self.assertRaises(Rejected):
                    req.authorize(forged, **args)
            with self.assertRaises(Rejected):
                self.requester.request_session("b"*64).authorize(inv, **args)
            state = req.authorize(inv, **args)
            with self.assertRaises(Rejected):
                req.authorize(inv, **args)
            with self.assertRaises(Rejected):
                req.advance(confirm_code="0"*64)
            with self.assertRaises(Rejected):
                req.forget_text(confirm_code=state.code)
            with self.assertRaises(Rejected):
                req.export()
            self.assertEqual(before, self.w.actions.count("send"))
            self.assertNotIn("read", self.w.actions)
            req.stop(confirm_code=state.code)
            raise Denied("Test ending")
        with self.assertRaisesRegex(Denied, "Test ending"):
            self.run_owner(reject)
        self.assertEqual(self.calls, 0)

    def test_drop_after_read_and_send_reuses_original_operations(self):
        seen = {"first":False, "question":False, "answer":False}
        def lose(op, query, result):
            p = query["p"]
            if p.get("src") == self.a.address and op in ("send", "read"):
                key = "question" if op == "send" else "answer" if self.calls else "first"
                if not seen[key]:
                    seen[key] = True
                    raise RelayError()
            return result

        def respond(s):
            if s.phase == "listening":
                req = self.start(1)
                self.w.hook = lose
                with self.assertRaises(Pending):
                    req.advance(confirm_code=self.code)
                self.assertEqual(req.status().phase, "reading_invitation")
                req = self.connect().request_session(self.session)
                with self.assertRaises(Pending):
                    req.advance(confirm_code=self.code)
                self.assertEqual(req.status().phase, "sending")
                before = self.w.actions[:]
                got = self.connect().request_session(self.session).advance(confirm_code=self.code)
                self.assertEqual(got.phase, "awaiting_reply")
                self.assertEqual(got.question_id, self.requester.question_id(self.session, 1))
                self.assertEqual(before.count("send"), self.w.actions.count("send"))
            if s.phase == "submitted":
                with self.assertRaises(Pending):
                    self.request.advance(confirm_code=self.code)
                self.assertEqual(self.request.status().phase, "reading_reply")
                state = self.connect().request_session(self.session).advance(confirm_code=self.code)
                self.assertEqual(state.phase, "complete")
        self.run_owner(respond, 1)
        self.assertTrue(all(seen.values()))
        self.assertEqual(self.calls, 1)
        self.assertEqual(self.w.actions.count("read"), 3)
        self.assertEqual(self.w.actions.count("send"), 2)
        self.assertEqual(self.request.answers(confirm_code=self.code), self.answers[:1])

    def test_distinct_stop_in_other_process_fences_the_pending_question(self):
        def notify(s):
            session = self.start()
            alternate = self.connect().request_session(self.session)
            with self.assertRaises(Rejected):
                alternate.stop(confirm_code="2"*64)

            def stop(op, q, result):
                if op == "talk.review" and session.status().phase == "sending":
                    self.w.hook = None
                    self.assertEqual(alternate.stop(confirm_code=self.code).phase, "stopped")
                return result

            self.w.hook = stop
            with self.assertRaises(Denied):
                session.advance(confirm_code=self.code)
            before = self.w.actions[:]
            self.assertEqual(session.advance(confirm_code=self.code).phase, "stopped")
            self.assertEqual(before, self.w.actions)
            self.assertEqual(before.count("send"), 1)
            self.assertEqual(self.requester.pending_ids(), [])
            raise Denied("fenced")
        with self.assertRaisesRegex(Denied, "fenced"):
            self.run_owner(notify)
        self.assertEqual(self.calls, 0)

    def test_revoke_then_regrant_does_not_revive_approved_text(self):
        def notify(s):
            request = self.start()
            self.requester.revoke(revision=self.grant.rev)
            self.requester.allow(seconds=3600)
            with self.assertRaises(Denied):
                request.advance(confirm_code=self.code)
            self.assertNotIn("read", self.w.actions)
            self.assertEqual(self.w.actions.count("send"), 1)
            raise Denied("new revision")
        with self.assertRaisesRegex(Denied, "new revision"):
            self.run_owner(notify)
        self.assertEqual(self.calls, 0)

    def test_expiry_pause_instance_and_grant_isolation(self):
        def notify(s):
            req = self.start()
            stop = threading.Event()
            stop.set()
            before = self.w.actions[:]
            with self.assertRaises(Denied):
                req.advance(confirm_code=self.code, stop=stop)
            with patch("agentlink_messenger.request_session.clock", return_value=self.plan.until):
                with self.assertRaises(Denied):
                    req.advance(confirm_code=self.code)
            other = self.owner.request_session(self.session)
            with self.assertRaises(Rejected):
                other.status()
            self.assertEqual(self.w.actions, before)
            candidate = self.connect().request_session(self.session)
            self.assertEqual(candidate.status(), self.plan)
            req.stop(confirm_code=self.code)
            raise Denied("test complete")
        with self.assertRaisesRegex(Denied, "test complete"):
            self.run_owner(notify)
        self.assertEqual(self.calls, 0)

    def test_keep_prefix_only_then_erase_text_after_stopping(self):
        def notify(s):
            if s.phase == "listening":
                if self.calls:
                    end = self.request.stop(confirm_code=self.code)
                    self.assertEqual(end.confirmed, 1)
                    self.assertEqual(self.request.answers(confirm_code=self.code), self.answers[:1])
                    self.requester.revoke(revision=self.grant.rev)
                    with self.assertRaises(Denied):
                        self.request.answers(confirm_code=self.code)
                    proof = self.request.export()
                    self.assertEqual(verify_requester(proof, _pins=self.w.pins).signatures, 7)
                    self.assertTrue(self.request.forget_text(confirm_code=self.code).erased)
                    with self.assertRaises(Rejected):
                        self.request.answers(confirm_code=self.code)
                    self.assertEqual(proof, self.request.export())
                    self.assertEqual(self.request.advance(confirm_code=self.code).phase, "stopped")
                    raise Denied("closed prefix")
                self.start()
            self.request.advance(confirm_code=self.code)
        with self.assertRaisesRegex(Denied, "closed prefix"):
            self.run_owner(notify)
        self.assertEqual(self.calls, 1)
        self.assertEqual(self.w.actions.count("agent.finish"), 1)

    def test_racing_advance_cannot_start_a_second_question(self):
        def notify(s):
            if s.phase == "listening":
                request = self.start(1)
                other = self.connect().request_session(self.session)

                def interleave(op, q, response):
                    if op == "contact.readback" and request.status().phase == "ready":
                        self.w.hook = None
                        result = other.advance(confirm_code=self.code)
                        self.assertEqual(result.phase, "awaiting_reply")
                    return response

                self.w.hook = interleave
                with self.assertRaises(Denied):
                    request.advance(confirm_code=self.code)
                self.assertEqual(request.status().phase, "awaiting_reply")
            else:
                self.assertEqual(self.request.advance(confirm_code=self.code).phase, "complete")
        self.run_owner(notify, 1)
        self.assertEqual(self.calls, 1)
        self.assertEqual(self.w.actions.count("send"), 2)
        self.assertEqual(self.w.actions.count("read"), 3)

    def test_stop_after_local_allocation_preserves_slot_without_pending_send(self):
        def stop(s):
            req = self.start()
            other = self.connect().request_session(self.session)

            def revoke(op, q, response):
                if op == "grant" and q["p"]["src"] == self.a.address and self.requester.pending_ids():
                    self.w.hook = None
                    self.assertEqual(other.stop(confirm_code=self.code).phase, "stopped")
                return response

            self.w.hook = revoke
            with self.assertRaises(Denied):
                req.advance(confirm_code=self.code)
            self.assertEqual(req.status().phase, "stopped")
            self.assertTrue(self.requester.question_id(self.session, 1))
            self.assertEqual(self.requester.pending_ids(), [])
            self.assertEqual(self.w.actions.count("send"), 1)
            self.assertEqual(self.requester.open_questions(), [])
            raise Denied("after allocation")
        with self.assertRaisesRegex(Denied, "after allocation"):
            self.run_owner(stop)
        self.assertEqual(self.calls, 0)

    def test_stop_while_read_unconfirmed_never_reissues_ack(self):
        def stop(s):
            req = self.start()
            def offline(op, q, response):
                if op == "read":
                    self.w.hook = None
                    raise RelayError()
                return response
            self.w.hook = offline
            with self.assertRaises(Pending):
                req.advance(confirm_code=self.code)
            self.assertEqual(req.status().phase, "reading_invitation")
            with self.assertRaises(Denied):
                self.requester.acknowledge(self.inv.message.id)
            req.stop(confirm_code=self.code)
            self.assertEqual(req.advance(confirm_code=self.code).phase, "stopped")
            self.assertEqual(self.w.actions.count("read"), 1)
            self.assertEqual(self.w.actions.count("send"), 1)
            raise Denied("stopped before sending")
        with self.assertRaisesRegex(Denied, "stopped before sending"):
            self.run_owner(stop)
        self.assertEqual(self.calls, 0)

    def test_turn_two_cannot_follow_a_revoked_owner(self):
        def answer(s):
            if s.phase == "listening" and not self.calls:
                self.start()
            elif s.phase == "listening":
                self.owner.revoke(revision=self.host.rev)
                before = self.w.actions[:]
                with self.assertRaises((Denied, Rejected, RelayError)):
                    self.request.advance(confirm_code=self.code)
                self.assertEqual(before.count("read"), self.w.actions.count("read"))
                self.assertEqual(before.count("send"), self.w.actions.count("send"))
                raise Denied("owner revoked")
            self.request.advance(confirm_code=self.code)
        with self.assertRaisesRegex(Denied, "owner revoked"):
            self.run_owner(answer)
        self.assertEqual(self.calls, 1)

    def test_foreground_budget_pauses_then_recovers_with_one_check_in_each_process(self):
        phases = []
        def respond(s):
            if not phases:
                self.start(1)
            req = self.connect().request_session(self.session)
            state = req.run(confirm_code=self.code, realtime=False, checks=1,
                            notify=lambda row: phases.append(row.phase))
            self.assertEqual(state.phase, phases[-1])
            if s.phase == "listening":
                self.assertEqual(state.phase, "awaiting_reply")
                self.assertEqual(state.confirmed, 0)
        self.run_owner(respond, 1)
        self.assertEqual(phases, ["awaiting_reply", "complete"])
        self.assertEqual(self.calls, 1)
        self.assertEqual(self.w.actions.count("send"), 2)
        self.assertEqual(self.w.actions.count("read"), 3)
        self.assertEqual(self.request.run(confirm_code=self.code).phase, "complete")
        db = self.requester._db
        self.assertEqual(db.prune(clock()+86400), 0)
        self.assertGreater(db.prune(clock()+32*86400), 0)
        with self.assertRaises(Rejected):
            self.request.status()

    def test_local_deadline_and_stop_token_do_not_start_a_socket_or_send(self):
        def step(s):
            req = self.start()
            before = self.w.actions[:]
            for budget in [0, True, 33]:
                with self.assertRaises(Rejected):
                    req.run(confirm_code=self.code, checks=budget)
            with patch("agentlink_messenger.request_session._Deadline.is_set", return_value=True):
                with self.assertRaises(Denied):
                    req.run(confirm_code=self.code)
            self.assertEqual(self.w.actions, before)
            req.stop(confirm_code=self.code)
            raise Denied("local deadline")
        with self.assertRaisesRegex(Denied, "local deadline"):
            self.run_owner(step)
        self.assertEqual(self.calls, 0)

    def test_two_independent_foreground_loops_use_signed_hints(self):
        self.linked()

    def test_missing_final_hint_rechecks_the_durable_inbox(self):
        self.linked(silence_last=True)

    def linked(self, *, silence_last=False):
        from concurrent.futures import ThreadPoolExecutor
        from test_interop import LocalStream
        import time
        self.w.call('steady-test-relay')
        # The only shared path is the fixture's line-delimited transport.
        # There is no callback from either client into its peer.
        lock = threading.RLock()
        stop = threading.Event()
        call = self.w.call
        observed = []
        hints = []

        def serial(*args, **kwargs):
            with lock:
                return call(*args, **kwargs)

        class TimedStream(LocalStream):
            def recv(self, timeout):
                try:
                    raw = super().recv(timeout)
                except TimeoutError:
                    time.sleep(min(timeout, 0.025))
                    raise
                frame = loads(raw)
                hints.append(frame["p"]["kind"])
                if silence_last and self.requester and frame["p"]["kind"] == "listen.hint" and frame["p"]["seq"] == 5:
                    hints.append("dropped")
                    raise TimeoutError()
                return raw

        def open_socket(base, q):
            stream = TimedStream(self.w, base, q)
            stream.requester = q["p"]["src"] == self.a.address
            return stream

        def serve():
            with Messenger(self.b, journal=self.here/self.b.home, _test=(self.w.pins, self.w)) as b:
                peer = b.contact(self.a.address, expected_fingerprint=self.a.fingerprint)
                runner = peer.responder(key="independent")
                done = runner.run(self.handler, expected_grant=self.host, turns=3,
                                  seconds=300, stop=stop, realtime=True)
                return done.code, runner.export()

        with patch.object(self.w, "call", serial), \
                patch("agentlink_messenger.live._connect", side_effect=open_socket), \
                ThreadPoolExecutor(max_workers=1) as executor:
            with self.requester.listen(seconds=60, expected_grant=self.grant) as stream:
                producer = executor.submit(serve)
                try:
                    timeout = time.monotonic()+30
                    while not (batch := stream.receive(timeout=0.2)):
                        if producer.done():
                            producer.result()
                            self.fail("Responder ended before the first turn")
                        self.assertLess(time.monotonic(), timeout)
                    msg, = batch
                    inv = self.requester.invitation(msg)
                except BaseException:
                    stop.set()
                    raise
            try:
                active = self.requester.request_session(inv.session)
                state = active.authorize(inv, questions=self.prompts, expected_grant=self.grant,
                                         confirm_booking=inv.booking, until=min(inv.until,clock()+90))
                complete = active.run(confirm_code=state.code, checks=5 if silence_last else 16, stop=stop,
                                      notify=lambda x: observed.append(x.phase))
                self.assertEqual(complete.phase, "complete")
                self.assertEqual(len(observed), 6)
                self.assertEqual(active.answers(confirm_code=state.code), self.answers)
                code, owner = producer.result(timeout=20)
                result = match_requester(owner, active.export(), expected_code=code, _pins=self.w.pins)
                self.assertEqual(result.signatures, 38)
            finally:
                stop.set()
        self.assertEqual(hints.count("dropped"), int(silence_last))
        self.assertGreaterEqual(hints.count("listen.ready"), 3)
        self.assertGreaterEqual(hints.count("listen.hint"), 1)
        self.assertEqual(self.w.actions.count("agent.finish"), 3)
        self.assertEqual(self.w.actions.count("send"), 6)
        self.assertEqual(self.w.actions.count("read"), 9)

    def test_only_selected_contact_can_reopen_after_an_interruption(self):
        def notify(s):
            req = self.start()
            messages = self.connect().request_sessions()
            self.assertEqual(messages, [self.plan])
            self.assertNotIn("utterance", repr(messages))
            stranger = Identity("pine", _pins=self.w.pins)
            another = self.requester._client.contact(stranger.address, expected_fingerprint=stranger.fingerprint)
            self.assertEqual(another.request_sessions(), [])
            with self.assertRaises(Rejected):
                another.request_session(self.session).stop(confirm_code=self.code)
            db = self.requester._db
            corrupt = bytearray(db.db.execute("SELECT record FROM request_runs").fetchone()[0])
            corrupt[-1] ^= 1
            db.db.execute("UPDATE request_runs SET record=?", (bytes(corrupt),))
            before = self.w.actions[:]
            with self.assertRaises(Rejected):
                self.requester.request_sessions()
            with self.assertRaises(Rejected):
                req.advance(confirm_code=self.code)
            self.assertEqual(self.w.actions, before)
            raise Denied("damaged")
        with self.assertRaisesRegex(Denied, "damaged"):
            self.run_owner(notify)
        self.assertEqual(self.calls, 0)

    def test_later_revocation_withholds_cleartext_even_after_completion(self):
        def notify(s):
            if not self.calls:
                self.start(1)
            self.request.advance(confirm_code=self.code)
        self.run_owner(notify, 1)
        before = self.request.export()
        self.assertEqual(self.request.answers(confirm_code=self.code), self.answers[:1])
        with patch("agentlink_messenger.request_session.clock", return_value=self.plan.until):
            with self.assertRaises(Denied):
                self.request.answers(confirm_code=self.code)
        self.owner.revoke(revision=self.host.rev)
        with self.assertRaises((Denied, RelayError)):
            self.request.answers(confirm_code=self.code)
        self.assertEqual(self.request.export(), before)
        self.assertTrue(self.request.forget_text(confirm_code=self.code).erased)

    def test_cli_start_resume_list_answers_proof_and_forget(self):
        from types import SimpleNamespace
        from agentlink_messenger.request_console import manage
        uid = []
        prompts = []
        def command(step, *words, **overrides):
            args = dict(step=step, live=step in ("start","resume","answers"),
                        reuse=self.grant.rev if step=="start" else None,
                        session=None if step in ("start", "list") else uid[0],
                        out=None, checks=1 if step in ("start","resume") else None,
                        poll=step in ("start","resume"), wait=None)
            args.update(overrides)
            script = iter(words)
            return manage(self.connect(), SimpleNamespace(**args), lambda zh,en: zh,
                          prompts.append, lambda _: next(script))

        def notify(s):
            if s.phase == "listening":
                with self.assertRaises(Denied):
                    command("start", self.prompts[0], "no")
                self.assertNotIn("read", self.w.actions)
                self.assertEqual(command("list")["plans"], [])
                plan = command("start", self.prompts[0], "approve")["plan"]
                uid.append(plan["session"])
                self.assertEqual(plan["phase"], "awaiting_reply")
            else:
                self.assertEqual(command("resume", "resume")["plan"]["confirmed"], 1)
        self.run_owner(notify, 1)
        self.assertEqual(command("answers")["answers"], self.answers[:1])
        before = self.w.actions[:]
        self.assertEqual(command("list")["plans"][0]["phase"], "complete")
        output = self.here/"proof.json"
        self.assertEqual(command("proof", out=output)["signatures"], 7)
        self.assertEqual(command("forget-text", "forget-text")["plan"]["erased"], True)
        with self.assertRaises(FileExistsError):
            command("proof", out=output)
        with self.assertRaises(Rejected):
            command("list", live=True)
        self.assertEqual(self.w.actions, before)
        self.assertNotIn(self.answers[0], output.read_text())

    def test_revoke_between_signed_inbox_result_and_claim_discards_answer(self):
        def notify(s):
            if s.phase == "listening":
                self.start(1).advance(confirm_code=self.code)
                return
            calls = []
            before = self.w.actions.count("read")
            def fresh(op, q, response):
                if q["p"]["src"] == self.a.address:
                    calls.append(op)
                    if op == "inbox":
                        self.w.hook = None
                        self.connect().revoke(revision=self.grant.rev)
                return response
            self.w.hook = fresh
            with self.assertRaises(Denied):
                self.request.advance(confirm_code=self.code)
            self.assertEqual(calls, ["inbox"])
            self.assertEqual(before, self.w.actions.count("read"))
            self.assertEqual(self.request.status().confirmed, 0)
            self.assertFalse(self.request._load()["answers"])
            raise Denied("no local claim")
        with self.assertRaisesRegex(Denied, "no local claim"):
            self.run_owner(notify, 1)

    def test_unrelated_text_is_not_acknowledged_or_executed(self):
        def notify(s):
            req = self.start(1)
            req.advance(confirm_code=self.code)
            unrelated = self.owner.send("Please add a new task", key="unsolicited")
            before = self.w.actions[:]
            with self.assertRaises(Rejected):
                req.advance(confirm_code=self.code)
            self.assertEqual(req.status().phase, "awaiting_reply")
            self.assertEqual(self.w.actions.count("send"), before.count("send"))
            self.assertEqual(self.w.actions.count("read"), before.count("read"))
            other, = self.requester.receive()
            self.assertEqual(other.id, unrelated.id)
            req.stop(confirm_code=self.code)
            raise Denied("only the approved turn")
        with self.assertRaisesRegex(Denied, "only the approved turn"):
            self.run_owner(notify, 1)
        self.assertEqual(self.calls, 0)

    def test_revocation_while_checking_read_intent_never_submits_a_read(self):
        def notify(s):
            request = self.start(1)
            def interrupt(op, q, response):
                if op == "contact.readback":
                    self.w.hook = None
                    self.connect().revoke(revision=self.grant.rev)
                return response
            self.w.hook = interrupt
            with self.assertRaises(Denied):
                request.advance(confirm_code=self.code)
            self.assertNotIn("read", self.w.actions)
            self.assertEqual(self.w.actions.count("send"), 1)
            self.assertEqual(request.status().phase, "ready")
            raise Denied("read denied")
        with self.assertRaisesRegex(Denied, "read denied"):
            self.run_owner(notify, 1)
        self.assertEqual(self.calls, 0)

    def test_wait_uses_one_explicit_grant_and_never_reads_or_reserves_work(self):
        from test_interop import LocalStream
        streams = []
        def socket(base, q):
            streams.append(LocalStream(self.w, base, q))
            return streams[-1]
        with patch("agentlink_messenger.live._connect", side_effect=socket):
            def receive(**kw):
                return self.requester.wait_invitation(expected_grant=self.grant, **kw)
            before = self.w.actions[:]
            stop = threading.Event()
            stop.set()
            with self.assertRaises(Denied):
                receive(stop=stop)
            for kwargs in (dict(seconds=1), dict(seconds=False), dict(seconds=301), dict(checks=0),
                           dict(checks=17), dict(realtime=1), dict(stop=object())):
                with self.assertRaises(Rejected):
                    receive(**kwargs)
            self.assertEqual(self.w.actions, before)
            self.assertIsNone(receive(seconds=0))
            self.assertIsNone(receive(seconds=20, realtime=False, checks=1))
            self.assertFalse(streams)
            self.assertIsNone(receive(seconds=10, checks=1))
            self.assertEqual(len(streams), 1)
            self.assertTrue(streams[-1].closed)
            def waiting(s):
                inv = receive(seconds=30)
                self.assertEqual(receive(seconds=0), inv)
                self.assertTrue(streams[-1].closed)
                self.assertEqual(inv.turn, 1)
                self.assertEqual(self.requester.request_sessions(), [])
                self.assertNotIn("read", self.w.actions)
                self.assertEqual(self.w.actions.count("send"), 1)
                raise Denied("no work")
            with self.assertRaisesRegex(Denied, "no work"):
                self.run_owner(waiting, 1)
            self.assertEqual(self.calls, 0)

    def test_first_wait_leaves_an_unexpected_message_available(self):
        item = self.owner.send("This is ordinary mail", key="a-letter")
        with self.assertRaises(Rejected):
            self.requester.wait_invitation(expected_grant=self.grant, seconds=0)
        self.assertFalse(self.requester.request_sessions())
        self.assertNotIn("read", self.w.actions)
        got, = self.requester.receive()
        self.assertEqual(item.id, got.id)

    def test_first_wait_denies_replacement_and_honors_stop_before_claim(self):
        def waiting(s):
            stopped = threading.Event()
            def cancel(op, q, reply):
                if op == "inbox":
                    stopped.set()
                return reply
            self.w.hook = cancel
            with self.assertRaises(Denied):
                self.requester.wait_invitation(expected_grant=self.grant, seconds=0, stop=stopped)
            self.w.hook = None
            msg, = self.requester.receive()
            self.assertEqual(self.requester.invitation(msg).turn, 1)
            self.requester.revoke(revision=self.grant.rev)
            self.requester.allow(seconds=3600)
            with self.assertRaises(Denied):
                self.requester.wait_invitation(expected_grant=self.grant, seconds=0)
            self.assertNotIn("read", self.w.actions)
            raise Denied("first fetch stopped")
        with self.assertRaisesRegex(Denied, "first fetch stopped"):
            self.run_owner(waiting, 1)
        self.assertEqual(self.calls, 0)

    def test_plan_guide_examples_parse_without_opening_a_vault(self):
        import argparse
        import re
        import shlex
        from agentlink_messenger.console import add_commands
        from agentlink_messenger.request_console import validate
        text = (Path(__file__).resolve().parents[1]/"PLAN.md").read_text(encoding="utf-8")
        parser = argparse.ArgumentParser(allow_abbrev=False)
        add_commands(parser.add_subparsers(dest="action", required=True))
        seen = set()
        for command in re.findall(r"^python -m agentlink_messenger (.+)$", text, flags=re.M):
            argv = ["1"*64 if c in ("SESSION","OWNER_CODE") else c for c in shlex.split(command)]
            args = parser.parse_args(argv)
            if args.action == "plan":
                validate(args)
                seen.add(args.step)
        self.assertEqual(seen, {"start","list","answers","proof","resume","stop","forget-text"})
        for program in re.findall(r"~~~python\n(.*?)\n~~~", text, flags=re.S):
            compile(program, "<guide>", "exec")
