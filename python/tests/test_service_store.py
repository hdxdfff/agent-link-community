"""Only one owner run, even when two independent processes start together."""
from __future__ import annotations

import multiprocessing
import os
from pathlib import Path
import secrets
import tempfile
import unittest

from agentlink_messenger import Identity, Grant, Messenger, Denied, Rejected
from agentlink_messenger._wire import clock, sha, loads
from agentlink_messenger._owner_store import RunLog


def start(log, turns=2):
    grant = Grant(2, clock()+1000, 1)
    plan = log.me._command(log.c.address, "talk.authorize", rev=grant.rev, until=clock()+400,
                           turns=turns, policy=sha(b"local application"))
    return log.start(plan, grant)


def open_race(path, password, peer, name, gate, connection):
    with connection, Messenger(Identity.load(path/"identity", password), journal=path/"journal") as api:
        log = RunLog(api.contact(peer, expected_fingerprint=sha(peer.encode())), name)
        connection.send("ready")
        assert gate.wait(10)
        try:
            start(log)
        except Denied:
            connection.send("blocked")
        else:
            connection.send("claimed")
            # Simulate a power loss after the SQLite commit, without a context-manager exit.
            os._exit(73)


class OwnerJournal(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.path = Path(t.name)
        self.identity = Identity("summit")
        self.friend = Identity("link")
        self.m = Messenger(self.identity, journal=self.path/"journal")
        self.addCleanup(self.m.close)
        self.c = self.m.contact(self.friend.address, expected_fingerprint=self.friend.fingerprint)

    def test_two_processes_and_crash_leave_one_permanent_intent(self):
        ctx = multiprocessing.get_context("spawn")
        gate = ctx.Event()
        password = secrets.token_urlsafe(32)
        self.identity.save(self.path/"identity", password)
        actors = []
        for name in ("one", "two"):
            reader, writer = ctx.Pipe(False)
            self.addCleanup(reader.close)
            proc = ctx.Process(target=open_race, args=(self.path, password, self.c.address, name, gate, writer))
            proc.start()
            writer.close()
            actors.append((reader, proc))
        try:
            for reader, _ in actors:
                self.assertTrue(reader.poll(15))
                self.assertEqual(reader.recv(), "ready")
            gate.set()
            results = []
            for reader, proc in actors:
                self.assertTrue(reader.poll(15))
                results.append(reader.recv())
                proc.join(5)
                self.assertEqual(proc.exitcode, 73 if results[-1] == "claimed" else 0)
            self.assertCountEqual(results, ["claimed", "blocked"])
        finally:
            gate.set()
            for _, proc in actors:
                if proc.is_alive():
                    proc.terminate()
                    proc.join(5)
                proc.close()
        state, = RunLog.list(self.c)
        self.assertTrue(state.active)
        self.assertEqual(state.phase, "authorized")
        with self.assertRaises(Denied):
            start(RunLog(self.c, "three"))
        self.assertEqual(self.c._db.prune(clock()+40*86400), 0)
        stale = RunLog(self.c, state.name)
        with self.assertRaises(Rejected):
            stale.export()
        with self.assertRaises(Rejected):
            stale.cancel("f"*32)
        stale.cancel(state.operator_id)
        with self.assertRaises(Denied):
            stale.guard()
        self.assertEqual(stale.finish().phase, "stopped")
        self.assertEqual(loads(stale.export())["end"]["p"]["count"], 0)
        with self.assertRaises(Denied):
            start(RunLog(self.c, state.name))
        self.assertTrue(start(RunLog(self.c, "three")).active)
        self.assertEqual(self.c._db.prune(clock()+40*86400), 1)

    def test_private_keyed_name_contact_scope_and_corruption(self):
        name = "opaque-research-run-151"
        rec = RunLog(self.c, name)
        info = start(rec)
        self.assertNotIn(name.encode(), (self.path/"journal").read_bytes())
        self.assertNotIn(info.operator_id.encode(), (self.path/"journal").read_bytes())
        peer = Identity("link")
        other = self.m.contact(peer.address, expected_fingerprint=peer.fingerprint)
        self.assertEqual(RunLog.list(other), [])
        with self.assertRaises(Rejected):
            RunLog(other, name).state()
        with self.assertRaises(Denied):
            start(RunLog(other, name))
        self.c._db.db.execute("UPDATE owner_runs SET record=randomblob(260)")
        with self.assertRaises(Rejected):
            rec.state()
        with self.assertRaises(Rejected):
            RunLog.list(self.c)

    def test_no_volatile_grant_or_out_of_order_checkpoint(self):
        with Messenger(self.identity) as m, self.assertRaises(Rejected):
            RunLog(m.contact(self.c.address, expected_fingerprint=self.friend.fingerprint), "test")
        for key in ("", None, ".", " new ", "file/path", "-cmd", "a"*65):
            with self.assertRaises(Rejected):
                RunLog(self.c, key)
        log = RunLog(self.c, "owner")
        first = start(log)
        with self.assertRaises(Rejected):
            log.advance("invoking")
        second = RunLog(self.c, "owner")
        with self.assertRaises(Rejected):
            second.advance("reserving")
        self.assertEqual(log.state(), first)
        second.cancel(first.operator_id)
        with self.assertRaises(Denied):
            log.advance("reserving")
        self.assertEqual(second.finish(), log.finish())
        self.assertEqual([e[0] for e in log.state().events], ["authorized", "stop", "stopped"])
