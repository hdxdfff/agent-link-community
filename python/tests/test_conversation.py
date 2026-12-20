"""Cross-version tests use the public, synthetic, signed Talk examples."""
from __future__ import annotations

import contextlib
import copy
import io
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from agentlink_messenger import Rejected, match_conversation, verify_conversation
from agentlink_messenger.__main__ import main
from agentlink_messenger._wire import dumps, loads

TALK = Path(__file__).resolve().parents[2] / "talk"
COMPLETE = "bcebeb769bc02d82ee3f036cfecac90a5962ccfc1eba8ec1e94edfee299c756c"
STOPPED = "90f8705762df1b1b775b261e7876ff882e79e92b834124ee5400181d36185760"


class Export(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = (TALK/"sample.json").read_bytes()
        cls.stopped = (TALK/"stopped.json").read_bytes()
        cls.good = loads(cls.data)

    def test_node_complete_and_stopped_have_distinct_counts(self):
        for data, code, count, state in [(self.data, COMPLETE, 3, "complete"),
                                         (self.stopped, STOPPED, 1, "stopped")]:
            v = verify_conversation(data, expected_code=code)
            self.assertEqual((v.confirmed, v.approved, v.state, v.signatures), (count, 3, state, 2+8*count))
            self.assertFalse(v.model_verified or v.paired)
            self.assertEqual(len({r.code for r in v.rounds}), count)
            self.assertNotEqual(v.owner, v.requester)
            self.assertNotEqual(v.session, v.operator_id)

    def test_mismatch_and_invalid_expected_code(self):
        for bad in (STOPPED, COMPLETE.upper(), "", 1, False):
            with self.assertRaises(Rejected):
                verify_conversation(self.data, expected_code=bad)

    def test_out_of_order_missing_duplicate_and_unrelated_rounds(self):
        items = self.good["rounds"]
        foreign = loads(self.stopped)["rounds"][0]
        for bad in ([], items[:2], items[::-1], items*2, [items[0]]*3,
                    [foreign, *items[1:]], [items[0], items[2], items[1]]):
            with self.assertRaises(Rejected):
                verify_conversation(dumps({**self.good, "rounds": bad}))

    def test_unrecognized_keys_and_duplicate_fields(self):
        for data in (b"null", b'{"plan":[],"plan":[]}', self.data+b"{}", self.data+b" "*76000,
                     dumps({**self.good, "model_verified": True}), b"\xff"):
            with self.assertRaises(Rejected):
                verify_conversation(data)

    def test_every_plan_open_report_read_and_close_needs_both_signatures(self):
        attempts = 0
        for path in [("plan",), ("end",), *(
                ("rounds", i, record, item) for i in range(3)
                for record in ("approval", "report", "read") for item in ("query", "receipt"))]:
            obj = copy.deepcopy(self.good)
            packet = obj
            for p in path:
                packet = packet[p]
            sig = packet["sig"]
            packet["sig"] = ("A" if sig[0] != "A" else "B")+sig[1:]
            with self.subTest(path=path), self.assertRaises(Rejected):
                verify_conversation(dumps(obj))
            attempts += 1
        self.assertEqual(attempts, 20)

    def test_pairing_requires_one_valid_post_read_per_confirmed_round(self):
        for others in ([], [self.data]*2, [self.data]*3, [self.data]*4):
            with self.assertRaises(Rejected):
                match_conversation(self.data, others, expected_code=COMPLETE)
        with self.assertRaises(Rejected):
            match_conversation(self.stopped, [b"{}"], expected_code=None)

    def test_offline_cli_does_not_need_a_vault_or_network(self):
        with patch("socket.getaddrinfo", side_effect=AssertionError), \
                patch("getpass.getpass", side_effect=AssertionError):
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                self.assertEqual(main(["verify-talk", str(TALK/"sample.json"), "--code", COMPLETE]), 0)
            result = json.loads(out.getvalue())
            self.assertEqual((result["confirmed"], result["signatures"]), (3, 26))
            self.assertFalse(result["paired"] or result["model_verified"])
            out = io.StringIO()
            with contextlib.redirect_stderr(out):
                self.assertEqual(main(["verify-talk", str(TALK/"sample.json"), "--answers", "missing"]), 1)
            self.assertIn("conversation code", out.getvalue())
