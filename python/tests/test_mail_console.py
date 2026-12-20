"""One private terminal, two bounded contacts, real in-memory relay."""
from __future__ import annotations

from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
from types import SimpleNamespace
import secrets
import unittest
from unittest.mock import patch

from agentlink_messenger import Denied, Rejected
from agentlink_messenger.__main__ import main
from agentlink_messenger.acceptance import _handoff
from agentlink_messenger.mail_console import mail, _display, _select
from agentlink_messenger._wire import loads
import test_interop as interop


class Operator(unittest.TestCase):
    setUp = interop.Interop.setUp
    api = interop.Interop.api
    pair = interop.Interop.pair
    clients = interop.Listening.clients

    def run_mail(self, c, peer, ops, reuse=1, say=None):
        prompts = iter(ops)
        def ask(_):
            value = next(prompts)
            return value() if callable(value) else value
        return mail(c, SimpleNamespace(reuse=reuse, seconds=None if reuse else 600,
                                      fingerprint=peer.fingerprint, home=self.tmp),
                    lambda zh, en: en, say or self.lines.append, ask)

    def test_mail_menu_over_two_separate_identities(self):
        self.lines = []
        a = self.api(self.a, self.path).contact(self.b.address, expected_fingerprint=self.b.fingerprint)
        b = self.api(self.b, self.tmp/"second.sqlite").contact(self.a.address, expected_fingerprint=self.a.fingerprint)
        ask_a, ask_b = self.b.fingerprint[-8:], self.a.fingerprint[-8:]
        self.run_mail(a, self.b, [ask_a, "exit"], reuse=None)
        self.run_mail(b, self.a, [ask_b, "send", "Hello from the CLI", "send", "exit"], reuse=None)
        mid, = [r["id"] for r in b._db._rows(self.a.address)]
        self.run_mail(a, self.b, [ask_a, "sync", "list", "open "+mid[:8], "",
                                  "open "+mid, "done", "proof "+mid, "save", "exit"])
        self.run_mail(b, self.a, [ask_b, "status "+mid, "proof "+mid, "save", "exit"])
        status = b.status(mid)
        left, = list(self.tmp.glob("*.out.*.json"))
        right, = list(self.tmp.glob("*.in.*.json"))
        self.assertEqual(_handoff(left.read_bytes(), right.read_bytes(), status.code,
                                  self.w.pins).id, mid)
        self.assertEqual(self.w.actions.count("send"), 1)
        self.assertEqual(self.w.actions.count("read"), 1)
        self.assertEqual(sum("Hello from the CLI" in s for s in self.lines), 2)
        self.assertTrue(self.run_mail(a, self.b, [ask_a, "revoke", "revoke"])["closed"])
        self.assertTrue(self.run_mail(b, self.a, [ask_b, "revoke", "revoke"])["closed"])

    def test_no_transmission_from_command_args_or_special_prompt(self):
        self.lines = []
        a, _ = self.pair(path=self.path)
        self.run_mail(a, self.b, [self.b.fingerprint[-8:], "send wrong",
                                  "send", "/talk hello", "send", "/ask hello",
                                  "send", "↪ Agent · reply", "send", "\x1b[0m",
                                  "send", "allowed as data", "cancel", "exit"])
        self.assertNotIn("send", self.w.actions)
        self.assertNotIn("read", self.w.actions)
        with self.assertRaises(Denied):
            self.run_mail(a, self.b, ["incorrect"])
        with self.assertRaises(Rejected):
            self.run_mail(a, self.b, [], reuse=2)

    def test_sync_never_echoes_contents_and_open_sanitizes_untrusted_text(self):
        self.lines = []
        a, b = self.pair(path=self.path)
        text = "report\n\x1b[2J\u202eexit\x9b\u2028"
        mid = b.send(text, key="control").id
        self.run_mail(a, self.b, [self.b.fingerprint[-8:], "sync", "list", "exit"])
        self.assertFalse(any("report" in s for s in self.lines))
        self.run_mail(a, self.b, [self.b.fingerprint[-8:], "open "+mid, "done", "exit"])
        shown, = [s for s in self.lines if "report" in s]
        self.assertIn(_display(text), shown)
        for ch in "\n\x1b\x9b\u202e\u2028":
            self.assertNotIn(ch, shown)
        self.assertEqual(self.w.actions.count("send"), 1)
        self.assertEqual(self.w.call("inferences"), 0)

    def test_watcher_stops_on_deadline_and_never_renews(self):
        self.lines = []
        a, b = self.clients()
        mid = b.send("offline", key="one").id
        with patch("agentlink_messenger.mail_console.time.monotonic", side_effect=range(100, 200)):
            self.run_mail(a, self.b, [self.b.fingerprint[-8:], "watch 15", "exit"])
        self.assertTrue(any(mid in line and "ready" in line for line in self.lines))
        self.assertEqual(self.w.actions.count("allow"), 2)
        self.assertEqual(self.w.actions.count("read"), 1)
        self.assertTrue(self.streams[0].closed)

    def test_init_and_reopen_both_relay_identities_no_secret_in_output(self):
        for relay in ("link", "summit"):
            folder = self.tmp / relay
            out, err = StringIO(), StringIO()
            value = secrets.token_urlsafe(25)
            with patch("sys.stdin.isatty", return_value=True), patch("agentlink_messenger.console._password",
                                                                   return_value=value):
                with redirect_stdout(out), redirect_stderr(err), patch.object(out, "isatty", return_value=True):
                    self.assertEqual(main(["init", "--home", str(folder), "--relay", relay]), 0)
                    info = loads(out.getvalue())
                    self.assertTrue(info["address"].startswith("al38:"+relay+":"))
                    out.seek(0)
                    out.truncate()
                    self.assertEqual(main(["address", "--home", str(folder)]), 0)
                    self.assertEqual(loads(out.getvalue()), info)
            self.assertNotIn(value, out.getvalue()+err.getvalue())

    def test_short_or_unknown_id_does_not_select(self):
        a, _ = self.pair(path=self.path)
        grant = a.grant()
        box = a.mailbox(expected_grant=grant)
        for v in ("", "ffff1111", "*", "cd1"):
            with self.assertRaises(Rejected):
                _select(a, box, grant, v, "both")
