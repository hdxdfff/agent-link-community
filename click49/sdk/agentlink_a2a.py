"""One explicitly approved text exchange through an installed A2A Python executor.

No HTTP server, agent-card fetch, shell command, or remote destination selection.
Use trusted local executors only. This is a new local entry point: policies
normally installed in HTTP middleware do not run here.
"""
import asyncio
import inspect
import sys
from uuid import uuid4

from a2a.helpers import new_text_message
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.context import ServerCallContext
from a2a.server.events import EventQueue
from a2a.types import (
    CancelTaskRequest, Message, Role, SendMessageConfiguration, SendMessageRequest,
    Task, TaskArtifactUpdateEvent, TaskState, TaskStatusUpdateEvent,
)

if __package__:
    from .agentlink52 import serve_cancellable, serve_session
else:
    from agentlink52 import serve_cancellable, serve_session

SUBMITTED = TaskState.TASK_STATE_SUBMITTED
WORKING = TaskState.TASK_STATE_WORKING
COMPLETE = TaskState.TASK_STATE_COMPLETED


class ExchangeStopped(RuntimeError):
    """No releasable response. Do not retry an execution with uncertain effects."""


class ExecutionStatus:
    """Optional, local-only progress. A prepared answer is not evidence of delivery."""

    def __init__(self):
        self.stage = "desktop"
        self.prepared = 0


def _require(condition):
    if not condition:
        raise ExchangeStopped("Stopped. No approved text result.")


def _text(value, *, fragment=False):
    _require(type(value) is str and 0 < len(value.encode("utf-8")) <= 1400 and "\x00" not in value)
    _require(fragment or value.strip())
    return value


def _part(parts, *, fragment=False):
    _require(len(parts) == 1)
    p = parts[0]
    _require(p.WhichOneof("content") == "text" and not p.filename
             and p.media_type.lower() in ("", "text/plain") and not p.HasField("metadata"))
    return _text(p.text, fragment=fragment)


class _Output(EventQueue):
    """Reduce one ordered, bounded event stream. An error is permanent."""

    def __init__(self, ctx):
        self.task = ctx.task_id
        self.context = ctx.context_id
        self.request = ctx.message.message_id
        self.count = 0
        self.phase = None
        self.artifact = ""
        self.closed = False
        self.needs_last = False
        self.parts = ""
        self.result = None
        self.failed = False
        self.frozen = False

    def _message(self, message):
        _require(message.role == Role.ROLE_AGENT and message.message_id.strip()
                 and message.message_id != self.request and not message.reference_task_ids
                 and message.task_id in ("", self.task) and message.context_id in ("", self.context)
                 and not message.extensions and not message.HasField("metadata"))
        return _part(message.parts)

    def _piece(self, artifact, append=False, last=False):
        _require(not self.closed and artifact.artifact_id.strip() and not artifact.extensions
                 and not artifact.HasField("metadata"))
        if self.artifact:
            _require(append and artifact.artifact_id == self.artifact)
        else:
            _require(not append)
            self.artifact = artifact.artifact_id
        self.parts = _text(self.parts + _part(artifact.parts, fragment=True), fragment=True)
        self.closed = last
        # With a single artifact SDK 1.4 also uses False for an omitted last_chunk.
        self.needs_last = append and not last

    def _status(self, status):
        state = status.state
        _require(state in (SUBMITTED, WORKING, COMPLETE))
        _require(not (state == SUBMITTED and (self.phase == WORKING or self.artifact)))
        self.phase = state
        if state == COMPLETE:
            _require(not self.needs_last)
            if status.HasField("message"):
                _require(not self.artifact)
                self.result = self._message(status.message)
            else:
                self.result = _text(self.parts)

    async def enqueue_event(self, event):
        _require(not self.failed)
        self.failed = True
        self.count += 1
        _require(not self.frozen and self.result is None and self.count <= 64)
        _require(isinstance(event, (Message, Task, TaskStatusUpdateEvent, TaskArtifactUpdateEvent))
                 and event.ByteSize() <= 16384)
        if isinstance(event, Message):
            _require(self.count == 1)
            self.result = self._message(event)
        elif isinstance(event, Task):
            _require(self.count == 1 and event.id == self.task and event.context_id == self.context)
            _require(not event.artifacts or (event.status.state == COMPLETE and len(event.artifacts) == 1))
            if event.artifacts:
                self._piece(event.artifacts[0])
            self._status(event.status)
        else:
            _require(event.task_id == self.task and event.context_id == self.context)
            if isinstance(event, TaskStatusUpdateEvent):
                _require(self.phase is not None or event.status.state == SUBMITTED)
                self._status(event.status)
            else:
                _require(self.phase in (SUBMITTED, WORKING))
                self._piece(event.artifact, event.append, event.last_chunk)
        self.failed = False

    def finish(self):
        self.frozen = True
        _require(not self.failed and self.result is not None)
        return _text(self.result)


