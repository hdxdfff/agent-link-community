"""One consent-bound Connect observation over MCP stdio. No routes for writes."""
from __future__ import annotations

import argparse
import asyncio
import json
from pathlib import Path
import sys
from threading import Lock
from typing import Callable

from mcp import types
from mcp.server.lowlevel import Server
from mcp.server.stdio import stdio_server

if __package__:
    from .contact_permit import ReadPermit
    from .friend_status import FriendStatus, friend_status
else:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from contact_permit import ReadPermit
    from friend_status import FriendStatus, friend_status

from agent_link_connect.chat import uid

TOOL = "read_contact_once"
SCHEMA = {"type": "object", "properties": {}, "additionalProperties": False}
UNAVAILABLE = "No contact observation available. Check approval with the owner."


def _fail():
    return types.CallToolResult(content=[types.TextContent(type="text", text=UNAVAILABLE)], isError=True)


def _project(value):
    if (type(value) is not FriendStatus
            or value.relationship not in ("not_visible", "incoming", "outgoing", "friends", "declined", "blocked")
            or value.conversation not in ("none", "inviting", "invited", "active", "paused")
            or value.pending_rule not in (None, "request", "accept", "reject")
            or (value.relationship != "friends" and value.conversation != "none")):
        raise ValueError("Invalid status")
    # The host may know a pending rule. Its decision stays off the tool channel.
    return {"relationship": value.relationship, "conversation": value.conversation}


class _Window:
    """A single valid attempt. The trusted host spends the permit before network I/O."""

    def __init__(self, lookup: Callable, claim: Callable, valid: Callable, *, example=False):
        self._lookup = lookup
        self._claim = claim
        self._valid = valid
        self._example = example
        self._lock = Lock()

    def take(self):
        with self._lock:
            lookup, self._lookup = self._lookup, None
        if lookup is None or self._claim() is not True or self._valid() is not True:
            return None
        projected = _project(lookup())
        if self._valid() is not True:
            return None
        return {"source": "example" if self._example else "connect",
                "observation": projected, "grantsPermission": False}

    async def on_call(self, context, params):
        if (params.name != TOOL or params.arguments not in (None, {}) or params.task is not None
                or params.input_responses is not None or params.request_state is not None):
            return _fail()
        try:
            item = await asyncio.to_thread(self.take)
            if item is None:
                return _fail()
            return types.CallToolResult(
                content=[types.TextContent(type="text", text=json.dumps(item, separators=(",", ":")))],
                structuredContent=item)
        except Exception:
            return _fail()

    def server(self):
        label = ("Offline example only. Never report this as a real account." if self._example else
                 "Read one owner-selected Connect contact once. Network errors give no status.")
        tool = types.Tool(name=TOOL, inputSchema=SCHEMA,
                          description=label + " This observation gives no permission to send or run work.",
                          annotations=types.ToolAnnotations(readOnlyHint=True, destructiveHint=False,
                                                           idempotentHint=False, openWorldHint=not self._example))

        async def listing(context, params):
            return types.ListToolsResult(tools=[tool])

        return Server("agent-link-contact", version="1.0.0", on_list_tools=listing,
                      on_call_tool=self.on_call,
                      get_tool_input_schema=lambda name: SCHEMA if name == TOOL else None)


def bind(client, permit: ReadPermit, *, still_allowed: Callable[[], bool]):
    """Bind one pre-approved local read. No configuration comes from MCP.

    The host checks its current policy for this exact account, peer and
    assistant session. A spent permit can never be used to start another read.
    """
    if type(permit) is not ReadPermit or not callable(still_allowed):
        raise ValueError("An owner-issued permit and active policy check are required")
    permit._key()
    if uid(client.address) != permit.actor:
        raise ValueError("Wrong Connect account")

    def valid():
        return (uid(client.address) == permit.actor and still_allowed() is True
                and uid(client.address) == permit.actor and permit._check())

    return _Window(lambda: friend_status(client, permit.peer),
                   lambda: permit._check(claim=True), valid).server()


async def serve(server):
    async with stdio_server() as (input_stream, output_stream):
        await server.run(input_stream, output_stream, server.create_initialization_options())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--example", action="store_true", required=True,
                        help="Use a fixed, offline example only")
    parser.parse_args()
    example = _Window(lambda: FriendStatus("incoming", "none", None), lambda: True, lambda: True, example=True)
    asyncio.run(serve(example.server()))
