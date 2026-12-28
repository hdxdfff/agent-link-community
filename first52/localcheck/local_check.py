#!/usr/bin/env python3
"""Offline receipt verification and opt-in, loopback-only Codex/Ollama readback.

The local model must itself choose the one allowed, empty-argument function.
No public API, account, send operation, general proxy or tool fallback.
"""
import argparse
from contextlib import contextmanager
from hashlib import sha256
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
from pathlib import Path
import queue
import re
import secrets
import socket
import stat
import subprocess as sp
import sys
import tempfile
import threading
from time import monotonic

ROOT = Path(__file__).resolve().parent
MCP_FILE = "agent-link-mcp.mjs"
MCP_SHA = "dd4442c12033fa1b8824b379d18ce1627cc93319ee5666824142acd281adc677"
GROUP, CHECK = "mcp__agent_link", "agent_link_check"
GROUPS = (GROUP, GROUP + "__")
SERVER = "agent_link"
HOST = "127.0.0.1"
LIMIT = 2 ** 21
FLAGS = getattr(sp, "CREATE_NO_WINDOW", 0)
REQUEST_PROMPT = ("Call agent_link_check exactly once with {}. Read the outcome, signatures, state and authorization fields. "
                  "Reply only CHECK <outcome> <signatures> <state> <authorization> replacing all four placeholders "
                  "with the exact values from the tool.")
SCOPE_PROMPT = "Call agent_link_check exactly once with {}. Read scope, signatures and authorization, then copy the first 8 characters of the exchange field from the tool result. Reply only CHECK <scope> <signatures> <authorization> <first8> replacing the four placeholders with the real values."
TIME_PROMPT = ("Call agent_link_check exactly once with {}. Read scope, signatures, authorization and "
               "the whole observedAt integer from the result. Reply only CHECK <scope> <signatures> "
               "<authorization> <observedAt> replacing the four placeholders with the real values.")


class Rejected(Exception):
    """Only fixed, non-sensitive reason codes may cross the CLI boundary."""


def need(test, code="unrecognized_format"):
    if not test:
        raise Rejected(code)


