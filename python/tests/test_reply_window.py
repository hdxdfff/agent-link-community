"""Offline planning against a local encrypted journal and the real SQLite relay fixture."""

from __future__ import annotations

import json
import unittest
from contextlib import redirect_stdout
from io import StringIO
from unittest.mock import patch

import test_interop as interop

from agentlink_messenger import Denied, Identity, Pending, Rejected, RelayError
from agentlink_messenger.__main__ import main
from agentlink_messenger._wire import sha
from agentlink_messenger.reply_window import describe


class Schedule(unittest.TestCase):
    def setUp(self):
        self.start = 1800000000
        self.row = {
            "checked": self.start + 1,
            "at": self.start - 2,
            "delivered_at": self.start,
            "waiting": False,
            "cancellation": False,
            "state": "delivered",
            "until": self.start + 72000,
            "expires": self.start + 60000,
        }

    def plan(self, elapsed, **update):
        result = describe(self.row | update, 10800, 14400, 43200, self.start + elapsed)
        self.assertFalse(result.auto_resend)
        self.assertFalse(result.application_completion_checked)
        self.assertFalse(result.inference_confirmed)
        self.assertFalse(result.live_permission_checked)
        return result

    def test_exact_boundaries_and_read(self):
        for elapsed, phase in (
            (-1, "clock-uncertain"),
            (1800, "awaiting-estimated-wake"),
            (10799, "awaiting-estimated-wake"),
            (10800, "awaiting-reply"),
            (14399, "awaiting-reply"),
            (14400, "within-extended-estimate"),
            (43199, "within-extended-estimate"),
            (43200, "check-original-id"),
            (59999, "check-original-id"),
            (60000, "window-ended"),
        ):
            with self.subTest(elapsed=elapsed):
                self.assertEqual(self.plan(elapsed).phase, phase)
        early = self.plan(600, state="read", read_at=self.start + 5)
        self.assertIsNone(early.estimated_wake_by)
        self.assertEqual(early.phase, "awaiting-reply")
        self.assertEqual(early.latest_reply_by, self.start + 43200)

    def test_shorter_permission_does_not_move_the_estimate(self):
        early = self.plan(4, talk={"until": self.start + 100})
        self.assertTrue(early.estimate_outlasts_window)
        self.assertEqual(early.window_ends_at, self.start + 100)
        self.assertEqual(early.usual_reply_by, self.start + 14400)
        for key in ("until", "expires"):
            self.assertEqual(self.plan(100, **{key: self.start + 100}).phase, "window-ended")
        self.assertEqual(self.plan(100, talk={"until": self.start + 100}).phase, "window-ended")

    def test_no_guess_when_delivery_time_is_unavailable(self):
        legacy = self.row.copy()
        legacy.pop("delivered_at")
        for s in ("read", "delivered"):
            result = describe(legacy | {"state": s}, 90, 90, 90, self.start + 100)
            self.assertEqual(result.phase, "delivery-time-unknown")
            self.assertIsNone(result.latest_reply_by)
        self.assertEqual(self.plan(4, state="queued", delivered_at=None).phase, "awaiting-delivery")
        self.assertEqual(self.plan(4, checked=self.start + 5).phase, "clock-uncertain")

    def test_stopped_and_cancelled(self):
        for state in ["revoked", "expired", "cancelled", "refused", "failed"]:
            w = self.plan(50000, state=state)
            self.assertEqual(w.phase, "closed")
            self.assertIsNone(w.estimated_wake_by)
        self.assertEqual(self.plan(2, waiting=True, cancellation=True).phase, "check-cancellation")
        self.assertEqual(self.plan(60000, waiting=True, cancellation=True).phase, "window-ended")
        self.assertEqual(self.plan(2, retired=True).phase, "retired-unknown")

    def test_bad_estimates(self):
        for vals in [
            (True, 1, 2),
            (0, 1, 2),
            (-1, 4, 5),
            (2, 1, 2),
            (1, 3, 2),
            (1, 2, 86401),
            (1, 2, 3.0),
            (1, "2", 3),
            (1, 2, True),
        ]:
            with self.subTest(values=vals), self.assertRaises(Rejected):
                describe(self.row, *vals, self.start)


