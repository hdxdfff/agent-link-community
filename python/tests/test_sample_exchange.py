"""Shipped examples must work without a network, untrusted keys or implicit permission."""
from __future__ import annotations

from contextlib import redirect_stderr, redirect_stdout
import io
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from agentlink_messenger import verify_exchange, verify_exchange_side
from agentlink_messenger.__main__ import main
from agentlink_messenger._wire import loads


class PublishedExchange(unittest.TestCase):
    def command(self, *argv, fail=False):
        buffer = io.StringIO()
        with redirect_stderr(io.StringIO()), redirect_stdout(buffer), \
                patch("socket.getaddrinfo", side_effect=AssertionError("network")), \
                patch("socket.socket.connect", side_effect=AssertionError("network")):
            result = main([str(s) for s in argv])
        self.assertEqual(result, int(fail))
        if fail:
            self.assertEqual(buffer.getvalue(), "")
        else:
            return loads(buffer.getvalue())

    def test_recorded_sample_stays_identifiable_after_export_and_reimport(self):
        with tempfile.TemporaryDirectory() as d:
            folder = Path(d)/"example"
            p = self.command("sample-exchange", "--out", folder)
            self.assertTrue(p["offline"] and p["published_sample"] and p["historical"])
            self.assertFalse(p["execution_confirmed"] or p["independent_operators_confirmed"] or p["code_matched"])
            self.assertEqual((p["signatures"], p["closures"]), (20, 2))
            a, b = [folder/(role+".exchange.json") for role in ("request", "result")]
            self.assertEqual(set(folder.iterdir()), {a,b})
            self.command("sample-exchange", "--out", folder, fail=True)
            for file in (a,b):
                info = self.command("inspect-exchange", file)
                self.assertFalse(info["paired"] or info["code_matched"])
                self.assertTrue(info["published_sample"] and info["offline"])
                self.assertTrue(verify_exchange_side(file.read_bytes()).published_sample)
                self.assertEqual((info["code"], info["signatures"]), (p["code"], 10))
                self.command("verify-exchange", file, file, "--code", p["code"], fail=True)
            both = self.command("verify-exchange", b, a, "--code", p["code"])
            self.assertTrue(both["code_matched"] and both["published_sample"])
            self.assertFalse(both["independent_operators_confirmed"])
            v = verify_exchange(a.read_bytes(), b.read_bytes(), expected_code=p["code"])
            self.assertTrue(v.published_sample)
            self.assertFalse(v.execution_confirmed)
            self.command("verify-exchange", a, b, "--code", "0"*64, fail=True)
            for invalid in (folder, Path(d)/"missing"):
                self.command("inspect-exchange", invalid, fail=True)
            a.write_bytes(b"x"*24577)
            self.command("inspect-exchange", a, fail=True)

    def test_kit_example_recovers_four_missing_responses(self):
        path = Path(__file__).resolve().parents[1] / "examples" / "try_exchange.py"
        args = [sys.executable] + (["-I"] if sys.flags.isolated else []) + ["-B", str(path)]
        result = subprocess.run(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                stderr=subprocess.PIPE, timeout=45)
        self.assertEqual(result.returncode, 0)
        d = loads(result.stdout)
        self.assertTrue(d["isolated"] and d["matched_original_ids"])
        self.assertFalse(d["public_network"] or d["independent_operators"] or d["model_invoked"])
        self.assertEqual((d["sends"], d["acknowledgements"], d["simulated_lost_responses"]), (2, 2, 4))
        self.assertEqual((d["signatures"], d["closures"]), (20, 2))
