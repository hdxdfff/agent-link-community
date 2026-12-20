"""Consent, persistence and two-party checkpoint tests over the SQLite relays."""
from __future__ import annotations

import argparse
from contextlib import redirect_stderr
import io
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from agentlink_messenger import Denied, Identity, Messenger, Pending, Rejected, RelayError
from agentlink_messenger import exchange_console as terminal
from agentlink_messenger._wire import identifier, clock, loads
from agentlink_messenger.exchange_receipt import _match
from test_interop import Fixture, LocalStream


def parse(argv):
    p = argparse.ArgumentParser()
    terminal.commands(p.add_subparsers(required=True, dest="action"))
    return p.parse_args(argv)


class Sessions(unittest.TestCase):
    def setUp(self):
        self.f = Fixture()
        self.addCleanup(self.f.close)
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.ids = [Identity(home, _pins=self.f.pins) for home in ("cedar", "pine")]
        self.a, self.b = self.open(0), self.open(1)
        self.events = []

    def open(self, i, mode="checksum"):
        api = Messenger(self.ids[i], journal=self.root/str(i), _test=(self.f.pins, self.f))
        self.addCleanup(api.close)
        peer = self.ids[1-i]
        return api.contact(peer.address, expected_fingerprint=peer.fingerprint, mode=mode)

    def start(self):
        x, y = (c.checksum_exchange(revision=1) for c in (self.a, self.b))
        x.approve(role="request", expected_grant=self.a.allow(seconds=660))
        y.approve(role="result", expected_grant=self.b.allow(seconds=600))
        return x, y

    def check(self):
        self.assertEqual(self.f.actions.count("read"), 2)
        self.assertEqual(self.f.actions.count("send"), 2)
        self.assertEqual(self.f.actions.count("allow"), 2)
        self.assertEqual(self.f.call("inferences"), 0)

    def test_repeat_steps_with_new_clients_and_the_same_approved_roles(self):
        x, y = self.start()
        for i, phase in ((1, "waiting_request"), (0, "waiting_result"), (0, "waiting_result"),
                         (1, "waiting_read"), (1, "waiting_read"), (0, "observed"), (1, "observed")):
            run = self.open(i).checksum_exchange(revision=1)
            r = run.advance()
            self.assertEqual(r.phase, phase)
        a, b = x.advance().observation, y.advance().observation
        self.assertEqual((a.request_id, a.result_id, a.code), (b.request_id, b.result_id, b.code))
        p = _match(a.to_bytes(), b.to_bytes(), a.code, self.f.pins, False)
        self.assertEqual(p.signatures, 16)
        self.check()
        for v in (x._record()["nonce"], a.request_id, a.result_id):
            self.assertNotIn(v.encode(), (self.root/"0").read_bytes())

    def test_install_does_not_grant_and_a_revision_can_only_select_one_role(self):
        x, y = self.start()
        with self.assertRaises(Rejected):
            x.approve(role="result", expected_grant=x.grant)
        with self.assertRaises(Rejected):
            self.a.checksum_exchange(revision=2).advance()
        with self.assertRaises(Denied):
            self.open(0, "text").checksum_exchange(revision=1)
        c = Messenger(self.ids[0], _test=(self.f.pins, self.f))
        self.addCleanup(c.close)
        with self.assertRaises(Rejected):
            c.contact(self.ids[1].address, expected_fingerprint=self.ids[1].fingerprint,
                      mode="checksum").checksum_exchange(revision=1)
        self.assertNotIn("send", self.f.actions)
        self.assertNotIn("read", self.f.actions)
        self.assertEqual(y.role, "result")

    def test_a_replacement_grant_cannot_reopen_a_session(self):
        x, y = self.start()
        x.advance()
        self.b.revoke(revision=1)
        self.b.allow(seconds=600)
        with self.assertRaises(Denied):
            y.advance()
        self.a.revoke(revision=1)
        self.a.allow(seconds=600)
        with self.assertRaises(Denied):
            x.advance()
        self.assertNotIn("read", self.f.actions)
        self.assertEqual(self.f.actions.count("send"), 1)

    def test_response_loss_after_submission_reuses_the_same_ids(self):
        x, y = self.start()
        def fail(op, cmd, data):
            if op == "send":
                raise RelayError()
            return data
        self.f.hook = fail
        with self.assertRaises(Pending) as req:
            x.advance()
        self.assertEqual(x.advance().request_id, req.exception.message_id)
        with self.assertRaises(Pending) as res:
            y.advance()
        self.assertEqual(y.advance().result_id, res.exception.message_id)
        left = self.open(0).checksum_exchange(revision=1).advance()
        right = self.open(1).checksum_exchange(revision=1).advance()
        self.assertEqual(left.observation.code, right.observation.code)
        self.check()

    def test_mixed_inbox_does_not_issue_a_read_or_reply(self):
        x, y = self.start()
        x.advance()
        self.a.request_checksum(identifier(), key="not-the-trial")
        for run in (y, self.open(1).checksum_exchange(revision=1)):
            with self.assertRaisesRegex(Rejected, "Mixed inbox"):
                run.advance()
        self.assertEqual(self.f.actions.count("send"), 2)
        self.assertNotIn("read", self.f.actions)
        self.assertEqual(y._record()["incoming"], "")

    def test_other_work_cannot_replace_a_chosen_request(self):
        x, y = self.start()
        q = x.advance()
        with patch.object(self.b, "acknowledge_checksum", side_effect=KeyboardInterrupt), \
                self.assertRaises(KeyboardInterrupt):
            y.advance()
        with self.assertRaises((Pending, Rejected)):
            self.open(1).acknowledge(q.request_id)
        self.assertNotIn("read", self.f.actions)
        extra = self.a.request_checksum(identifier(), key="not-the-trial")
        r = self.open(1).checksum_exchange(revision=1).advance()
        self.assertEqual((r.request_id, r.phase), (q.request_id, "waiting_read"))
        self.assertFalse(self.a.status(extra.id).client_read)
        answer = x.advance()
        self.assertEqual((answer.request_id, answer.result_id), (q.request_id, r.result_id))
        self.assertEqual(y.advance().observation.request_id, q.request_id)
        self.assertFalse(self.a.status(extra.id).client_read)
        self.assertEqual(self.f.actions.count("send"), 3)
        self.assertEqual(self.f.actions.count("read"), 2)

    def test_lost_read_and_first_reconciliation_after_restart(self):
        x, y = self.start()
        x.advance()
        def fail(op, cmd, data):
            if op == "read" or (op == "contact.service.readback" and cmd["p"]["repair"]):
                raise RelayError()
            return data
        self.f.hook = fail
        with self.assertRaises(Pending):
            y.advance()
        self.assertEqual(self.f.actions.count("send"), 1)
        self.f.hook = None
        self.open(1).checksum_exchange(revision=1).advance()
        self.f.hook = fail
        with self.assertRaises(Pending):
            x.advance()
        self.f.hook = None
        a = self.open(0).checksum_exchange(revision=1).advance()
        self.assertEqual(a.observation.code, y.advance().observation.code)
        self.check()

    def test_require_owned_dedicated_short_grant_and_valid_deadline(self):
        grant = self.a.allow(seconds=3600)
        x = self.a.checksum_exchange(revision=grant.rev)
        with self.assertRaises(Rejected):
            x.approve(role="request", expected_grant=grant)
        self.a.revoke(revision=grant.rev)
        g = self.a.allow(seconds=600)
        with self.assertRaises(Rejected):
            x.approve(role="result", expected_grant=g)
        one = self.a.checksum_exchange(revision=g.rev)
        with self.assertRaises(Rejected):
            one.approve(role="text", expected_grant=g)
        one.approve(role="result", expected_grant=g)
        for wait in (True, -1, 5, 301):
            with self.assertRaises(Rejected):
                one.advance(wait=wait)
        self.assertNotIn("send", self.f.actions)

    def test_signed_listener_handles_lost_hint_with_one_bounded_catch_up(self):
        x, y = self.start()
        streams = []
        def connect(base, q):
            ws = LocalStream(self.f, base, q)
            streams.append(ws)
            normal = ws.recv
            def on_receive(timeout):
                if hasattr(ws, "saw_ready"):
                    y.advance()
                    raise TimeoutError()
                ws.saw_ready = True
                return normal(timeout)
            ws.recv = on_receive
            return ws
        with patch("agentlink_messenger.live._connect", side_effect=connect):
            left = x.advance(wait=60)
        self.assertTrue(streams[0].closed)
        self.assertEqual(left.observation.code, y.advance().observation.code)
        self.check()

    def test_declines_corrupt_approval_before_network_io(self):
        x, y = self.start()
        count = len(self.f.actions)
        x._db.db.execute("UPDATE checksum_runs SET record=zeroblob(32)")
        with self.assertRaisesRegex(Rejected, "Damaged local exchange"):
            x.advance()
        self.assertEqual(len(self.f.actions), count)

    def invoke(self, side, step, filename=None, *, grant=None, observed=None, code=None, confirmations=None):
        argv = ["exchange", step, "--home", str(self.root), "--with", "pinned", "--live"]
        if filename:
            argv += ["--out", str(self.root/filename)]
        if observed:
            argv += ["--observed", str(self.root/observed), "--code", code]
        if grant is not None:
            argv += ["--revision", str(grant)]
        if step in ("request", "result", "resume"):
            argv += ["--wait", "0"]
        args = parse(argv)
        args.fingerprint = self.ids[1-side].fingerprint
        words = ([args.fingerprint[-8:], step] if step in ("result", "request") else [step])
        seq = iter(words if confirmations is None else confirmations)
        return terminal.manage(self.open(side), args, lambda a, b: b, self.events.append, lambda _: next(seq))

    def test_real_cli_parser_consent_offline_resume_compare_and_close(self):
        b = self.invoke(1, "result", "b")
        self.assertEqual(b["phase"], "waiting_request")
        self.assertFalse((self.root/"b").exists())
        a = self.invoke(0, "request", "a")
        self.assertEqual(a["phase"], "waiting_result")
        b2 = self.invoke(1, "resume", "b", grant=b["revision"])
        self.assertEqual(b2["phase"], "waiting_read")
        a3 = self.invoke(0, "resume", "a", grant=a["revision"])
        b3 = self.invoke(1, "resume", "b", grant=b["revision"])
        self.assertEqual(a3["code"], b3["code"])
        self.assertEqual(a3["signatures"], 8)
        with self.assertRaises(Rejected):
            self.invoke(0, "close", "end-a", observed="b", code=b3["code"])
        with self.assertRaises(Rejected):
            self.invoke(1, "close", "end-b", observed="b", code="a"*64)
        self.assertNotIn("cut", self.f.actions)
        for i, prefix, other in ((0, "a", b3), (1, "b", a3)):
            z = self.invoke(i, "close", "end-"+prefix, observed=prefix, code=other["code"])
            self.assertEqual((z["closed"], z["signatures"]), (True, 10))
        p = _match((self.root/"end-b").read_bytes(), (self.root/"end-a").read_bytes(),
                   b3["code"], self.f.pins, True)
        self.assertEqual((p.signatures, p.closures), (20, 2))
        self.assertEqual(self.f.actions.count("cut"), 2)
        self.check()
        self.invoke(0, "close", "end-a2", observed="a", code=b3["code"], confirmations=[])
        self.assertEqual(self.f.actions.count("cut"), 2)
        self.a.allow(seconds=700)
        with self.assertRaises(Rejected):
            self.invoke(0, "close", "end-a3", observed="a", code=b3["code"])
        self.assertEqual(self.a.grant().rev, 3)

    def test_consent_active_grant_stop_and_fail_closed_arguments(self):
        common = ["exchange", "result", "--home", "private", "--with", "pinned", "--out", "a"]
        for tail in ([], ["--liv"], ["--live", "--model", "x"], ["--live", "--turns", "2"],
                     ["--live", "--peer", "x"], ["--live", "--token", "test"]):
            with self.assertRaises(SystemExit), redirect_stderr(io.StringIO()):
                parse(common + tail)
        for answers in (["no"], [self.ids[0].fingerprint[-8:], "no"]):
            with self.assertRaises(Denied):
                self.invoke(1, "result", "b", confirmations=answers)
        self.assertNotIn("allow", self.f.actions)
        self.invoke(1, "result", "b")
        with self.assertRaises(Denied):
            self.invoke(1, "request", "out")
        with self.assertRaises(Rejected):
            self.invoke(1, "stop", grant=2)
        self.invoke(1, "stop", grant=1)
        self.assertEqual(self.b.grant().mask, 0)
        with self.assertRaises(Rejected):
            self.invoke(1, "resume", "b", grant=1)
        self.assertNotIn("send", self.f.actions)
        self.assertNotIn("read", self.f.actions)

    def test_prune_respects_the_full_retention_period_and_other_owners(self):
        x, y = self.start()
        revision = x.grant
        before = len(self.f.actions)
        self.assertEqual(x._db.prune(revision.until+30*86400), 0)
        self.assertEqual(x.role, "request")
        self.assertEqual(x._db.prune(revision.until+30*86400+1), 1)
        with self.assertRaises(Rejected):
            x.advance()
        self.assertEqual(y.role, "result")
        self.assertEqual(len(self.f.actions), before)

    def test_bad_scope_rolls_back_pruning_the_related_operation(self):
        x, y = self.start()
        q = x.advance()
        db = x._db
        db.db.execute("UPDATE checksum_runs SET scope=?", ("0"*64,))
        with self.assertRaises(Rejected):
            db.prune(clock()+32*86400)
        self.assertEqual(db.row(self.a.address, q.request_id, "out")["id"], q.request_id)
        self.assertEqual(y.role, "result")
