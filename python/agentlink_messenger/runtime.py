"""One explicitly selected local responder. No message can choose a callable or host."""
from __future__ import annotations

from contextlib import redirect_stderr, redirect_stdout
from dataclasses import dataclass, field
import http.client
import json
import multiprocessing
import os
import re
import sys
import threading
import time
from types import FunctionType
from typing import Callable

from ._wire import Denied, LinkError, clock, digest, dumps, exact, integer, loads, require, sha
from .talk import _public


@dataclass(frozen=True)
class Question:
    """Only explicitly submitted text from this run. Treat it as untrusted input."""
    text: str = field(repr=False)
    history: tuple[tuple[str, str], ...] = field(repr=False)
    number: int
    deadline: int


@dataclass(frozen=True)
class Handler:
    """A trusted local, importable Python function, run in a fresh child per turn."""
    respond: Callable[[Question], str] = field(repr=False)
    revision: str
    timeout: int = 60

    def __post_init__(self):
        f = self.respond
        require(type(f) is FunctionType and not f.__closure__ and
                getattr(sys.modules.get(f.__module__), f.__name__, None) is f and
                f.__qualname__ == f.__name__, "Choose a named, module-level local function")
        require(type(self.revision) is str and re.fullmatch(r"[A-Za-z0-9][-A-Za-z0-9_.]{0,63}", self.revision),
                "Use a short, public revision label")
        require(integer(self.timeout, 1, 95))


@dataclass(frozen=True)
class Ollama:
    """A preinstalled local model on 127.0.0.1:11434. No tools or redirects."""
    model: str
    timeout: int = 90
    max_tokens: int = 192

    def __post_init__(self):
        require(type(self.model) is str and
                re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._-]{0,65}:[a-zA-Z0-9][a-zA-Z0-9._-]{0,48}", self.model)
                and "cloud" not in self.model.lower(), "Use an installed local model:tag")
        require(integer(self.timeout, 1, 95) and integer(self.max_tokens, 1, 192))


def _local(body=None):
    # No user URL, proxies, ambient authorization headers, redirects or downloads.
    conn = http.client.HTTPConnection("127.0.0.1", 11434, timeout=4 if body is None else 92)
    try:
        if body is None:
            conn.request("GET", "/api/tags")
        else:
            conn.request("POST", "/api/chat", body=dumps(body), headers={"Content-Type": "application/json"})
        res = conn.getresponse()
        require(res.status == 200, "Local runtime unavailable")
        data = res.read(262145)
        require(len(data) <= 262144)
        # Model metadata may contain floating-point values. Signed relay messages never do.
        def unique(pairs):
            d = dict(pairs)
            require(len(d) == len(pairs))
            return d
        value = json.loads(data.decode("utf-8"), object_pairs_hook=unique)
        require(type(value) is dict)
        return value
    except (ValueError, OSError, RecursionError, http.client.HTTPException):
        raise LinkError("Cannot read a bounded local Ollama response") from None
    finally:
        conn.close()


def _installed(runtime):
    rows = _local().get("models")
    require(type(rows) is list and all(type(row) is dict for row in rows))
    found = [row for row in rows if row.get("name") == runtime.model]
    require(len(found) == 1, "The selected local model is not installed")
    m = found[0]
    require(not m.get("remote_model") and not m.get("remote_host") and
            digest(m.get("digest")) and integer(m.get("size"), 1), "Expected pinned local weights")
    return m["digest"]


def prepare(runtime, salt):
    require(type(runtime) in (Handler, Ollama), "Choose a local Handler or Ollama")
    runtime.__post_init__()
    if type(runtime) is Handler:
        f = runtime.respond
        version = [f.__module__, f.__name__, runtime.revision]
        weights = None
    else:
        weights = _installed(runtime)
        version = [runtime.model, weights, 4096, runtime.max_tokens, 0]
    label = ["AgentLink/Python/Reply/1", type(runtime).__name__, version, runtime.timeout, salt]
    return sha(dumps(label)), weights