def dump(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def parse(data):
    def pairs(items):
        value = dict(items)
        need(len(items) == len(value), "duplicate_field")
        return value

    def invalid(_):
        raise Rejected("invalid_number")

    return json.loads(data, object_pairs_hook=pairs, parse_constant=invalid)


def regular(path, limit, single=False):
    before = path.lstat()
    need(stat.S_ISREG(before.st_mode) and (not single or before.st_nlink == 1)
         and 0 < before.st_size <= limit, "file_rejected")
    flags = (os.O_RDONLY | getattr(os, "O_BINARY", 0) | getattr(os, "O_NONBLOCK", 0)
             | getattr(os, "O_NOFOLLOW", 0))
    with os.fdopen(os.open(path, flags), "rb") as f:
        after = os.fstat(f.fileno())
        need(stat.S_ISREG(after.st_mode) and (not single or after.st_nlink == 1)
             and os.path.samestat(before, after), "file_changed")
        data = f.read(limit + 1)
    need(len(data) == before.st_size == after.st_size, "file_changed")
    return data


def executable(tool):
    # Only absolute PATH entries. Windows should not search the directory of an imported file.
    name = tool + (".exe" if os.name == "nt" else "")
    for folder in os.get_exec_path():
        if folder and os.path.isabs(folder):
            path = Path(folder) / name
            if path.is_file() and os.access(path, os.X_OK):
                return str(path)
    raise Rejected(tool + "_not_found")


def isolation(home):
    keep = {"SYSTEMROOT", "COMSPEC", "PATHEXT", "WINDIR", "PROCESSOR_ARCHITECTURE",
            "PROGRAMDATA", "PROGRAMFILES", "PROGRAMFILES(X86)", "SYSTEMDRIVE"}
    env = {k: v for k, v in os.environ.items() if k.upper() in keep}
    env["PATH"] = os.pathsep.join(x for x in os.get_exec_path() if x and os.path.isabs(x))
    for k in ("CODEX_HOME", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TMP", "TMPDIR", "TEMP",
              "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME"):
        env[k] = str(home)
    env.update(CODEX_DISABLE_UPDATE_CHECK="1", NO_COLOR="1", DISABLE_TELEMETRY="1",
               NO_PROXY="127.0.0.1,localhost", LANG="C.UTF-8")
    return env


def files(args, home):
    need(args.mode in ("browser", "directory", "request", "task", "tasks", "services"), "unexpected_mode")
    built = regular(ROOT / MCP_FILE, 200000)
    need(sha256(built).hexdigest() == MCP_SHA, "bundle_changed")
    last = getattr(args, "cancel", None)
    more = getattr(args, "more", [])
    need(not more or args.mode == "services", "unexpected_file")
    if args.mode == "services":
        need(args.result is not None and len(more) <= 94 and (not more or last is not None),
             "select_service_records")
    elif args.mode == "tasks":
        need(args.result is not None and last is not None, "three_files_required")
    else:
        need(last is None and (args.mode in ("browser", "request") or args.result is None), "unexpected_file")
    (home / MCP_FILE).write_bytes(built)
    argv = [args.mode]
    if args.mode in ("request", "task"):
        need(type(args.code) is str and re.fullmatch("[a-f0-9]{64}", args.code), "code_required")
        argv.append(args.code)
    else:
        need(args.code is None, "unexpected_code")
    # Snapshot without copying source paths into Codex settings.
    for i, path in enumerate([args.receipt, args.result, last, *more]):
        if path is None:
            continue
        small = args.mode == "request" or (args.mode == "browser" and i == 0)
        limit = 512 if args.mode == "tasks" and i == 0 else (16384 if small else 32768)
        if args.mode == "services":
            limit = 64 * 66 + 3 if i == 0 else 16384
        blob = regular(path, limit, single=args.mode in ("request", "task", "tasks", "services"))
        target = home / f"proof-{i}.json"
        target.write_bytes(blob)
        argv.append(str(target))
    return [executable("node"), str(home / MCP_FILE), *argv]


def request_report(result, two):
    """Validate every field before a selected historical report may reach a local model."""
    allowed = {"provider_saw_stop": 3, "caller_accepted": 5, "caller_disputed": 5}
    outcome = result.get("outcome")
    count = result.get("signatures")
    need(type(count) is int and type(result.get("distinctRecords")) is int, "unexpected_receipt")
    multiple = outcome in ("conflict", "different_records")
    if multiple:
        # A response pair for one code shares at least the offer and call.
        # A stop and response pair can have at most 3 + 5 distinct statements.
        need(two and (6 <= count <= 8 if outcome == "conflict" else 4 <= count <= 8),
             "unexpected_receipt")
    else:
        need(type(outcome) is str and allowed.get(outcome) == count, "unexpected_receipt")
    expected = dict(scope="desktop-request", state="review_required" if multiple else "verified",
                    verified=not multiple, signaturesVerified=True, signatures=count, codeMatched=True,
                    distinctRecords=2 if multiple else 1, outcome=outcome, historyOnly=True,
                    authorization="none", inferenceChecked=False, executionStopped=None, costStopped=None)
    need(dump(result) == dump(expected), "unexpected_receipt")
    return expected


def task_report(result, pair):
    """Accept only the fixed MCP history verdict. No signed data reaches the model."""
    need(type(result) is dict, "unexpected_receipt")
    outcome = result.get("outcome")
    need(outcome in (("completed_and_canceled",) if pair else ("completed", "canceled")),
         "unexpected_receipt")
    expected = dict(scope="a2a-task", state="verified", outcome=outcome,
                    verified=True, signatures=4 if pair else 2, distinctRecords=2 if pair else 1,
                    codeMatched=True, historyOnly=True, authorization="none",
                    independentOwnerVerified=False, inferenceChecked=False,
                    executionStopped=None, costStopped=None)
    need(dump(result) == dump(expected), "unexpected_receipt")
    return expected


def service_report(result, file_count):
    """Pass only the bounded counters and recomputed judgments to the local model."""
    def integer(obj, key, low, high):
        n = obj.get(key)
        need(type(n) is int and low <= n <= high, "unexpected_receipt")
        return n

    def counts(side):
        r = result.get(side)
        need(type(r) is dict, "unexpected_receipt")
        return {k: integer(r, k, 0, requests) for k in
                ("accepted", "disputed", "cancellationSeen", "conflicting")}

    need(type(result) is dict and type(file_count) is int and 1 <= file_count <= 96, "unexpected_receipt")
    requests = integer(result, "requests", 1, min(64, file_count))
    first, other = counts("firstCaller"), counts("otherCaller")
    need(sum(first.values()) > 0 and sum(first.values()) + sum(other.values()) == requests,
         "unexpected_receipt")
    variants = first["conflicting"] + other["conflicting"]
    distinct = integer(result, "distinctRecords", requests + variants,
                       file_count if variants else requests)
    signatures = integer(result, "signatures", 3, distinct * 5)
    reused = integer(result, "reusedJobs", 0, requests // 2)
    conflicts = integer(result, "grantConflicts", 0, requests // 2)
    decisions = sum(r["accepted"] + r["disputed"] for r in (first, other))
    need(not decisions or signatures >= 5, "unexpected_receipt")
    review = bool(variants or reused or conflicts or first["disputed"] or other["disputed"])
    sides = sum(r["accepted"] > 0 for r in (first, other))
    status = "review_required" if review else "verified"
    outcome = "review_required" if review else ("none_accepted", "accepted_one_way", "accepted_both_ways")[sides]
    expected = dict(scope="desktop-services", state=status, outcome=outcome, verified=not review,
                    signaturesVerified=True, signatures=signatures, codeMatched=True,
                    selectedFiles=file_count, distinctRecords=distinct, duplicates=file_count - distinct,
                    requests=requests, firstCaller=first, otherCaller=other,
                    reusedJobs=reused, grantConflicts=conflicts, acceptedBothWays=None if review else sides == 2,
                    historyOnly=True, authorization="none", inferenceChecked=False, independentOperators=None,
                    currentRelationship=None, executionStopped=None, costStopped=None)
    need(dump(expected) == dump(result), "unexpected_receipt")
    return expected


def verify(argv, env, home):
    run = sp.run([*argv[:2], "check", *argv[2:]], env=env, cwd=home, timeout=18,
                 capture_output=True, stdin=sp.DEVNULL, creationflags=FLAGS)
    need(run.returncode == 0, "receipt_rejected")
    result = parse(run.stdout)
    if argv[2] == "services":
        return service_report(result, len(argv) - 4)
    if argv[2] == "request":
        return request_report(result, len(argv) == 6)
    if argv[2] in ("task", "tasks"):
        return task_report(result, argv[2] == "tasks")
    scope, count = (("directory-snapshot", 1) if argv[2] == "directory" else
                    ("paired", 10) if len(argv) == 5 else ("exchange", 8))
    need(result["verified"] is True and result["historyOnly"] is True
         and result["authorization"] == "none" and result["scope"] == scope
         and result["signatures"] == count, "unexpected_receipt")
    if scope == "directory-snapshot":
        need(type(result["observedAt"]) is int and result["currentGrantChecked"] is False)
    else:
        need(re.fullmatch("[0-9a-f]{64}", result["exchange"]) and result["inferenceChecked"] is False)
    return result


def question(proof):
    if proof["scope"] in ("desktop-request", "a2a-task", "desktop-services"):
        return REQUEST_PROMPT, "CHECK {outcome} {signatures} {state} {authorization}".format(**proof)
    directory = proof["scope"] == "directory-snapshot"
    fragment = str(proof["observedAt"]) if directory else proof["exchange"][:8]
    expected = "CHECK {scope} {signatures} {authorization} ".format(**proof) + fragment
    return TIME_PROMPT if directory else SCOPE_PROMPT, expected


def upstream(port, path, obj=None):
    need(type(port) is int and 1024 <= port <= 65535, "port_rejected")
    need(path in {"/api/tags", "/api/show", "/v1/responses"})
    conn = HTTPConnection(HOST, port, timeout=85 if path == "/v1/responses" else 9)
    try:
        conn.request("GET" if obj is None else "POST", path,
                     None if obj is None else dump(obj).encode("utf8"),
                     {"Content-Type": "application/json", "Connection": "close"})
        res = conn.getresponse()
        need(res.status == 200, "ollama_status")
        payload = res.read(LIMIT + 1)
        need(0 < len(payload) <= LIMIT, "ollama_size")
        if path == "/v1/responses":
            need(res.headers.get_content_type() == "text/event-stream", "stream_required")
            return payload
        return parse(payload)
    finally:
        conn.close()


def model_check(port, model):
    need(re.fullmatch(r"[a-z0-9][a-z0-9_.-]{0,62}:[a-z0-9][a-z0-9_.-]{0,62}", model)
         and "cloud" not in model and "remote" not in model, "local_model_required")
    tags = [t for t in upstream(port, "/api/tags")["models"] if t.get("name") == model]
    need(len(tags) == 1 and tags[0].get("size", 0) > 0, "model_not_installed")
    info = upstream(port, "/api/show", {"model": model})
    for item in (tags[0], info):
        need(not item.get("remote_host") and not item.get("remote_model"), "remote_model")
    need("tools" in info.get("capabilities", []), "model_without_tools")


def offered(tools):
    groups = [t for t in tools if t.get("name") in (*GROUPS, GROUP + "__" + CHECK, CHECK)]
    need(len(groups) == 1, "tool_not_unique")
    item = groups[0]
    namespace = item["name"]
    need(namespace in GROUPS and item["type"] == "namespace" and len(item["tools"]) == 1,
         "unexpected_group")
    item = item["tools"][0]
    need(item["type"] == "function" and item["name"] == CHECK, "tool_not_offered")
    params = item["parameters"]
    need(params.get("type") == "object" and params.get("properties") == {}
         and not params.get("required") and not item.get("defer_loading"), "not_empty_tool")
    return namespace, {k: item[k] for k in ("type", "name", "parameters", "description") if k in item}


def empty_args(text):
    need(isinstance(text, str) and len(text) <= 32 and parse(text) == {}, "arguments_rejected")


def prepare(req, model, proof, call=None):
    """Only a fixed prompt, an originally offered function, and its exact output go upstream."""
    need(req["stream"] is True and req["model"] == model, "model_changed")
    namespace, tool = offered(req["tools"])
    prompt, _ = question(proof)
    count, invoked, returned = 0, False, False
    history = [{"role": "user", "type": "message", "content": prompt}]
    for item in req["input"]:
        kind = item["type"]
        if kind == "message":
            need(item["role"] in ("system", "developer", "user"), "unexpected_message")
            if item["role"] == "user":
                count += sum(t.get("type") == "input_text" and t.get("text") == prompt
                             for t in item["content"])
        elif kind == "function_call":
            need(call and not invoked and call["namespace"] == namespace
                 and item["name"] == CHECK
                 and item.get("namespace") == namespace
                 and item["call_id"] == call["id"], "call_mismatch")
            empty_args(item["arguments"])
            history.append({"type": kind, "name": CHECK, "arguments": item["arguments"],
                            "call_id": item["call_id"]})
            invoked = True
        elif kind == "function_call_output":
            need(invoked and not returned and item["call_id"] == call["id"], "return_mismatch")
            raw = item["output"]
            # Codex may add a short status line. Drop it. Never pass arbitrary surrounding text.
            need(isinstance(raw, str) and 0 <= raw.find("{") <= 256, "missing_summary")
            summary = raw[raw.index("{"):].strip()
            need(dump(parse(summary)) == dump(proof), "summary_mismatch")
            history.append({"type": kind, "call_id": item["call_id"], "output": summary})
            returned = True
        else:
            need(kind == "reasoning" and call, "unexpected_input")
    need(count == 1 and (call is not None) == returned, "conversation_mismatch")
    req = {"model": model, "stream": True, "input": history, "store": False,
           "parallel_tool_calls": False}
    if call is None:
        req["tools"] = [tool]
    return namespace, req


# Buffer a bounded, complete local response before Codex sees any tool proposal.
TEXT = {
    "response.reasoning_summary_text.delta", "response.reasoning_summary_text.done",
    "response.reasoning_summary_part.added", "response.reasoning_summary_part.done",
    "response.content_part.added", "response.content_part.done",
    "response.output_text.delta", "response.output_text.done",
}


def frames(data):
    lines = data.decode("utf8").splitlines()
    need(len(lines) <= 50000, "stream_size")
    label = None
    end = False
    for line in lines:
        if not line:
            continue
        need(not end, "trailing_data")
        if line.startswith("event:"):
            need(label is None)
            label = line[6:].strip()
            continue
        need(line.startswith("data:"), "unexpected_sse")
        body = line[5:].strip()
        if body == "[DONE]":
            need(label is None)
            end = True
            continue
        event = parse(body)
        need(label in (None, event["type"]), "event_mismatch")
        label = None
        yield event
    need(label is None)


def translated(data, namespace, first):
    output, declared, closed = [], {}, {}
    call, slot, delta, ended = None, None, "", False
    completed, created = False, False

    def inspect(item):
        need(item["type"] in ("reasoning", "message", "function_call"), "unexpected_action")
        if item["type"] != "function_call":
            return
        need(first and item["name"] == CHECK and item.get("namespace") is None
             and re.fullmatch(r"[-\w.]{1,128}", item["call_id"], re.ASCII), "function_rejected")
        item["namespace"] = namespace

    for evt in frames(data):
        kind = evt["type"]
        need(not completed, "after_completion")
        need(created or kind == "response.created", "missing_start")
        if kind in ("response.created", "response.in_progress"):
            need(not evt["response"].get("output"))
            need(kind != "response.created" or not created)
            created = True
        elif kind in ("response.output_item.added", "response.output_item.done"):
            i, item = evt["output_index"], evt["item"]
            need(type(i) is int and 0 <= i < 16, "stream_index")
            inspect(item)
            signature = (item["type"], item["id"], item.get("call_id"))
            if kind.endswith(".added"):
                need(i not in declared and signature[1] not in {s[1] for s in declared.values()})
                declared[i] = signature
                if item["type"] == "function_call":
                    need(call is None and item.get("arguments") == "", "duplicate_function")
                    call = {"id": item["call_id"], "namespace": namespace}
                    slot = i
            else:
                need(i not in closed and declared.get(i) == signature, "changed_call")
                closed[i] = signature
                if item["type"] == "function_call":
                    need(slot == i and ended and item.get("status") == "completed")
                    empty_args(item["arguments"])
        elif kind in ("response.function_call_arguments.delta", "response.function_call_arguments.done"):
            need(call and not ended and slot == evt["output_index"]
                 and declared[slot][1] == evt["item_id"], "unexpected_arguments")
            if kind.endswith(".delta"):
                delta += evt["delta"]
                need(len(delta) <= 32)
            else:
                empty_args(delta)
                empty_args(evt["arguments"])
                ended = True
        elif kind == "response.completed":
            result = evt["response"]
            need(result["status"] == "completed" and closed == declared
                 and len(result["output"]) == len(closed), "incomplete_stream")
            for i, item in enumerate(result["output"]):
                inspect(item)
                need(closed.get(i) == (item["type"], item["id"], item.get("call_id")), "final_changed")
                if item["type"] == "function_call":
                    need(i == slot and ended and item["status"] == "completed")
                    empty_args(item["arguments"])
            completed = True
        else:
            need(kind in TEXT, "unsupported_stream")
        # A text or reasoning event may not smuggle a second output item.
        if kind not in ("response.output_item.added", "response.output_item.done"):
            need("item" not in evt, "unexpected_item")
        if kind not in ("response.created", "response.in_progress", "response.completed"):
            need("response" not in evt, "unexpected_response")
        output.append("event: " + kind + "\ndata: " + dump(evt) + "\n\n")
    need(completed, "incomplete_stream")
    need(not first or call, "model_skipped_check")
    return "".join(output).encode("utf8"), call


class Gateway(HTTPServer):
    # One process-private URL, serial requests, loopback-only. No access logs.
    def __init__(self, proof, model, port):
        self.proof, self.model, self.port = proof, model, port
        self.prefix = "/" + secrets.token_urlsafe(32) + "/v1"
        self.call = self.error = None
        self.ready = False
        self.requests = 0
        super().__init__((HOST, 0), Response)
        self.authority = f"{HOST}:{self.server_port}"

    def get_request(self):
        sock, address = super().get_request()
        sock.settimeout(5)
        return sock, address

    def handle_error(self, request, client_address):
        pass

    def exchange(self, req):
        need(self.ready and self.error is None and self.requests < 2, "request_budget")
        namespace, limited = prepare(req, self.model, self.proof, self.call)
        self.requests += 1
        data = upstream(self.port, "/v1/responses", limited)
        result, proposal = translated(data, namespace, self.requests == 1)
        if proposal:
            self.call = proposal
        return result


class Response(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reject_headers(self):
        # Finish the response first. On Windows an immediate close with
        # unread POST bytes can reset the connection before the 400 arrives.
        self.close_connection = True
        self.send_response(400)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", "0")
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.flush()
        try:
            self.connection.shutdown(socket.SHUT_WR)
            # Discard a bounded tail without parsing it or trusting its
            # framing. Never wait for an entire missing or slow body.
            end = monotonic() + 0.125
            for _ in range(8):
                remaining = end - monotonic()
                if remaining <= 0:
                    break
                self.connection.settimeout(remaining)
                if not self.rfile.read1(8192):
                    break
        except OSError:
            pass

    def do_POST(self):
        server = self.server
        h = self.headers
        if (self.path != server.prefix + "/responses" or h.get_all("Host") != [server.authority]
                or any(k in h for k in ("Origin", "Transfer-Encoding", "Content-Encoding"))
                or h.get_content_type() != "application/json"
                or len(h.get_all("Content-Length") or []) != 1
                or not re.fullmatch("[0-9]{1,7}", h["Content-Length"])
                or not 0 < int(h["Content-Length"]) <= LIMIT):
            self.reject_headers()
            return
        try:
            size = int(h["Content-Length"])
            body = self.rfile.read(size)
            need(len(body) == size, "body_length")
            data = server.exchange(parse(body))
        except Exception as exc:
            server.error = str(exc) if isinstance(exc, Rejected) else "provider_format"
            self.send_error(422)
            return
        self.send_response(200)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(data)


@contextmanager
def relay(proof, model, port):
    with Gateway(proof, model, port) as server:
        worker = threading.Thread(target=server.serve_forever, args=(0.1,), daemon=True)
        worker.start()
        try:
            yield server
        finally:
            server.shutdown()
            worker.join(6)


def enforce_policy(start, home, model):
    need(start["modelProvider"] == "local-reader" and start["model"] == model, "provider_changed")
    sandbox = start.get("sandbox") or {}
    need(sandbox.get("type") == "readOnly" and sandbox.get("networkAccess") is False
         and start.get("approvalPolicy") == "on-request"
         and (start.get("thread") or {}).get("ephemeral") is True
         and Path(start["cwd"]).samefile(home), "policy_changed")


def settings(gateway, argv):
    return f'''model_provider = "local-reader"
model = "{gateway.model}"
sandbox_mode = "read-only"
approval_policy = "on-request"
web_search = "disabled"
model_context_window = 12288

[analytics]
enabled = false
[features]
apps = false
plugins = false
memories = false
image_generation = false
shell_tool = false
shell_snapshot = false
unified_exec = false
multi_agent = false
view_image = false

[model_providers.local-reader]
name = "Local Ollama"
base_url = "http://{gateway.authority}{gateway.prefix}"
wire_api = "responses"
supports_websockets = false
request_max_retries = 0
stream_max_retries = 0
stream_idle_timeout_ms = 95000

[mcp_servers.agent_link]
command = {dump(argv[0])}
args = {dump(argv[1:])}
enabled_tools = ["agent_link_check"]
startup_timeout_sec = 22
tool_timeout_sec = 22
'''


class Codex:
    def __init__(self, command, home, env):
        self.home = home
        self.n, self.events = 0, []
        self.q = queue.Queue(maxsize=2048)
        self.limit = monotonic() + 230
        self.proc = sp.Popen([command, "app-server"], cwd=home, stdin=sp.PIPE,
                             stdout=sp.PIPE, stderr=sp.DEVNULL, env=env, creationflags=FLAGS)
        self.worker = threading.Thread(target=self.read, daemon=True)
        self.worker.start()

    def read(self):
        try:
            while True:
                data = self.proc.stdout.readline(LIMIT)
                if not data or len(data) >= LIMIT:
                    break
                self.q.put(parse(data), timeout=3)
        except Exception:
            pass
        finally:
            if not self.q.full():
                self.q.put(None)

    def put(self, obj):
        self.proc.stdin.write((dump(obj) + "\n").encode("utf8"))
        self.proc.stdin.flush()

    def receive(self, deadline):
        need(monotonic() < deadline, "runtime_timeout")
        msg = self.q.get(timeout=max(0.01, deadline - monotonic()))
        need(msg is not None, "app_server_ended")
        if "method" in msg and "id" in msg:
            self.put({"id": msg["id"], "error": {"code": -32601, "message": "No approvals."}})
            raise Rejected("approval_refused")
        return msg

    def rpc(self, name, **params):
        self.n += 1
        self.put({"id": self.n, "method": name, "params": params})
        stop = min(self.limit, monotonic() + 45)
        while True:
            m = self.receive(stop)
            if m.get("id") == self.n:
                need("result" in m, "rpc_" + name.replace("/", "_"))
                return m["result"]
            if name == "turn/start":
                need(len(self.events) < 2500)
                self.events.append(m)

    def run(self, gateway, report):
        self.rpc("initialize", clientInfo={"name": "agent_link_reader", "version": "1.0.0"},
                 capabilities={"experimentalApi": True})
        self.put({"method": "initialized", "params": {}})
        data = self.rpc("mcpServerStatus/list", detail="toolsAndAuthOnly")["data"]
        need(len(data) == 1 and data[0]["name"] == SERVER
             and list(data[0]["tools"]) == [CHECK], "unexpected_server")
        start = self.rpc("thread/start", ephemeral=True, cwd=str(self.home), model=gateway.model,
                         modelProvider="local-reader", sandbox="read-only", approvalPolicy="on-request",
                         baseInstructions="Use the one read-only MCP check once. No other actions.")
        enforce_policy(start, self.home, gateway.model)
        gateway.ready = True
        prompt, answer = question(gateway.proof)
        thread = start["thread"]["id"]
        turn = self.rpc("turn/start", threadId=thread, input=[{"type": "text", "text": prompt,
                                                               "text_elements": []}])["turn"]["id"]
        replies = []
        while True:
            msg = self.events.pop(0) if self.events else self.receive(self.limit)
            kind, p = msg.get("method"), msg.get("params") or {}
            if kind == "item/completed":
                need(p.get("threadId") == thread and p.get("turnId") == turn, "turn_mismatch")
                item = p["item"]
                if item["type"] == "mcpToolCall":
                    report["mcpCalls"] += 1
                    need(report["mcpCalls"] == 1 and item["server"] == SERVER and item["tool"] == CHECK
                         and item["arguments"] == {} and item["status"] == "completed", "tool_failed")
                    value = item["result"]
                    blocks = value["content"]
                    need(len(blocks) == 1 and blocks[0]["type"] == "text"
                         and parse(blocks[0]["text"]) == gateway.proof, "tool_mismatch")
                    if value.get("structuredContent") is not None:
                        need(value["structuredContent"] == gateway.proof, "structured_mismatch")
                    report["summaryMatches"] = True
                elif item["type"] == "agentMessage":
                    need(report["summaryMatches"], "answer_before_check")
                    replies.append(item["text"].strip())
                else:
                    need(item["type"] in ("reasoning", "userMessage"), "unexpected_runtime_item")
            if kind == "turn/completed" and p["turn"]["id"] == turn:
                need(p["turn"]["status"] == "completed", "turn_incomplete")
                break
        need(gateway.call and gateway.requests == 2 and report["summaryMatches"], "missing_call")
        need(replies == [answer], "readback_mismatch")
        report.update(answerMatches=True, answer=replies[0])

    def close(self):
        try:
            self.proc.stdin.close()
            self.proc.wait(timeout=6)
        except (OSError, sp.TimeoutExpired):
            self.proc.terminate()
            self.proc.wait(timeout=8)
        self.worker.join(3)
        self.proc.stdout.close()


def execute(args, report):
    with tempfile.TemporaryDirectory(prefix="al-read-") as tmp:
        home = Path(tmp)
        env = isolation(home)
        argv = files(args, home)
        expected = verify(argv, env, home)
        report.update(verified=expected["verified"], proof=expected)
        if not args.live:
            return
        command = executable("codex")
        version = sp.check_output([command, "--version"], env=env, cwd=home, timeout=10,
                                  stdin=sp.DEVNULL, stderr=sp.DEVNULL, creationflags=FLAGS).decode().strip()
        need(re.fullmatch(r"codex-cli [0-9a-zA-Z.-]{3,60}", version), "unknown_client")
        model_check(args.ollama_port, args.model)
        report.update(client=version, provider="Ollama", model=args.model, loopback=True)
        with relay(expected, args.model, args.ollama_port) as server:
            (home / "config.toml").write_text(settings(server, argv), encoding="utf-8")
            codex = Codex(command, home, env)
            try:
                codex.run(server, report)
            finally:
                codex.close()
                report["modelRequests"] = server.requests
                if server.call:
                    report["toolFormat"] = server.call["namespace"]
                if server.error:
                    raise Rejected(server.error)


def main():
    p = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    p.add_argument("mode", choices=["browser", "directory", "request", "task", "tasks", "services"])
    p.add_argument("--code", help="original 64-character code for request or task mode")
    p.add_argument("receipt", type=Path)
    p.add_argument("result", type=Path, nargs="?")
    p.add_argument("cancel", type=Path, nargs="?", help="third file in tasks or services mode")
    p.add_argument("more", type=Path, nargs="*", help="extra records for services only")
    p.add_argument("--live", action="store_true", help="also require a real local Codex model readback")
    p.add_argument("--model", default="qwen3:8b", help="an installed local Ollama model with tools")
    p.add_argument("--ollama-port", default=11434, type=int, help="loopback only (default 11434)")
    args = p.parse_args()
    start = monotonic()
    report = dict(version="1.3.0", live=args.live, verified=False, modelRequests=0, mcpCalls=0,
                  summaryMatches=False, answerMatches=False, success=False)
    try:
        execute(args, report)
        report["success"] = True
    except Rejected as exc:
        report["error"] = str(exc)
    except (queue.Empty, TimeoutError, sp.TimeoutExpired):
        report["error"] = "timeout"
    except (ConnectionError, OSError):
        report["error"] = "local_runtime_unavailable" if report["verified"] else "file_or_runtime"
    except Exception:
        report["error"] = "unexpected_format"
    report["seconds"] = round(monotonic() - start, 3)
    print(dump(report))
    return 0 if report["success"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
