"""One explicit official A2A SDK trial. Only sends generated test strings to Beacon."""
import argparse
import asyncio
import json
import os
import sys
from uuid import uuid4

from a2a.client import A2ACardResolver
from a2a.client.transports.jsonrpc import JsonRpcTransport
from a2a.types import (ListTasksRequest, Message, Part, Role, SendMessageConfiguration,
                       SendMessageRequest)
from verify import require, verify_receipt
from beacon_http import BASE, BeaconClient


async def run(emit=print):
    async with BeaconClient(timeout=18, follow_redirects=False,
                            headers={"A2A-Version": "1.0"}) as http:
        card = await A2ACardResolver(http, BASE).get_agent_card()
        matches = [i for i in card.supported_interfaces if
                   (i.protocol_binding, i.protocol_version, i.url) == ("JSONRPC", "1.0", BASE+"/a2a")]
        require(len(matches) == len(card.supported_interfaces) == 1
                and not matches[0].tenant and card.capabilities.streaming)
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
                    and len(message.parts) == 1 and message.message_id and not message.task_id)
            raw = message.parts[0].text.encode("utf-8")
            result = verify_receipt(raw, mid, marker)
            emit(json.dumps(dict(stream=stream, marker=marker, inputId=mid,
                                 receipt=json.loads(raw), result=result)))
        page = await sdk.list_tasks(ListTasksRequest(page_size=3, context_id=ctx))
        require(page.page_size == 3 and not page.tasks and not page.next_page_token
                and page.total_size == 0)
        emit(json.dumps({"ListTasks": "empty", "pageSize": page.page_size}))


def main(args=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--live", action="store_true", required=True)
    parser.add_argument("--save", metavar="NEW_FILE")
    opts = parser.parse_args(args)
    if opts.save is None:
        return asyncio.run(run())
    require(opts.save and opts.save != "-")
    # Exclusively reserve before contacting Beacon. A partial trace stays incomplete.
    fd = os.open(opts.save, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as out:
        asyncio.run(run(lambda row: print(row, file=out, flush=True)))
    print("Verified two signed service inputs. Saved three local records.")


if __name__ == "__main__":
    try:
        main()
    except FileExistsError:
        sys.exit("File exists. Nothing sent. Choose a new path to run another trial.")
    except Exception:
        sys.exit("Trial incomplete. Check the network, SDK version, clock and output path.")
