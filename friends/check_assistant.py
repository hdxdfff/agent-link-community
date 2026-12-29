"""Verify a real MCP subprocess over stdio. Only the offline example is enabled."""
import asyncio
import json
from pathlib import Path
import sys

from mcp.client.session import ClientSession
from mcp.client.stdio import StdioServerParameters, stdio_client
from agent_link_connect import __file__ as sdk_location


def require(condition):
    if not condition:
        raise ValueError("Unexpected assistant response")


async def check():
    spec = StdioServerParameters(
        command=sys.executable,
        args=["-B", str(Path(__file__).with_name("friend_mcp.py")), "--example"],
        env={"PYTHONPATH": str(Path(sdk_location).parents[1])})
    async with stdio_client(spec) as streams:
        async with ClientSession(*streams, read_timeout_seconds=10) as session:
            init = await session.initialize()
            tools = (await session.list_tools()).tools
            require(len(tools) == 1 and tools[0].name == "read_contact_once")
            require(tools[0].input_schema == {"type":"object","properties":{},"additionalProperties":False})
            require(tools[0].annotations.read_only_hint is True)
            require(tools[0].annotations.open_world_hint is False)
            for name, arg in (("contacts", {}), ("read_contact_once", {"peer":"fixture"})):
                rejected = await session.call_tool(name, arg)
                require(rejected.is_error and rejected.structured_content is None)
            reply = await session.call_tool(tools[0].name, {})
            expected = {"source":"example","observation":{"relationship":"incoming",
                        "conversation":"none"},"grantsPermission":False}
            require(not reply.is_error and reply.structured_content == expected)
            require(json.loads(reply.content[0].text) == expected)
            again = await session.call_tool(tools[0].name, {})
            require(again.is_error and again.structured_content is None)
            print(json.dumps({"protocol":init.protocol_version,"tool":tools[0].name,
                              "result":reply.structured_content,"secondRead":"denied"}))


if __name__ == "__main__":
    asyncio.run(check())
