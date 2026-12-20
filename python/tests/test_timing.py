"""The local progress report cannot claim a receipt before the peer has read it."""
import contextlib
import io
import unittest
from unittest.mock import patch
from agentlink_messenger import Identity, Denied
from agentlink_messenger.__main__ import _run, _Progress
import test_interop as interop


class Timing(unittest.TestCase):
    setUp = interop.Interop.setUp
    pair = interop.Interop.pair
    api = interop.Interop.api
    clients = interop.Listening.clients

    def fresh(self):
        a, b = self.api(Identity("cedar", _pins=self.w.pins)), self.api(Identity("pine", _pins=self.w.pins))
        return [x.contact(y.address, expected_fingerprint=y.fingerprint, mode="checksum")
                for x, y in ((a, b), (b, a))]

    def test_live_local_progress_without_payload_or_extra_request(self):
        self.clients()
        peers = self.fresh()
        self.w.actions.clear()
        progress = _Progress(True)
        log = io.StringIO()
        with contextlib.redirect_stderr(log):
            receipts = _run(peers, realtime=True, progress=progress)
        self.assertEqual(len(self.w.actions), 45)
        self.assertEqual(len(self.w.checked), 6)
        self.assertEqual([x["phase"] for x in progress.phases],
                         ["begin", "granted", "listening", "request_sent", "request_read",
                          "result_sent", "result_read", "receipts", "closed"])
        ms = [x["elapsed_ms"] for x in progress.phases]
        self.assertEqual(ms, sorted(ms))
        self.assertIn("已关闭", log.getvalue())
        for r in receipts:
            self.assertNotIn(r.id, log.getvalue())
            self.assertNotIn(r.code, log.getvalue())
        self.assertNotIn("al38:", log.getvalue())

    def test_incomplete_round_never_reports_success(self):
        peers = self.fresh()
        progress = _Progress(False)
        with contextlib.redirect_stderr(io.StringIO()), \
                patch.object(peers[1], "reply_checksum", side_effect=Denied("stopped")):
            with self.assertRaises(Denied):
                _run(peers, progress=progress)
        phases = [x["phase"] for x in progress.phases]
        self.assertEqual(phases, ["begin", "granted", "request_sent", "request_read"])
        self.assertEqual([p.grant().mask for p in peers], [0, 0])
        self.assertEqual(self.w.actions.count("send"), 1)

    def test_closed_stderr_never_prevents_cleanup(self):
        peers = self.fresh()
        progress = _Progress(False)
        with patch("sys.stderr.write", side_effect=BrokenPipeError):
            receipts = _run(peers, progress=progress)
        self.assertTrue(all(r.client_read for r in receipts))
        self.assertEqual([p.grant().mask for p in peers], [0, 0])
        self.assertEqual(progress.phases[-1]["phase"], "closed")
