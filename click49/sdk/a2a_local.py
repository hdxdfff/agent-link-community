"""Optional local model example. Exactly three synthetic inputs, three possible replies."""
import argparse
import asyncio
import json
import re
import sys
import time

import httpx
from a2a.helpers import new_task_from_user_message
from a2a.server.agent_execution import AgentExecutor
from a2a.server.tasks import TaskUpdater
from a2a.types import Part

if __package__:
    from .agentlink_a2a import ExecutionStatus, serve_executor_factory_once, serve_executor_session
else:
    from agentlink_a2a import ExecutionStatus, serve_executor_factory_once, serve_executor_session

MODEL = "qwen3:8b"
SAMPLES = (
    "I was charged twice for my subscription.",
    "My parcel never arrived.",
    "I cannot log in to my account.",
)
LABELS = ("billing", "delivery", "account")


class _ModelIssue(ValueError):
    def __init__(self, reason, http=None):
        super().__init__("Local model check stopped.")
        self.reason = reason
        self.http = http


def _object(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise _ModelIssue("bad_response")
    return obj


def _invalid(_):
    raise _ModelIssue("bad_response")


async def _read(client, path, **kw):
    try:
        method = "POST" if kw else "GET"
        async with client.stream(method, path, headers={"Accept-Encoding": "identity"}, **kw) as response:
            if response.status_code != 200:
                raise _ModelIssue("model_http", response.status_code)
            if (response.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json"
                    or response.headers.get("content-encoding", "identity").lower() != "identity"):
                raise _ModelIssue("bad_response")
            body = bytearray()
            async for block in response.aiter_bytes(chunk_size=8192):
                if len(body) + len(block) > 512 * 1024:
                    raise _ModelIssue("bad_response")
                body.extend(block)
            obj = json.loads(body.decode("utf-8"), object_pairs_hook=_object, parse_constant=_invalid)
            if type(obj) is not dict or "error" in obj:
                raise _ModelIssue("bad_response")
            return obj
    except _ModelIssue:
        raise
    except httpx.TimeoutException:
        raise _ModelIssue("model_timeout") from None
    except httpx.ConnectError:
        raise _ModelIssue("model_unreachable") from None
    except httpx.HTTPError:
        raise _ModelIssue("model_transport") from None
    except (ValueError, RecursionError):
        raise _ModelIssue("bad_response") from None


async def _installed(client, expected=None):
    tags = (await _read(client, "/api/tags")).get("models")
    if type(tags) is not list or any(type(x) is not dict for x in tags):
        raise _ModelIssue("bad_response")
    found = [x for x in tags if x.get("name") == MODEL]
    if len(found) != 1:
        raise _ModelIssue("model_missing")
    match = found[0]
    digest = match.get("digest")
    if (type(match.get("size")) is not int or match["size"] <= 0 or
            type(digest) is not str or not re.fullmatch("[0-9a-f]{64}", digest)):
        raise _ModelIssue("bad_response")
    if expected is not None and digest != expected:
        raise _ModelIssue("model_changed")
    info = await _read(client, "/api/show", json={"model": MODEL})
    if any(x.get("remote_host") or x.get("remote_model") for x in (match, info)):
        raise _ModelIssue("remote_model")
    caps = info.get("capabilities")
    if caps is not None and (type(caps) is not list or "completion" not in caps):
        raise _ModelIssue("model_capability")
    return digest


def _local(port):
    if type(port) is not int or not 1024 <= port <= 65535:
        raise ValueError("Use the port of your own local Ollama instance.")
    return httpx.AsyncClient(base_url=f"http://127.0.0.1:{port}", trust_env=False,
                             follow_redirects=False, timeout=45)


class _Report:
    """Keep counters and fixed codes only. No exception objects or message data."""
    def __init__(self):
        self.exec = ExecutionStatus()
        self.exec.stage = "preflight"
        self.started = time.monotonic()
        self.attempts = 0
        self.model_ms = 0
        self.confirmed = None
        self.reason = None
        self.http = None

    def issue(self, error):
        self.reason = error.reason
        self.http = error.http

    def summary(self, state):
        stage = self.exec.stage
        reason = self.reason if stage in ("preflight", "executor") and self.reason else stage
        return dict(state=state, stage=stage, reason=reason if state == "stopped" else None,
                    modelHttp=self.http if reason == "model_http" else None,
                    generationAttempts=self.attempts, generationMs=self.model_ms,
                    prepared=self.exec.prepared, desktopConfirmed=self.confirmed,
                    elapsedMs=int((time.monotonic() - self.started) * 1000))


class LocalTriage(AgentExecutor):
    def __init__(self, port, active=None, *, digest=None, report=None):
        self.port = port
        self.active = active
        self.digest = digest
        self.report = report if report is not None else _Report()

    async def ready(self):
        # Check local availability before consuming a request.
        try:
            async with _local(self.port) as client:
                self.digest = await asyncio.wait_for(_installed(client, self.digest), 12)
        except asyncio.TimeoutError:
            self.report.issue(_ModelIssue("model_timeout"))
            raise
        except _ModelIssue as error:
            self.report.issue(error)
            raise
        return self.digest

    async def execute(self, context, event_queue):
        text = context.get_user_input()
        if text not in SAMPLES:
            raise ValueError("Only the bundled synthetic questions are accepted.")
        await event_queue.enqueue_event(new_task_from_user_message(context.message))
        task = TaskUpdater(event_queue, context.task_id, context.context_id)
        await task.start_work()
        try:
            async with _local(self.port) as client:
                self.digest = await _installed(client, self.digest)
                # A cold metadata lookup can outlive a grant, even on a single request.
                try:
                    current = callable(self.active) and await asyncio.to_thread(self.active) is True
                except Exception:
                    current = False
                if not current:
                    raise _ModelIssue("permission")
                self.report.attempts += 1
                start = time.monotonic()
                try:
                    data = await _read(client, "/api/generate", json={
                        "model": MODEL, "stream": False, "think": False, "keep_alive": "1m",
                        "prompt": "Classify this ticket as billing, delivery or account. Reply with one label only.\n" + text,
                        "options": {"num_ctx": 1024, "num_predict": 12, "temperature": 0},
                    })
                finally:
                    self.report.model_ms += int((time.monotonic()-start)*1000)
            answer = data.get("response")
            if (data.get("done") is not True or data.get("model") != MODEL
                    or type(answer) is not str or answer.strip() not in LABELS
                    or type(data.get("eval_count")) is not int or not 0 < data["eval_count"] <= 12):
                raise _ModelIssue("model_result")
            answer = answer.strip()
        except _ModelIssue as error:
            self.report.issue(error)
            raise
        await task.add_artifact([Part(text=answer, media_type="text/plain")])
        await task.complete()

    async def cancel(self, context, event_queue):
        # The cancelled execute coroutine has closed the local HTTP stream.
        # Do not send text, reconnect or infer anything about model billing.
        await TaskUpdater(event_queue, context.task_id, context.context_id).cancel()


def _hint(reason):
    if reason in ("model_missing", "model_capability", "model_changed", "remote_model", "bad_response"):
        return "Check the installed local qwen3:8b tag and its metadata with --doctor."
    if reason in ("model_timeout", "model_http", "model_transport", "model_unreachable", "preflight"):
        return "Check the local Ollama service and run --doctor."
    if reason == "model_result":
        return "The response did not match the approved label and token limits."
    if reason == "deadline":
        return "Execution time ran out. Check local capacity."
    if reason == "input_policy":
        return "Use one of the three exact synthetic sentences in A2A.md."
    if reason == "permission":
        return "Permission could not be confirmed. Check the desktop grant and contact."
    if reason == "handoff":
        return "Desktop confirmation is incomplete. Inspect the signed history first."
    return "Check the desktop, grant, and A2A.md."


def _operate(args, report):
    digest = asyncio.run(LocalTriage(args.port, report=report).ready())
    if args.doctor:
        report.confirmed = 0
        return "ready", "Local qwen3:8b metadata OK. No desktop, task or generation requested."
    report.exec.stage = "desktop"

    def factory(active):
        return LocalTriage(args.port, active, digest=digest, report=report)

    controls = dict(allow=lambda text: text in SAMPLES,
                    release=lambda text, label: text in SAMPLES and label in LABELS,
                    status=report.exec)
    if args.listen:
        result = serve_executor_session(factory, max_jobs=args.listen[0], seconds=args.listen[1], **controls)
        report.confirmed = result["answered"]
        return result["reason"], json.dumps(result)
    if not args.json:
        print("Local model ready. Waiting for one approved example (120 s).", flush=True)
    serve_executor_factory_once(factory, **controls)
    report.confirmed = 1
    return "answered", "The relay accepted one encrypted label."


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--port", type=int, default=11434, help="Your local Ollama port (default 11434)")
    parser.add_argument("--json", action="store_true", help="Print one redacted local status record")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--doctor", action="store_true", help="Local metadata only. No desktop, claim or generation")
    mode.add_argument("--serve", action="store_true", help="Claim one approved sample and call Qwen3 locally")
    mode.add_argument("--listen", nargs=2, type=int, metavar=("MAX_JOBS","SECONDS"),
                      help="Process up to three approved synthetic tickets with local Qwen3")
    args = parser.parse_args()
    if not args.serve and not args.listen and not args.doctor:
        parser.print_help()
        return
    if args.listen and not (1 <= args.listen[0] <= 3 and 1 <= args.listen[1] <= 3600):
        parser.error("Choose 1–3 jobs and 1–3600 seconds")
    report = _Report()
    try:
        state, message = _operate(args, report)
    except (Exception, asyncio.CancelledError, KeyboardInterrupt):
        record = report.summary("stopped")
        if args.json:
            print(json.dumps(record))
        else:
            note = "" if report.exec.stage == "preflight" else " Check history before re-running."
            print("Stopped.", record["reason"], _hint(record["reason"]) + note, file=sys.stderr)
        return 1
    print(json.dumps(report.summary(state)) if args.json else message)
    return 0


if __name__ == "__main__":
    sys.exit(main())
