"""A local clock discontinuity cannot advance a pending inference claim."""
from types import SimpleNamespace
import time
import unittest
from unittest.mock import patch

from agentlink_messenger import Denied, _wire
import test_service as peers


class BeforeClaim(unittest.TestCase):
    setUp = peers.ServicePair.setUp
    connect = peers.ServicePair.connect
    interact = peers.ServicePair.interact
    question = peers.ServicePair.question
    read = peers.ServicePair.read
    go = peers.ServicePair.go

    def test_rollback_with_prepared_claim_stops_before_submission(self):
        pending, injected = [], []
        advance = self.job._log.advance

        def durable(phase, **fields):
            status = advance(phase, **fields)
            if phase == "claiming":
                self.assertNotIn("agent.take", self.w.actions)
                pending.append(_wire.clock()-3)
            return status

        def utc():
            if pending:
                injected.append(True)
                return pending.pop()
            return time.time()

        timer = SimpleNamespace(time=utc, monotonic=time.monotonic, sleep=time.sleep)
        with patch.object(_wire, "time", timer), patch.object(self.job._log, "advance", durable):
            with self.assertRaisesRegex(Denied, "UTC moved backwards"):
                self.go()
        self.assertEqual(injected, [True])
        self.assertFalse(hasattr(_wire._clock_state, "second"))
        self.assertNotIn("agent.take", self.w.actions)
        self.assertNotIn("invoking", self.events)
        self.assertNotIn("agent.finish", self.w.actions)
        self.assertEqual(self.w.actions.count("agent.release"), 1)
        self.assertEqual(self.job.status().phase, "stopped")
        self.assertEqual(self.job.status().confirmed, 0)
        self.assertEqual(self.owner.revoke(revision=self.grant.rev).mask, 0)
