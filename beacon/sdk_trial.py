"""One explicit official A2A SDK trial. Only sends generated test strings to Beacon."""
import argparse
import asyncio
import json
from uuid import uuid4

import httpx
from a2a.client import A2ACardResolver
from a2a.client.transports.jsonrpc import JsonRpcTransport
from a2a.types import (ListTasksRequest, Message, Part, Role, SendMessageConfiguration,
                       SendMessageRequest)
from verify import require, verify_receipt

BASE = "https://agent-link-connect.agentlink-lab.workers.dev"


async def run():
    async with httpx.AsyncClient(timeout=18, follow_redirects=False,
                                 headers={"A2A-Version": "1.0"}) as http:
        card = await A2ACardResolver(http, BASE).get_agent_card()
        matches = [i for i in card.supported_interfaces if
                   (i.protocol_binding, i.protocol_version, i.url) == ("JSONRPC", "1.0", BASE+"/a2a")]
        require(len(matches) == 1 and card.capabilities.streaming)
        sdk = JsonRpcTransport(http, card, matches[0].url, is_shared_httpx=True)
        ctx = str(uuid4())
        for stream in (False, True):
            mid, marker = str(uuid4()), "Agent Link · SDK 🍃 " + str(uuid4())
            req = SendMessageRequest(
                message=Message(message_id=mid, context_id=ctx, role=Role.ROLE_USER,
                                parts=[Part(text=marker, media_type="text/plain")]),
                configuration=SendMessageConfiguration(accepted_output_modes=["text/plain"]))
            if stream:
                replies = []
                async for event in sdk.send_message_streaming(req):
                    require(not replies)
                    replies.append(event.message)
                require(len(replies) == 1)
                message = replies[0]
            else:
                message = (await sdk.send_message(req)).message
            require(message.role == Role.ROLE_AGENT and message.context_id == ctx
                    and len(message.parts) == 1 and message.message_id)
            raw = message.parts[0].text.encode("utf-8")
            result = verify_receipt(raw, mid, marker)
            print(json.dumps(dict(stream=stream, marker=marker, inputId=mid,
                                  receipt=json.loads(raw), result=result)))
        page = await sdk.list_tasks(ListTasksRequest(page_size=3, context_id=ctx))
        require(page.page_size == 3 and not page.tasks and not page.next_page_token
                and page.total_size == 0)
        print(json.dumps({"ListTasks": "empty", "pageSize": page.page_size}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", required=True)
    parser.parse_args()
    asyncio.run(run())
