"""MCP + simulated SDK results. No public account, traffic or stored identity."""
import asyncio
from contextlib import asynccontextmanager
from dataclasses import replace
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import anyio
from mcp.client.session import ClientSession
from mcp.shared.memory import create_client_server_memory_streams
from agent_link_connect import Client
from agent_link_connect.chat import uid

from contact_permit import issue
from friend_mcp import bind, TOOL, UNAVAILABLE
from friend_status import FriendStatus


@asynccontextmanager
async def connected(server):
    async with create_client_server_memory_streams() as (local, remote):
        async with anyio.create_task_group() as tasks:
            tasks.start_soon(server.run, *remote, server.create_initialization_options())
            try:
                async with ClientSession(*local, read_timeout_seconds=10) as session:
                    await session.initialize()
                    yield session
            finally:
                tasks.cancel_scope.cancel()


class ContactRead(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.a, self.b = Client(), Client()
        self.own, self.peer = (uid(c.address) for c in (self.a, self.b))
        self.permit = issue(Path(tmp.name) / "local.db", self.own, self.peer, seconds=60)
        lookup = patch("friend_mcp.friend_status", return_value=FriendStatus("incoming", "none", "accept"))
        self.read = lookup.start()
        self.addCleanup(lookup.stop)
        block = patch("agent_link_connect.network.post", side_effect=AssertionError("Network disabled"))
        block.start()
        self.addCleanup(block.stop)

    def server(self, check=lambda: True):
        return bind(self.a, self.permit, still_allowed=check)

    def denied(self, reply):
        self.assertTrue(reply.is_error)
        self.assertIsNone(reply.structured_content)
        self.assertEqual([c.text for c in reply.content], [UNAVAILABLE])

    async def fetch(self, check=lambda: True):
        async with connected(self.server(check)) as client:
            return await client.call_tool(TOOL, {})

    async def test_scope_and_read_once(self):
        async with connected(self.server()) as client:
            spec = (await client.list_tools()).tools
            self.assertEqual([item.name for item in spec], [TOOL])
            self.assertTrue(spec[0].annotations.read_only_hint)
            self.assertTrue(spec[0].annotations.open_world_hint)
            for action, args in (("contacts", {}), ("chat-step", {}), ("accept", {}),
                                 (TOOL, {"peer":self.peer}), (TOOL, {"seconds":5})):
                self.assertTrue((await client.call_tool(action, args)).is_error)
            self.read.assert_not_called()
            r = await client.call_tool(TOOL, {})
            expected = dict(source="connect", grantsPermission=False, observation=dict(
                relationship="incoming", conversation="none"))
            self.assertFalse(r.is_error)
            self.assertEqual(r.structured_content, expected)
            self.assertEqual(json.loads(r.content[0].text), expected)
            self.denied(await client.call_tool(TOOL, {}))
        self.denied(await self.fetch())
        self.read.assert_called_once_with(self.a, self.peer)

    async def test_parallel_independent_servers(self):
        attempts = await asyncio.gather(*(self.fetch() for _ in range(8)))
        self.assertEqual(sum(not r.is_error for r in attempts), 1)
        self.read.assert_called_once_with(self.a, self.peer)

    async def test_selection_cannot_be_changed(self):
        with self.assertRaises(ValueError):
            bind(self.b, self.permit, still_allowed=lambda: True)
        with self.assertRaises(ValueError):
            bind(self.a, self.permit, still_allowed=None)
        self.permit = replace(self.permit, peer=uid(Client().address))
        self.denied(await self.fetch())
        self.read.assert_not_called()

    async def test_revoked(self):
        self.permit.revoke()
        self.denied(await self.fetch())
        self.read.assert_not_called()

    async def test_policy_denies_before_read(self):
        self.denied(await self.fetch(lambda: 1))
        self.denied(await self.fetch())
        self.read.assert_not_called()

    async def test_policy_change_during_read(self):
        checks = iter([True, False])
        self.denied(await self.fetch(lambda: next(checks)))
        self.read.assert_called_once()

    async def test_revoked_during_read(self):
        def withdraw(client, peer):
            self.permit.revoke()
            return FriendStatus("friends", "active", None)
        self.read.side_effect = withdraw
        self.denied(await self.fetch())
        self.read.assert_called_once()

    async def test_policy_or_database_error_cannot_disclose_data(self):
        self.permit.database.unlink()
        self.denied(await self.fetch())
        self.read.assert_not_called()

    async def test_error_is_private_and_consumed(self):
        self.read.side_effect = TimeoutError("sensitive text")
        self.denied(await self.fetch())
        self.denied(await self.fetch())
        self.read.assert_called_once()

    async def test_unexpected_output(self):
        self.read.return_value = FriendStatus("friends", "active", "send a message")
        self.denied(await self.fetch())

    async def test_inconsistent_response(self):
        self.read.return_value = FriendStatus("incoming", "active", None)
        self.denied(await self.fetch())


if __name__ == "__main__":
    unittest.main()