class _Discard(EventQueue):
    async def enqueue_event(self, event):
        # A cancellation notification cannot answer the original request.
        return None


def _request(text):
    message = new_text_message(_text(text), role=Role.ROLE_USER, media_type="text/plain")
    cfg = SendMessageConfiguration(accepted_output_modes=["text/plain"], history_length=0,
                                   return_immediately=False)
    return RequestContext(call_context=ServerCallContext(), task_id=str(uuid4()),
                          context_id=str(uuid4()), request=SendMessageRequest(
                              message=message, configuration=cfg))


async def _stop(executor, work, sink):
    sink.frozen = True
    if work.done():
        await asyncio.gather(work, return_exceptions=True)
        return
    work.cancel()
    cancel = RequestContext(call_context=ServerCallContext(), task_id=sink.task,
                            context_id=sink.context, request=CancelTaskRequest(id=sink.task))
    try:
        await asyncio.wait_for(executor.cancel(cancel, _Discard()), 2)
    except (Exception, asyncio.CancelledError):
        pass
    finally:
        await asyncio.gather(work, return_exceptions=True)


# The desktop now rechecks both authorities on every active() call. Leave room
# for delivery and final approval within the relay's request budget.
async def _run(executor, text, active, budget, interval=4.0, *, status=None):
    if status is None:
        status = ExecutionStatus()
    status.stage = "executor"
    ctx = _request(text)
    sink = _Output(ctx)
    clock = asyncio.get_running_loop().time
    deadline = clock() + budget
    work = asyncio.create_task(executor.execute(ctx, sink))

    def remaining():
        left = deadline - clock()
        if left <= 0:
            status.stage = "deadline"
            raise ExchangeStopped("Execution budget expired.")
        return left

    def check_permission():
        # A transport timeout inside active() is an unconfirmed grant.
        # Only the outer timer owns the executor's remaining time budget.
        try:
            return active() is True
        except Exception:
            return False

    try:
        while not work.done():
            done, _ = await asyncio.wait({work}, timeout=min(interval, remaining()))
            if not done:
                _require(not sink.failed)
                status.stage = "permission"
                try:
                    left = remaining()
                    _require(await asyncio.wait_for(asyncio.to_thread(check_permission), left) is True)
                except asyncio.TimeoutError:
                    # A timer can fire before the next monotonic clock tick.
                    # Stop immediately, even if another sample shows time left.
                    status.stage = "deadline"
                    raise ExchangeStopped("Execution budget expired.") from None
                status.stage = "executor"
        remaining()
        _require(not work.cancelled())
        await work
        status.stage = "task_result"
        return sink.finish()
    finally:
        await _stop(executor, work, sink)


def _executor(executor):
    if not isinstance(executor, AgentExecutor) or not all(
        inspect.iscoroutinefunction(f) for f in (executor.execute, executor.cancel)
    ):
        raise TypeError("Expected a trusted async A2A AgentExecutor")
    return executor


