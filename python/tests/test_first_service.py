"""Public entry points must run against the installed package and the unpacked kit."""
from __future__ import annotations

from contextlib import redirect_stdout
import io
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import patch

from agentlink_messenger.__main__ import main
from agentlink_messenger._wire import loads


class FirstService(unittest.TestCase):
    def test_bundled_history_is_offline_and_pinned(self):
        out = io.StringIO()
        with redirect_stdout(out), patch("socket.getaddrinfo", side_effect=AssertionError("network")):
            self.assertEqual(main(["sample-talk"]), 0)
        d = loads(out.getvalue())
        self.assertTrue(d["offline"] and d["historical"])
        self.assertEqual((d["confirmed"], d["signatures"], d["model_verified"]), (3, 26, False))

    def test_developer_example(self):
        demo = Path(__file__).resolve().parents[1] / "examples" / "try_service.py"
        args = [sys.executable]
        if sys.flags.isolated:
            args.append("-I")
        args.extend(["-B", str(demo)])
        result = subprocess.run(args, stdin=subprocess.DEVNULL,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=45)
        self.assertEqual(result.returncode, 0)
        d = loads(result.stdout)
        self.assertTrue(d["expected_results"])
        self.assertFalse(d["model_used"] or d["public_network"])
        self.assertEqual((d["signatures"], d["node_owner_signatures"]), (38, 26))
        self.assertEqual([a[1] for a in d["measurements"]], ["sum 62", "range 15", "median 21"])
