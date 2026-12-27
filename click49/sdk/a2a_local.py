"""Optional local model example. Exactly three synthetic inputs, three possible replies."""
import argparse
import asyncio
import json
import sys

import httpx
from a2a.helpers import new_task_from_user_message
from a2a.server.agent_execution import AgentExecutor
from a2a.server.tasks import TaskUpdater
from a2a.types import Part

if __package__:
    from .agentlink_a2a import serve_executor_once, serve_executor_session
else:
    from agentlink_a2a import serve_executor_once, serve_executor_session

MODEL = "qwen3:8b"
SAMPLES = (
    "I was charged twice for my subscription.",
    "My parcel never arrived.",
    "I cannot log in to my account.",
)
LABELS = ("billing", "delivery", "account")


async def _read(client, path, **kw):
    async with client.stream("POST" if kw else "GET", path, **kw) as response:
        if response.status_code != 200 or response.headers.get("content-type", "").split(";")[0] != "application/json":
            raise ValueError("Check your local Ollama service.")
        body = bytearray()
        async for block in response.aiter_bytes(chunk_size=8192):
            body.extend(block)
            if len(body) > 512 * 1024:
                raise ValueError("Unexpected local response.")
        return json.loads(body)


async def _installed(client):
    tags = (await _read(client, "/api/tags"))["models"]
    match, = (x for x in tags if x.get("name") == MODEL)
    info = await _read(client, "/api/show", json={"model": MODEL})
    if any(x.get("remote_host") or x.get("remote_model") for x in (match, info)) or match["size"] <= 0:
        raise ValueError("An installed local model is required.")


def _local(port):
    if type(port) is not int or not 1024 <= port <= 65535:
        raise ValueError("Use the port of your own local Ollama instance.")
    return httpx.AsyncClient(base_url=f"http://127.0.0.1:{port}", trust_env=False,
                             follow_redirects=False, timeout=45)


class LocalTriage(AgentExecutor):
    def __init__(self, port, active=None):
        self.port = port
        self.active = active

    async def ready(self):
        # Check local availability before consuming a request.
        async with _local(self.port) as client:
            await _installed(client)

    async def execute(self, context, event_queue):
        text = context.get_user_input()
        if text not in SAMPLES:
            raise ValueError("Only the bundled synthetic questions are accepted.")
        await event_queue.enqueue_event(new_task_from_user_message(context.message))
        task = TaskUpdater(event_queue, context.task_id, context.context_id)
        await task.start_work()
        async with _local(self.port) as client:
            await _installed(client)
            if self.active is not None and await asyncio.to_thread(self.active) is not True:
                raise ValueError("Grant no longer active.")
            data = await _read(client, "/api/generate", json={
                "model": MODEL, "stream": False, "think": False, "keep_alive": "1m",
                "prompt": "Classify this ticket as billing, delivery or account. Reply with one label only.\n" + text,
                "options": {"num_ctx": 1024, "num_predict": 12, "temperature": 0},
            })
        answer = data["response"].strip()
        if (data.get("done") is not True or data.get("model") != MODEL or answer not in LABELS
                or type(data.get("eval_count")) is not int or not 0 < data["eval_count"] <= 12):
            raise ValueError("No single approved label.")
        await task.add_artifact([Part(text=answer, media_type="text/plain")])
        await task.complete()

    async def cancel(self, context, event_queue):
        # The cancelled execute coroutine has closed the local HTTP stream.
        # Do not send text, reconnect or infer anything about model billing.
        await TaskUpdater(event_queue, context.task_id, context.context_id).cancel()


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--port", type=int, default=11434, help="Your local Ollama port (default 11434)")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--serve", action="store_true", help="Claim one approved sample and call Qwen3 locally")
    mode.add_argument("--listen", nargs=2, type=int, metavar=("MAX_JOBS","SECONDS"),
                      help="Process up to three approved synthetic tickets with local Qwen3")
    args = parser.parse_args()
    if not args.serve and not args.listen:
        parser.print_help()
        return
    if args.listen and not (1 <= args.listen[0] <= 3 and 1 <= args.listen[1] <= 3600):
        parser.error("Choose 1–3 jobs and 1–3600 seconds")
    instance = LocalTriage(args.port)
    asyncio.run(instance.ready())
    if args.listen:
        result = serve_executor_session(lambda active: LocalTriage(args.port, active),
                                        max_jobs=args.listen[0], seconds=args.listen[1],
                                        allow=lambda text: text in SAMPLES,
                                        release=lambda text, label: text in SAMPLES and label in LABELS)
        print(json.dumps(result))
        return
    print("Local model ready. Waiting for one approved example (120 s).", flush=True)
    serve_executor_once(instance, allow=lambda text: text in SAMPLES,
                        release=lambda text, label: text in SAMPLES and label in LABELS)
    print("The relay accepted one encrypted label.")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        sys.exit("Stopped. Check the local model, exact example text, grant and budget. See A2A.md.")
