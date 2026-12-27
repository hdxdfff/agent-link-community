"""Official Python A2A 1.0 HTTP+JSON trial. Fixed origin, two synthetic tasks."""
import asyncio
from base64 import urlsafe_b64encode
from hashlib import sha256
from pathlib import Path
import json
import secrets
import sys
import time

import httpx
from a2a.client import A2ACardResolver
from a2a.client.transports.rest import RestTransport
from a2a.types import a2a_pb2 as pb
from google.protobuf.json_format import ParseDict, MessageToDict
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from verify import require, unique
from task_check import BASE, URI, FORMAT, COMPLETE, CANCEL, review, matches, pin, verify_outcome, wire, decode

WEB = "/.well-known/agent-card.json"
OPEN = "/v1/trial"
POST = "/rest/message:send"
TASKS = "/rest/tasks"
PROFILE = URI.removeprefix(BASE)


def current():
    return time.time_ns() // 1000000


def b64(raw):
    return urlsafe_b64encode(raw).decode().rstrip("=")


def save(folder, name, obj):
    p = folder / (name + ".json")
    with p.open("x", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(obj, separators=(",", ":")) + "\n")


class TrialClient(httpx.AsyncClient):
    opened = False
    opening = False
    expected = None
    raw = None

    def expect(self, path, method="GET", code=200):
        require(self.expected is None)
        self.expected = (BASE + path, method, code)

    async def send(self, request, **options):
        return await asyncio.wait_for(self._checked(request, options), timeout=18)

    async def _checked(self, request, options):
        expected, self.expected = self.expected, None
        require(expected is not None and (str(request.url), request.method) == expected[:2])
        require(request.headers.get("A2A-Version") == "1.0" and "cookie" not in request.headers)
        public = request.url.path in (WEB, PROFILE)
        require(("authorization" not in request.headers) == public)
        if not public:
            require(request.headers.get("A2A-Extensions") == URI)
        options.update(stream=True, follow_redirects=False)
        opening = request.method == "POST" and request.url.path == OPEN
        if opening:
            self.opening = True
        r = await super().send(request, **options)
        try:
            if opening and (r.status_code == 201 or 400 <= r.status_code < 500):
                self.opening = False
            require(r.status_code == expected[2])
            if r.status_code == 201:
                self.opened = True
            require(r.headers.get("Content-Type", "").split(";")[0].strip().lower() == "application/json")
            if self.opened and request.method != "DELETE" and r.status_code != 401:
                require(r.headers.get("A2A-Extensions") == URI)
            b = bytearray()
            async for x in r.aiter_bytes():
                require(len(b) + len(x) <= 65536)
                b.extend(x)
        finally:
            await r.aclose()
        self.raw = json.loads(b.decode("utf8"), object_pairs_hook=unique)
        require(type(self.raw) is dict)
        return httpx.Response(r.status_code, content=bytes(b), request=request,
                              headers={"content-type": "application/json"})

    async def cleanup(self):
        # This path is also reached if parsing an SDK response failed.
        self.expected = None
        if not self.opened:
            self.expect(TASKS)
            page = (await self.get(BASE + TASKS)).json()
            require(page["totalSize"] == 0 and page["tasks"] == [])
        self.expect(OPEN, "DELETE")
        response = await self.delete(BASE + OPEN)
        require(response.json().get("closed") is True)
        self.expect(TASKS, "GET", 401)
        await self.get(BASE + TASKS)
        self.opened = False


def create(owner, issuer, workspace, ctx, mode):
    message_id = secrets.token_hex(16)
    text = "agentlink.check." + secrets.token_hex(16)
    public = b64(owner.public_key().public_bytes_raw())
    p = dict(key=public, issuer=issuer, workspace=workspace, context=ctx, message=message_id,
             kind="a2a.check.request.1", aud=URI, at=str(current()), mode=mode,
             input=sha256(text.encode()).hexdigest())
    signed = dict(p=p, sig=b64(owner.sign(wire(p))))
    m = dict(messageId=message_id, contextId=ctx, role="ROLE_USER", extensions=[URI],
             metadata={URI: signed}, parts=[dict(text=text, mediaType="text/plain")])
    cfg = dict(returnImmediately=mode == "deferred", acceptedOutputModes=["text/plain"])
    return ParseDict(dict(message=m, configuration=cfg), pb.SendMessageRequest()), text, sha256(wire(p)).hexdigest()


