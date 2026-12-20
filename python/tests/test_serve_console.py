"""Terminal consent, audit export, and recovery with real in-process contacts."""
from __future__ import annotations

import argparse
from contextlib import redirect_stderr
import io
import secrets
import unittest
from unittest.mock import patch

from agentlink_messenger import Denied, Identity, Messenger, Rejected
from agentlink_messenger import console, serve_console
from agentlink_messenger._wire import loads, sha

import test_service as peers


def parse(argv):
    p = argparse.ArgumentParser()
    console.add_commands(p.add_subparsers(required=True, dest="action"))
    return p.parse_args(argv)


class OwnerConsole(unittest.TestCase):
    setUp = peers.ServicePair.setUp
    connect = peers.ServicePair.connect
    question = peers.ServicePair.question
    read = peers.ServicePair.read

    def args(self, action="serve", extra=None):
        argv = [action, "--home", str(self.dir), "--peer", self.b.address, "--fingerprint", self.b.fingerprint]
        if action not in {"serve-status", "serve-proof"}:
            argv.append("--live")
        if action not in {"serve-capacity", "serve-status", "grant-text"}:
            argv.extend(["--run", "terminal-run"])
        if action == "serve":
            argv.extend(["--model", "local:v1", "--reuse", str(self.grant.rev), "--seconds", "400"])
        if action in {"serve", "serve-proof"}:
            argv.extend(["--out", str(self.dir/"owner.json")])
        return parse(argv + (extra or []))

    def action(self, args, responses=(), announce=None):
        seq = iter(responses)
        return serve_console.owner(self.owner, args, lambda zh, en: en,
                                   announce or (lambda line: None), lambda line: next(seq))

    def test_no_dynamic_plugins_ambient_permissions_or_abbreviated_live(self):
        shared = ["--home", "x", "--with", "cedar", "--run", "demo", "--reuse", "2",
                  "--out", "x/new", "--model", "test:local"]
        for opts in ([], ["--liv"], ["--live", "--handler", "local.py"],
                     ["--live", "--password", "x"], ["--live", "--turns", "4"]):
            with self.assertRaises(SystemExit), redirect_stderr(io.StringIO()):
                parse(["serve", *shared, *opts])
        args = self.args()
        args.reuse += 1
        with self.assertRaises(Rejected):
            self.action(args)
        for confirmations in (["no"], [self.b.fingerprint[-8:], "no"]):
            with self.assertRaises(Denied):
                self.action(self.args(), confirmations)
        args = self.args()
        args.out.write_bytes(b"untouched")
        with self.assertRaises(Rejected):
            self.action(args)
        self.assertEqual(args.out.read_bytes(), b"untouched")
        self.assertNotIn("agent.reserve", self.w.actions)

    def test_cli_serves_without_printing_contents_and_reexports_offline(self):
        events = []
        def on_print(line):
            events.append(line)
            if line.startswith("Invitation delivered"):
                self.question()
            if line.startswith("Reply delivered"):
                job = self.owner.responder(key="terminal-run")
                self.read(job.status())

        cap = self.action(self.args("serve-capacity"))
        self.assertTrue(cap["enough"])
        self.assertFalse(cap["reserved"])
        args = self.args()
        with patch.object(serve_console, "Ollama", return_value=self.handler), \
             patch.object(type(self.handler), "model", "local:v1", create=True):
            result = self.action(args, [self.b.fingerprint[-8:], "serve"], on_print)
        self.assertEqual(result["confirmed"], 1)
        self.assertEqual(result["signatures"], 10)
        self.assertFalse(result["model_verified"])
        self.assertNotIn(self.prompts[0], str(events))
        self.assertNotIn(self.expected[0], str(events))
        before = len(self.w.actions)
        records = self.action(self.args("serve-status"))
        self.assertEqual(records["runs"][0]["phase"], "complete")
        proof = self.args("serve-proof")
        with self.assertRaises(Rejected):
            self.action(proof)
        proof.out = self.dir/"another.json"
        self.assertTrue(self.action(proof)["offline"])
        self.assertEqual(args.out.read_bytes(), proof.out.read_bytes())
        self.assertEqual(loads(proof.out.read_bytes())["end"]["p"]["code"], result["code"])
        self.assertEqual(len(self.w.actions), before)

    def test_text_grant_never_initiates_inference(self):
        args = self.args("grant-text", ["--seconds", "600"])
        with self.assertRaises(Denied):
            self.action(args)
        self.owner.revoke(revision=self.grant.rev)
        with self.assertRaises(Denied):
            self.action(args, ["no"])
        good = self.action(args, [self.b.fingerprint[-8:]])
        self.assertFalse(good["inference"])
        self.assertGreater(good["revision"], self.grant.rev)
        self.assertNotIn("agent.reserve", self.w.actions)

    def test_operator_checks_home_and_pin_before_starting(self):
        args = self.args()
        with patch.object(console.sys.stdin, "isatty", return_value=True), \
             patch.object(console.sys.stdout, "isatty", return_value=True), \
             patch.object(console, "_password", return_value=secrets.token_urlsafe(32)), \
             patch.object(Identity, "load", return_value=Identity("link")), \
             patch.object(console, "Messenger", side_effect=AssertionError("unexpected network")):
            args.peer = Identity("link").address
            args.fingerprint = sha(args.peer.encode())
            with self.assertRaises(Rejected):
                console.execute(args)
            args.fingerprint = "0"*64
            with self.assertRaises(Rejected):
                console.execute(args)

    def test_offline_status_for_fresh_vault_requires_real_journal(self):
        key = secrets.token_urlsafe(32)
        who = Identity("summit")
        who.save(self.dir/"identity.json", key)
        with Messenger(who, journal=self.dir/"journal.sqlite"):
            pass
        args = self.args("serve-status")
        args.peer = Identity("link").address
        args.fingerprint = sha(args.peer.encode())
        with patch.object(console.sys.stdin, "isatty", return_value=True), \
             patch.object(console.sys.stdout, "isatty", return_value=True), \
             patch.object(console, "_password", return_value=key), patch("builtins.print"), \
             patch("agentlink_messenger.client.HTTPS.__call__", side_effect=AssertionError("offline")):
            self.assertEqual(console.execute(args), {"offline": True, "runs": []})
