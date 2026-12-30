"""Offline SDK contract tests. Run from host-sdk with python -B -m unittest."""
import json
import os
import threading
import unittest
from subprocess import CompletedProcess
from unittest.mock import Mock, patch

from agentlink import Host, HostError

ADDRESS = "@al_" + "b" * 13
OTHER = "@al_" + "c" * 13


class LocalClient(unittest.TestCase):
    def setUp(self):
        self.h = Host("/path/agentlink-host", "python", {"work": ADDRESS})

    def test_bytes_stdin_and_filtered_env(self):
        with patch.dict(os.environ, {"DEMO_PRIVATE_VALUE": "do-not-forward"}), patch(
                "agentlink.subprocess.run", return_value=CompletedProcess([], 0, b'{"id":"sample"}')) as run:
            self.assertEqual(self.h.send("work", "训练结束")["id"], "sample")
            self.assertEqual(run.call_args.args[0], [self.h._command, "rpc"])
            kwargs = run.call_args.kwargs
            self.assertNotIn("DEMO_PRIVATE_VALUE", kwargs["env"])
            self.assertNotIn("shell", kwargs)
            cmd = json.loads(kwargs["input"])
            self.assertEqual(cmd["op"], "post")
            self.assertEqual(cmd["program"], "python")
            self.assertEqual(cmd["peer"], ADDRESS)
            self.assertEqual(cmd["message"], {"kind": "text", "text": "训练结束"})
            self.assertRegex(cmd["request_id"], r"^[0-9a-f]{32}$")

    def test_listener_free_rpc_is_explicit_local_and_scoped(self):
        with patch("agentlink._binary", return_value=self.h._command), patch(
                "agentlink.subprocess.run", return_value=CompletedProcess([], 0, b'{"contacts":[]}')) as run:
            client = Host.local(once=True, program="mcp")
            self.assertEqual(client.list(), [])
            self.assertEqual(run.call_args.args[0], [self.h._command, "once", "rpc"])
            self.assertEqual(json.loads(run.call_args.kwargs["input"]), {"op": "list", "program": "mcp"})
            self.assertNotIn("HTTPS_PROXY", run.call_args.kwargs["env"])
            with self.assertRaises(HostError):
                Host.local(once="false")

    def test_ambiguous_result_keeps_original_reference(self):
        self.h._call = Mock(side_effect=[HostError("local_host_unavailable"), {"duplicate": True}])
        with self.assertRaises(HostError) as err:
            self.h.send(ADDRESS, "first")
        ident = err.exception.request_id
        self.assertRegex(ident, "^[0-9a-f]{32}$")
        self.assertTrue(self.h.send(ADDRESS, "first", request_id=ident)["duplicate"])
        self.assertEqual(self.h._call.call_args_list[0], self.h._call.call_args_list[1])

    def test_input_fails_closed(self):
        with patch("agentlink.subprocess.run") as run:
            for invalid in ("", "status", "x" * 32, "aa" * 17, 1):
                with self.subTest(invalid=invalid), self.assertRaises(HostError):
                    self.h.send("work", "test", request_id=invalid)
            for invalid in ("unknown", {}, None):
                with self.assertRaises(HostError):
                    self.h.inbox(invalid)
            with self.assertRaises(HostError):
                self.h.send("work", "测" * 4000)
            run.assert_not_called()
        for invalid in ("", "admin.write", "sudo\n", 3):
            with self.assertRaises(HostError):
                Host("unused", invalid, {})

    def test_request_cannot_grant_itself(self):
        self.h._call = Mock(return_value={})
        self.h.request("work", "git.summary", "public-project", until=123, request_id="a"*32)
        self.h._call.assert_called_once_with("post", peer=ADDRESS, message={
            "kind": "cap.request", "capability": "git.summary", "resource": "public-project", "until": 123},
            request_id="a"*32)

    def test_listen_uses_only_readable_peers(self):
        stop = threading.Event()
        events = []
        self.h._call = Mock(side_effect=[{"contacts": [
            {"address": OTHER, "state": "connected", "permissions": ["write"]},
            {"address": ADDRESS, "state": "connected", "permissions": ["read"]}]},
            {"messages": [{"id": "a" * 64, "cursor": 8, "peer": ADDRESS, "created": 123,
                           "message": {"kind": "event", "event": "job.done", "data": {"ok": True}}}]}])

        @self.h.on_message
        def receive(m):
            events.append((m.sender, m.content, m.cursor))
            stop.set()

        cursors = self.h.listen(stop=stop, after=7, checkpoint=lambda p, n: events.append((p, n)))
        self.assertEqual(events, [(ADDRESS, {"ok": True}, 8), (ADDRESS, 8)])
        self.assertEqual(cursors, {ADDRESS: 8})
        self.h._call.assert_called_with("inbox", peer=ADDRESS, after=7)

    def test_failed_callback_is_not_checkpointed(self):
        save = Mock()
        self.h._call = Mock(return_value={"messages": [
            {"id": "a" * 64, "cursor": 1, "peer": ADDRESS, "created": 1,
             "message": {"kind": "text", "text": "untrusted"}}]})
        self.h.on_message(Mock(side_effect=ValueError("application failed")))
        with self.assertRaises(ValueError):
            self.h.listen("work", checkpoint=save)
        save.assert_not_called()

    def test_no_owner_commands_or_secrets_in_mcp(self):
        try:
            import host_mcp
        except ModuleNotFoundError as exc:
            if exc.name == "mcp":
                self.skipTest("Optional SDK for MCP not installed")
            raise
        self.assertEqual({x.name for x in host_mcp.TOOLS}, {
            "host_list", "host_send_message", "host_read_inbox",
            "host_get_delivery", "host_request_capability"})
        for name, args in (
            ("host_allow", {}), ("host_list", {"program": "owner"}),
            ("host_request_capability", {"command": "no"}),
            ("host_send_message", {"peer": ADDRESS, "text": "without request ID"}),
        ):
            with self.assertRaises(HostError):
                host_mcp.execute(self.h, name, args)
        self.assertFalse(any(k in json.dumps(host_mcp.SCHEMAS) for k in
                             ("password", "private_key", "oauth", "bearer")))


if __name__ == "__main__":
    unittest.main()
