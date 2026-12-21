"""Exercise application fencing independently from the signed transport."""
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import threading
import unittest

ROOT = Path(__file__).resolve().parents[1]
EXAMPLE = ROOT / "examples" / "try_late_receipt.py"
LocalCounter = runpy.run_path(str(EXAMPLE))["LocalCounter"]


class CounterFence(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.counter = LocalCounter(Path(tmp.name) / "actuator.sqlite")

    def test_denied_by_default_and_no_duplicate_effect(self):
        self.assertEqual(self.counter.try_commit("not-approved"), (1, False))
        self.assertEqual(self.counter.try_commit("A"), (1, True))
        self.assertEqual(self.counter.try_commit("A"), (1, False))
        self.counter.close_gate()
        self.assertEqual(self.counter.try_commit("B"), (2, False))
        self.assertEqual(self.counter.effects(), ["A"])
        self.assertEqual(self.counter.attempts_since_close(), (1, 0))

    def test_workers_already_dispatched_stay_blocked_after_closure(self):
        ready = threading.Barrier(4, timeout=10)
        release = threading.Event()

        def worker(label):
            ready.wait()
            if not release.wait(10):
                raise RuntimeError("test coordination timeout")
            return self.counter.try_commit(label)

        with ThreadPoolExecutor(3) as pool:
            jobs = [pool.submit(worker, k) for k in "ABC"]
            ready.wait()
            self.counter.close_gate()
            release.set()
            self.assertEqual([job.result() for job in jobs], [(2, False)]*3)
        self.assertEqual(self.counter.effects(), [])
        self.assertEqual(self.counter.attempts_since_close(), (3, 0))

    def test_racing_duplicate_writers_and_closure_are_serialized(self):
        gate = threading.Barrier(5, timeout=10)

        def race(label):
            gate.wait()
            if label is None:
                return self.counter.close_gate()
            return self.counter.try_commit(label)

        with ThreadPoolExecutor(5) as pool:
            jobs = [pool.submit(race, k) for k in ["A"]*4+[None]]
            outcomes = [job.result() for job in jobs[:-1]]
            jobs[-1].result()
        self.assertNotIn((2, True), outcomes)
        before = [x for x in outcomes if x[0] == 1]
        self.assertEqual(before.count((1, True)), int(bool(before)))
        self.assertEqual(self.counter.effects(), ["A"] if before else [])
        self.assertEqual(self.counter.attempts_since_close(), (4-len(before), 0))


class OfflineTrace(unittest.TestCase):
    def test_late_evidence_and_regrant_have_no_effect(self):
        args = [sys.executable, *(["-I"] if sys.flags.isolated else []), "-B", str(EXAMPLE)]
        result = subprocess.run(args, stdin=subprocess.DEVNULL, capture_output=True, timeout=35)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stderr, b"")
        observed = json.loads(result.stdout)
        want = json.loads((ROOT/"examples"/"late-receipt.json").read_bytes())
        self.assertEqual(observed, want)
        events = observed["events"]
        self.assertEqual([e["seq"] for e in events], list(range(1, len(events)+1)))
        index = {e["event"]:e["seq"] for e in events}
        self.assertLess(index["counter_increment"], index["local_fence_closed"])
        self.assertLess(index["sender_revocation_observed"], index["late_evidence_verified"])
        self.assertFalse(next(e for e in events if e["event"]=="late_evidence_verified")["execution_proved"])
        self.assertEqual([(e["phase"],e["status"]) for e in events if e["event"]=="release_refused"],
                         [("revoked",403), ("regranted",403)])
        self.assertEqual(events[-1]["effects"], ["A"])
        self.assertEqual(events[-1]["after_fence"], 0)
