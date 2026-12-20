"""Timing invariants exercised without changing the actual device clock."""
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from agentlink_messenger import Denied
from agentlink_messenger import _wire


class UTC(unittest.TestCase):
    def simulate(self, wall, monotonic):
        state = SimpleNamespace()
        with patch.object(_wire, "_clock_state", state), \
                patch.object(_wire.time, "time", side_effect=wall), \
                patch.object(_wire.time, "monotonic", side_effect=monotonic), \
                patch.object(_wire.time, "sleep") as sleep:
            with _wire.ordered_utc(71):
                one = _wire.clock()
                two = _wire.clock()
                self.assertEqual((one, state.second), (71, two))
            self.assertFalse(hasattr(state, "second"))
            return two, sleep.call_count

    def test_utc_correction_waits_for_an_observed_valid_second(self):
        # A 754 ms correction during a real local grant check.
        resumed, waits = self.simulate([71.20347, 70.4498, 70.95, 71.003], [1, 1.001, 1.1, 1.12])
        self.assertEqual((resumed, waits), (71, 2))

    def test_time_may_pass_a_deadline_during_the_wait(self):
        self.assertEqual(self.simulate([71.9, 70.99, 73.1], [1, 1.01, 1.04]), (73, 1))

    def test_small_changes_in_the_same_second_do_not_delay(self):
        self.assertEqual(self.simulate([71.9, 71.1], []), (71, 0))

    def test_large_rollback_or_clock_stall_never_issues_an_earlier_timestamp(self):
        for wall, monotonic in [([71.7, 68.2], [1, 1.001]),
                                ([71.28, 70.99, 70.99], [1, 1.01, 2.3])]:
            with self.assertRaises(Denied):
                self.simulate(wall, monotonic)

    def test_wake_after_budget_aborts_even_when_utc_recovered(self):
        with self.assertRaisesRegex(Denied, "clock check window"):
            self.simulate([71.5, 70.94, 73.0], [1, 1.02, 4.6])

    def test_scoped_wait_never_fabricates_current_time_for_cleanup(self):
        state = SimpleNamespace()
        with patch.object(_wire, "_clock_state", state), patch.object(_wire.time, "time", return_value=27):
            with self.assertRaises(Denied), _wire.ordered_utc(100):
                _wire.clock()
            self.assertEqual(_wire.clock(), 27)
            self.assertFalse(hasattr(state, "second"))