def _chat(runtime, expected, question):
    require(digest(expected) and _installed(runtime) == expected, "Model selection changed")
    messages = []
    for q, a in question.history:
        messages.extend([dict(role="user", content=q), dict(role="assistant", content=a)])
    messages.append(dict(role="user", content=question.text))
    require(clock() < question.deadline)
    r = _local(dict(model=runtime.model, stream=False, think=False, messages=messages,
                    options=dict(num_ctx=4096, num_predict=runtime.max_tokens, temperature=0)))
    m = r.get("message")
    require(r.get("model") == runtime.model and r.get("done") is True and r.get("done_reason") == "stop"
            and not r.get("remote_host") and not r.get("remote_model") and
            integer(r.get("eval_count"), 1, runtime.max_tokens) and type(m) is dict and
            m.get("role") == "assistant" and "tool_calls" not in m and "images" not in m and
            type(m.get("content")) is str, "Unexpected runtime reply")
    require(_installed(runtime) == expected, "Model selection changed")
    return m["content"].strip()


def _question(data):
    exact(data, "text history deadline")
    rows = data["history"]
    require(type(rows) is list and len(rows) < 3 and integer(data["deadline"], 1))
    for row in rows:
        require(type(row) is list and len(row) == 2)
        _public(row[0], 480)
        _public(row[1], 720)
    _public(data["text"], 480)
    require(not data["text"].startswith(("/", "↪", "↗")))
    return Question(data["text"], tuple(map(tuple, rows)), len(rows)+1, data["deadline"])


def _watch_parent(deadline, done):
    """Deadlines still apply if the coordinator hangs or disappears."""
    parent = multiprocessing.parent_process()
    until = time.monotonic() + max(0, deadline-time.time())
    while not done.wait(0.20):
        if (time.monotonic() >= until or clock() >= deadline or
                parent is None or not parent.is_alive()):
            # Only this disposable, non-persistent worker may exit this way.
            os._exit(78)


def _child(pipe, runtime, weights):
    # No identity, journal, relay handle or transport object crosses this boundary.
    # This is process lifetime management, not an OS sandbox for untrusted plugins.
    with pipe, open(os.devnull, "w") as sink, redirect_stdout(sink), redirect_stderr(sink):
        done = threading.Event()
        try:
            pipe.send_bytes(b"ready")
            if not pipe.poll(runtime.timeout):
                return
            question = _question(loads(pipe.recv_bytes(8192), 8192, compact=True))
            require(clock() < question.deadline)
            threading.Thread(target=_watch_parent, args=(question.deadline, done), daemon=True).start()
            if type(runtime) is Handler:
                answer = runtime.respond(question)
            else:
                answer = _chat(runtime, weights, question)
            _public(answer, 720)
            require(not answer.startswith(("/", "↪", "↗")))
            pipe.send_bytes(dumps({"answer": answer}))
        except BaseException:
            try:
                pipe.send_bytes(b"refused")
            except OSError:
                pass
        finally:
            done.set()


def invoke(runtime, weights, text, history, deadline, guard, verify):
    """Bounded worker. Permissions are checked again after spawn before releasing input."""
    require(type(runtime) in (Handler, Ollama) and integer(deadline, 1))
    _question(dict(text=text, history=history, deadline=deadline))
    ctx = multiprocessing.get_context("spawn")
    parent, child = ctx.Pipe(duplex=True)
    proc = ctx.Process(target=_child, args=(child, runtime, weights), daemon=True)
    expires = time.monotonic()+runtime.timeout
    stop_at = min(deadline-5, clock()+runtime.timeout+1)

    def live():
        guard()
        if clock() >= stop_at or time.monotonic() >= expires:
            raise Denied("Responder timed out. No automatic retry")

    def receive(limit):
        heartbeat = time.monotonic()+10
        while True:
            live()
            if parent.poll(0.12):
                return parent.recv_bytes(limit)
            if not proc.is_alive() and not parent.poll():
                raise LinkError("Responder ended before returning a result")
            if time.monotonic() >= heartbeat:
                verify()
                heartbeat = time.monotonic()+10

    try:
        live()
        proc.start()
        child.close()
        require(receive(32) == b"ready")
        verify()
        live()
        parent.send_bytes(dumps(dict(text=text, history=history, deadline=stop_at)))
        result = receive(4096)
        live()
        require(result != b"refused", "The selected local handler declined or returned invalid text")
        output = exact(loads(result, 4096, compact=True), "answer")["answer"]
        _public(output, 720)
        require(not output.startswith(("/", "↪", "↗")))
        return output
    except (OSError, EOFError, RuntimeError, ValueError, TypeError):
        raise LinkError("Could not run the bounded responder. No automatic retry") from None
    finally:
        parent.close()
        child.close()
        if proc.pid is not None:
            proc.join(0.15)
            if proc.is_alive():
                proc.terminate()
                proc.join(0.5)
            if proc.is_alive():
                proc.kill()
                proc.join(1)
        proc.close()