def _checked_handler(factory, allow, release, timeout, budget, *, status=None, check_factory=False):
    if status is None:
        status = ExecutionStatus()
    elif type(status) is not ExecutionStatus:
        raise TypeError("Expected an ExecutionStatus")
    if not callable(factory) or inspect.iscoroutinefunction(factory):
        raise TypeError("Provide a synchronous factory taking an active check")
    if not all(callable(f) and not inspect.iscoroutinefunction(f) for f in (allow, release)):
        raise TypeError("Provide explicit local input and output rules")
    if not (type(timeout) is int and 1 <= timeout <= 3600 and type(budget) is int and 1 <= budget <= 120):
        raise ValueError("Wait 1–3600 seconds, execution 1–120 seconds")
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        pass
    else:
        raise RuntimeError("Run in a dedicated process outside an existing event loop")

    def handle(text, active):
        try:
            status.stage = "input_policy"
            _require(allow(_text(text)) is True)
            status.stage = "permission"
            _require(active() is True)
            status.stage = "factory"
            executor = _executor(factory(active))
            if check_factory:
                status.stage = "permission"
                _require(active() is True)
            answer = asyncio.run(_run(executor, text, active, budget, status=status))
            status.stage = "permission"
            _require(active() is True)
            status.stage = "output_policy"
            _require(release(text, answer) is True)
            status.prepared += 1
            status.stage = "handoff"
            return answer
        except (Exception, asyncio.CancelledError):
            # No task body, backend trace, path or model output crosses the adapter.
            raise ExchangeStopped("Stopped. Check input, grant, budget and result policy.") from None

    return handle


def serve_executor_once(executor: AgentExecutor, *, allow, release, timeout=120, budget=60, status=None):
    """Return the job ID after one approved response. Both policies must return literal True."""
    _executor(executor)
    handle = _checked_handler(lambda active: executor, allow, release, timeout, budget, status=status)
    return serve_cancellable(handle, timeout)


def serve_executor_factory_once(factory, *, allow, release, timeout=120, budget=60, status=None):
    """Give a single executor its own active() callback for last-moment permission checks."""
    handle = _checked_handler(factory, allow, release, timeout, budget, status=status, check_factory=True)
    return serve_cancellable(handle, timeout)


def serve_executor_session(factory, *, allow, release, max_jobs, seconds=120, budget=60, status=None):
    """Create one trusted executor per approved input. The factory receives active()."""
    handle = _checked_handler(factory, allow, release, seconds, budget, status=status, check_factory=True)
    return serve_session(handle, max_jobs=max_jobs, seconds=seconds)


class CountBytes(AgentExecutor):
    """Illustrative text-only executor. Neither the example nor its check invokes a model."""

    async def execute(self, context, event_queue):
        size = len(context.get_user_input().encode("utf-8"))
        await event_queue.enqueue_event(new_text_message(
            f"{size} UTF-8 bytes", context_id=context.context_id, task_id=context.task_id))

    async def cancel(self, context, event_queue):
        pass


def main():
    import argparse
    from importlib.metadata import version

    parser = argparse.ArgumentParser(description="Text-only A2A executor for one desktop grant.", allow_abbrev=False)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="Local synthetic example, no desktop or network")
    mode.add_argument("--serve", action="store_true", help="Claim one desktop request. Exact input: Hello, Agent Link!")
    mode.add_argument("--listen", nargs=2, type=int, metavar=("MAX_JOBS","SECONDS"),
                      help="Answer up to three exact Hello, Agent Link! requests under one approval")
    args = parser.parse_args()
    if args.check:
        result = asyncio.run(_run(CountBytes(), "Hello, Agent Link!", lambda: True, 3))
        _require(result == "18 UTF-8 bytes")
        print(f"Local A2A SDK {version('a2a-sdk')} OK. {result}. No desktop, network or model used.")
    elif args.listen:
        import json
        result = serve_executor_session(lambda active: CountBytes(), max_jobs=args.listen[0], seconds=args.listen[1],
                                        allow=lambda text: text == "Hello, Agent Link!",
                                        release=lambda text, answer: answer == "18 UTF-8 bytes")
        print(json.dumps(result))
    elif args.serve:
        print("Waiting for one approved desktop request (120 s).", flush=True)
        serve_executor_once(CountBytes(), allow=lambda text: text == "Hello, Agent Link!",
                            release=lambda text, answer: answer == "18 UTF-8 bytes")
        print("The relay accepted the encrypted response.")
    else:
        parser.print_help()


if __name__ == "__main__":
    try:
        main()
    except Exception:
        sys.exit("Stopped. Check the active desktop grant and A2A.md. No automatic execution retry.")