class JournalWindow(unittest.TestCase):
    setUp = interop.Interop.setUp
    api = interop.Interop.api
    pair = interop.Interop.pair
    node = interop.Interop.node

    def inspect(self, contact, mid):
        before = list(self.w.actions)
        report = contact.reply_window(mid, cadence=300, usual=600, latest=1200)
        self.assertEqual(before, self.w.actions)
        self.assertFalse(report.auto_resend)
        self.assertNotIn(mid, repr(report))
        self.assertNotIn(contact.address, repr(report))
        self.assertNotIn("private words", repr(report))
        return report

    def test_real_delivery_later_read_restart_and_duplicate_lookup(self):
        api, c = self.node()
        msg = c.send("private words", key="order-one")
        first = self.inspect(c, msg.id)
        self.assertEqual(first.last_transport, "delivered")
        self.assertEqual(first.delivered_at, msg.delivered_at)
        self.assertEqual(first.latest_reply_by, msg.delivered_at + 1200)
        self.w.call("node-inbox", peer=api.address)
        self.w.call("node-read", peer=api.address, id=msg.id)
        receipt = c.status(msg.id)
        self.assertEqual(receipt.state, "read")
        api.close()
        other = self.api(self.a, self.path)
        reopened = other.contact(self.w.peer, expected_fingerprint=sha(self.w.peer.encode()))
        self.assertEqual(reopened.lookup("order-one"), msg.id)
        result = self.inspect(reopened, msg.id)
        self.assertEqual(result.delivered_at, first.delivered_at)
        self.assertEqual(result.latest_reply_by, first.latest_reply_by)
        self.assertEqual(result.client_read_at, receipt.read_at)
        self.assertIsNone(result.estimated_wake_by)
        self.assertFalse(result.application_completion_checked)
        self.assertEqual(self.w.actions.count("send"), 1)

    def test_pending_unknown_then_read_only_status(self):
        _api, c = self.node()

        def lose(op, q, r):
            if op == "send":
                raise RelayError()
            return r

        self.w.hook = lose
        with self.assertRaises(Pending) as e:
            c.send("lost-response", key="same")
        mid = e.exception.message_id
        self.w.hook = None
        self.assertEqual(self.inspect(c, mid).phase, "submission-unknown")
        self.assertEqual(c.lookup("same"), mid)
        c.status(mid)
        self.assertEqual(self.inspect(c, mid).last_transport, "delivered")
        self.assertEqual(self.w.actions.count("send"), 1)

    def test_no_leak_across_contacts_modes_or_directions(self):
        a, b = self.pair(path=self.path)
        msg = a.send("only for b", key="s")
        other = self.api(self.a, self.path)
        peer = Identity("pine", _pins=self.w.pins)
        c = other.contact(peer.address, expected_fingerprint=peer.fingerprint)
        d = other.contact(self.b.address, expected_fingerprint=self.b.fingerprint, mode="checksum")
        b.receive()
        with self.assertRaises(Rejected):
            self.inspect(c, msg.id)
        with self.assertRaises(Denied):
            self.inspect(d, msg.id)
        with self.assertRaises(Rejected):
            self.inspect(b, msg.id)
        with self.assertRaises(Rejected):
            self.inspect(a, "x")
        self.assertEqual(self.w.actions.count("send"), 1)

    def test_cancelled_delivery_stays_closed(self):
        a, _ = self.pair()
        msg = a.send("stop", key="once")
        self.assertEqual(a.cancel(msg.id).state, "cancelled")
        self.assertEqual(self.inspect(a, msg.id).phase, "closed")
        self.assertEqual(self.w.actions.count("send"), 1)

    def test_terminal_reads_existing_contact_without_transport(self):
        self.path = self.tmp / "journal.sqlite"
        _api, c = self.node()
        mid = c.send("private words", key="once").id
        args = [
            "reply-window",
            "--home",
            str(self.tmp),
            "--peer",
            self.w.peer,
            "--fingerprint",
            sha(self.w.peer.encode()),
            "--id",
            mid,
            "--cadence",
            "300",
            "--usual",
            "600",
            "--latest",
            "1200",
        ]
        before = self.w.actions[:]
        output = StringIO()
        # Replace only the interactive terminal and the local disposable identity provider.
        with (
            patch("agentlink_messenger.console._password", return_value=""),
            patch("agentlink_messenger.console.Identity.load", return_value=self.a),
            patch(
                "agentlink_messenger.console.fingerprint", return_value=sha(self.w.peer.encode())
            ),
            patch(
                "agentlink_messenger.console.Messenger",
                side_effect=lambda *a, **kw: self.api(self.a, self.path),
            ),
            redirect_stdout(output),
            patch("sys.stdin.isatty", return_value=True),
            patch("sys.stdout.isatty", return_value=True),
        ):
            self.assertEqual(main(args), 0)
        result = json.loads(output.getvalue())
        self.assertTrue(result["offline"])
        self.assertTrue(result["estimates_from_caller"])
        self.assertTrue(result["delivered_at"].endswith("Z"))
        self.assertFalse(result["auto_resend"])
        self.assertNotIn(mid, output.getvalue())
        self.assertNotIn(self.w.peer, output.getvalue())
        self.assertEqual(before, self.w.actions)
