"""Optional local example using the official Python A2A SDK. No model, tools or internet."""
import asyncio
from hashlib import sha256
import json
import logging
from pathlib import Path
import re
import socket
import sys
from uuid import uuid4

if __name__ == "__main__":
    here = Path(__file__).resolve().parent
    source = here.parts[-3:] == ("first52", "a2a", "local_http")
    sys.path.insert(0, str(here.parents[2] if source else here))
    logging.disable(logging.WARNING)

from a2a.server.agent_execution import AgentExecutor
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore
from a2a.types import AgentCard, Message, Task
from google.protobuf.json_format import ParseDict, MessageToDict
from starlette.applications import Starlette
from starlette.responses import JSONResponse
from starlette.routing import Route
import uvicorn

from first52.a2a.local_http.protocol import need, parse, fields

CARD_PATH = "/.well-known/agent-card.json"
TICKETS = {"I was charged twice for my subscription.": "billing",
           "My parcel never arrived.": "delivery"}


def example_card(port):
    return ParseDict(dict(name="Local support desk", version="1.0",
        description="Synthetic checksums and two ticket categories",
        defaultInputModes=["text/plain"], defaultOutputModes=["text/plain"], capabilities={},
        skills=[dict(id="sample", name="Two labels", description="Fixed samples", tags=["example"])],
        supportedInterfaces=[dict(url=f"http://127.0.0.1:{port}/rpc",
                                  protocolBinding="JSONRPC", protocolVersion="1.0")]), AgentCard())


class Demo(AgentExecutor):
    def __init__(self):
        self.calls = 0

    async def execute(self, context, event_queue):
        self.calls += 1
        s = context.get_user_input()
        task_id, context_id = context.task_id, context.context_id
        if s in TICKETS:
            event = ParseDict({"id": task_id, "contextId": context_id,
                "status": {"state": "TASK_STATE_COMPLETED"},
                "artifacts": [{"artifactId": str(uuid4()), "parts": [
                    {"mediaType": "text/plain", "text": TICKETS[s]}]}]}, Task())
        else:
            need(re.fullmatch("[0-9a-f]{32}", s), "sample")
            event = ParseDict({"messageId": str(uuid4()), "role": "ROLE_AGENT",
                "parts": [{"text": sha256(s.encode("ascii")).hexdigest()}]}, Message())
        await event_queue.enqueue_event(event)

    async def cancel(self, context, event_queue):
        raise ValueError("No active demo work")


def check_sample(body):
    q = parse(body, 4096, "sample")
    fields(q, "id jsonrpc params method")
    need(q["jsonrpc"] == "2.0" and q["method"] == "SendMessage", "sample")
    params = q["params"]
    fields(params, "message configuration")
    need(params["configuration"] == {"historyLength": 0, "returnImmediately": False,
                                       "acceptedOutputModes": ["text/plain"]}, "sample")
    m = params["message"]
    fields(m, "role messageId parts")
    need(m["role"] == "ROLE_USER" and type(m["parts"]) is list and len(m["parts"]) == 1, "sample")
    for value in (q["id"], m["messageId"]):
        need(re.fullmatch("[a-f0-9-]{36}", value), "sample")
    part = m["parts"][0]
    fields(part, "text mediaType")
    need(part["mediaType"] == "text/plain" and
         (part["text"] in TICKETS or re.fullmatch("[a-f0-9]{32}", part["text"])), "sample")
    return q["id"], m["messageId"]


def make_app(port, executor, report):
    card = example_card(port)
    handler = DefaultRequestHandler(executor, InMemoryTaskStore(), card)
    seen = set()

    async def get_card(_):
        return JSONResponse(MessageToDict(card), headers={"Cache-Control": "no-store"})

    app = Starlette(routes=[Route(CARD_PATH, get_card, methods=["GET"]),
                            *create_jsonrpc_routes(handler, "/rpc")])

    async def guarded(scope, receive, send):
        raw = None
        try:
            cat = (scope["method"], scope["path"])
            headers = dict(scope["headers"])
            need(scope["type"] == "http" and scope["client"][0] == "127.0.0.1"
                 and not scope["query_string"] and
                 headers.get(b"host") == f"127.0.0.1:{port}".encode("ascii")
                 and not set(headers).intersection({b"authorization", b"cookie", b"origin", b"x-local"})
                 and headers.get(b"a2a-version") == b"1.0", "local")
            if cat == ("GET", CARD_PATH):
                report["cards"] += 1
            else:
                need(cat == ("POST", "/rpc") and headers.get(b"content-type") == b"application/json"
                     and int(headers[b"content-length"]) <= 4096 and report["posts"] < 8, "sample")
                raw = b""
                while True:
                    part = await asyncio.wait_for(receive(), 3)
                    need(part["type"] == "http.request", "sample")
                    raw += part["body"]
                    need(len(raw) <= 4096, "sample")
                    if not part.get("more_body"):
                        break
                rpc_id, msg_id = check_sample(raw)
                need(rpc_id != msg_id and not seen.intersection({rpc_id, msg_id}), "sample")
                seen.update((rpc_id, msg_id))
                report["posts"] += 1
        except Exception:
            return await JSONResponse({"error": "Expected a local example"}, status_code=400)(scope, receive, send)

        async def replay():
            nonlocal raw
            if raw is None:
                return await receive()
            body, raw = raw, None
            return {"type": "http.request", "body": body, "more_body": False}

        await app(scope, replay, send)

    return guarded


def run():
    port = 18742
    report = {"cards": 0, "posts": 0}
    executor = Demo()
    with socket.socket() as sock:
        if sys.platform == "win32":
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        else:
            # Allow immediate restart after a completed connection, never a shared listener.
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(("127.0.0.1", port))
        config = uvicorn.Config(make_app(port, executor, report), host="127.0.0.1",
                                port=port, log_level="critical", access_log=False,
                                proxy_headers=False, lifespan="off", ws="none", timeout_keep_alive=2)
        print("Local A2A example on 127.0.0.1:18742. Use Ctrl+C to stop.", flush=True)
        try:
            uvicorn.Server(config).run(sockets=[sock])
        except KeyboardInterrupt:
            pass
    print(json.dumps(dict(report, executions=executor.calls)))


if __name__ == "__main__":
    if len(sys.argv) != 1:
        sys.exit("Usage: python -I example_server.py")
    try:
        run()
    except OSError:
        sys.exit("Cannot start the local example. Check that port 18742 is free.")