async def run(folder, transport=None, issuer=None):
    issuer = pin() if issuer is None else issuer
    decode(issuer, 32)
    folder = Path(folder)
    folder.mkdir(mode=0o700)
    async with TrialClient(timeout=18, transport=transport, follow_redirects=False,
                           headers={"A2A-Version": "1.0"}) as http:
        http.expect(WEB)
        card = await A2ACardResolver(http, BASE).get_agent_card()
        require(any(e.uri == URI and not e.required for e in card.capabilities.extensions))
        require(any(i.protocol_binding == "HTTP+JSON" and i.protocol_version == "1.0" and
                    i.url == BASE + "/rest" and not i.tenant for i in card.supported_interfaces))
        http.expect(PROFILE)
        published = (await http.get(URI)).json()
        require(published == {"issuer": issuer, "uri": URI})
        http.headers.update({"Authorization": "Bearer " + secrets.token_hex(32), "A2A-Extensions": URI})
        sdk = RestTransport(http, card, BASE + "/rest", is_shared_httpx=True)
        try:
            http.expect(OPEN, "POST", 201)
            trial = (await http.post(BASE + OPEN)).json()
            reg = trial["receipts"]
            require(reg["issuer"] == issuer and reg["uri"] == URI and matches(reg["workspace"]))
            require(trial["limit"] == 16 and current() < trial["until"] < current() + 1830000)
            ctx, owner = secrets.token_hex(16), Ed25519PrivateKey.generate()
            a, b = [create(owner, issuer, reg["workspace"], ctx, mode) for mode in ("direct", "deferred")]
            save(folder, "original", dict(complete=a[2], cancel=b[2]))

            async def submit(triple, state):
                http.expect(POST, "POST")
                task = (await sdk.send_message(triple[0])).task
                require(matches(task.id) and task.status.state == state and task.context_id == ctx)
                return task

            async def export(name, row, spec, want):
                http.expect(TASKS + "/" + row.id)
                task = await sdk.get_task(pb.GetTaskRequest(id=row.id))
                require(task.id == row.id and task.status.state == row.status.state and task.context_id == ctx)
                # Check both the parsed SDK task and the exact wire shape. Some protobuf
                # builds omit the trailing .000 when an instant is a whole second.
                value = MessageToDict(task)
                typed = value["status"]["timestamp"]
                original = http.raw["status"]["timestamp"]
                require(typed == original or (original.endswith(".000Z") and typed == original[:-5] + "Z"))
                value["status"]["timestamp"] = original
                require(http.raw == value)
                data = dict(format=FORMAT, input=spec[1], task=value)
                require(verify_outcome(data, issuer, spec[2])["state"] == want)
                save(folder, name, data)

            done = await submit(a, pb.TASK_STATE_COMPLETED)
            require((await submit(a, pb.TASK_STATE_COMPLETED)).id == done.id)
            await export("complete", done, a, COMPLETE)
            pending = await submit(b, pb.TASK_STATE_SUBMITTED)
            require(pending.id != done.id)
            http.expect(TASKS + "/" + pending.id + ":cancel", "POST")
            canceled = await sdk.cancel_task(pb.CancelTaskRequest(id=pending.id))
            require(canceled.id == pending.id and canceled.status.state == pb.TASK_STATE_CANCELED)
            await export("cancel", canceled, b, CANCEL)
        finally:
            if http.opened or http.opening:
                try:
                    await http.cleanup()
                except Exception:
                    raise RuntimeError("Cleanup not confirmed. The trial has a 30-minute lifetime.") from None
    return dict(**review(folder, issuer), liveObservation=dict(
        duplicateReturnedSameTask=True, trialClosed=True, readAfterClose=401))


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] != "--live":
        raise SystemExit("Use task_sdk.py --live NEW_DIRECTORY or task_check.py --check SAVED_DIRECTORY")
    try:
        print(json.dumps(asyncio.run(run(sys.argv[2])), separators=(",", ":")))
    except Exception as error:
        raise SystemExit("Cleanup not confirmed. The trial has a 30-minute lifetime."
                         if str(error).startswith("Cleanup not confirmed.") else
                         "No verdict. Check connectivity, SDK version, clock, and use a new directory.") from None
