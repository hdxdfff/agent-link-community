"""Small HTTP guard for the finite, direct-message Beacon profile."""
import asyncio
import json
import httpx
from verify import require, unique

BASE = "https://agent-link-connect.agentlink-lab.workers.dev"
METHODS = ("SendMessage", "SendStreamingMessage", "ListTasks")


def check_rpc(raw, rpc_id, streaming):
    text = raw.decode("utf-8")
    if streaming:
        # Beacon sends one finite SSE data event. Reject incomplete or extra
        # data records even if a consumer would skip them.
        frames = text.replace("\r\n", "\n").replace("\r", "\n")
        require(frames.endswith("\n\n"))
        data = [line[5:] for line in frames.split("\n") if line.startswith("data:")]
        require(len(data) == 1)
        text = data[0]
    obj = json.loads(text, object_pairs_hook=unique)
    require(type(obj) is dict and set(obj) == {"jsonrpc", "id", "result"})
    require(obj["jsonrpc"] == "2.0" and type(obj["id"]) is type(rpc_id) and obj["id"] == rpc_id)
    require(type(obj["result"]) is dict)


class BeaconClient(httpx.AsyncClient):
    """Only allow the four documented requests to the preconfigured service."""
    step = -1

    async def send(self, request, **options):
        return await asyncio.wait_for(self._guarded(request, options), timeout=18)

    async def _guarded(self, request, options):
        step = self.step
        card, stream = step == -1, step == 1
        require(step < len(METHODS) and request.method == ("GET" if card else "POST"))
        require(str(request.url) == BASE + ("/.well-known/agent-card.json" if card else "/a2a"))
        require(request.headers.get("A2A-Version") == "1.0" and
                "authorization" not in request.headers and "cookie" not in request.headers)
        if not card:
            envelope = json.loads(request.content, object_pairs_hook=unique)
            require(envelope["method"] == METHODS[step] and envelope["jsonrpc"] == "2.0")
            require(type(envelope["id"]) in (int, str) and envelope["id"] != "")
        self.step += 1
        options.update(stream=True, follow_redirects=False)
        response = await super().send(request, **options)
        kind = "text/event-stream" if stream else "application/json"
        try:
            require(response.status_code == 200 and response.headers.get("Content-Type", "").split(";")[0].strip().lower() == kind)
            data = bytearray()
            async for chunk in response.aiter_bytes():
                require(len(data) + len(chunk) <= 65536)
                data.extend(chunk)
        finally:
            await response.aclose()
        if not card:
            check_rpc(bytes(data), envelope["id"], stream)
        else:
            json.loads(data.decode("utf-8"), object_pairs_hook=unique)
        # The SDK consumes the same finite bytes after correlation. Drop stale
        # compression/length headers because httpx has already decoded them.
        return httpx.Response(200, headers={"Content-Type": kind}, content=bytes(data), request=request)
