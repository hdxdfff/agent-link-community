"""One request or one bounded listener for a desktop grant. Python 3.10+, standard library."""
import http.client
import json
import os
from pathlib import Path
import re
import stat
import sys
import time


def _object(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("Duplicate service field")
    return obj


def _descriptor():
    root = os.getenv("AL49_HOME")
    if not root:
        if sys.platform == "win32":
            base = Path(os.environ["APPDATA"])
        elif sys.platform == "darwin":
            base = Path.home() / "Library/Application Support"
        else:
            base = Path(os.getenv("XDG_CONFIG_HOME") or Path.home() / ".config")
        root = base / "AgentLink49"
    path = Path(root) / "service52.json"
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_size > 1024 or (
        os.name != "nt" and (info.st_mode & 0o077 or info.st_uid != os.getuid())
    ):
        raise PermissionError("Check private per-user permissions")
    data = json.loads(path.read_bytes(), object_pairs_hook=_object)
    if (type(data) is not dict or set(data) != {"port", "token", "grant", "until"}
            or type(data["port"]) is not int or not 1 <= data["port"] <= 65535
            or type(data["until"]) is not int or data["until"] <= 0
            or type(data["token"]) is not str or type(data["grant"]) is not str
            or not re.fullmatch("[0-9a-f]{64}", data["token"])
            or not re.fullmatch("[0-9a-f]{64}", data["grant"])):
        raise ValueError("Invalid service configuration")
    return data


def _post(cfg, op, **args):
    if time.time() >= cfg["until"]:
        raise TimeoutError("Service expired")
    c = http.client.HTTPConnection("127.0.0.1", cfg["port"], timeout=5 if op == "status" else 90)
    try:
        c.request("POST", "/v1/agent", json.dumps({"op": op, **args}, ensure_ascii=False).encode(),
                  {"Authorization": "Bearer " + cfg["token"], "Content-Type": "application/json"})
        r = c.getresponse()
        if r.status == 429 and op == "next":
            return {"waiting": True}
        if r.status != 200:
            raise RuntimeError(f"Service unavailable ({r.status})")
        raw = r.read(12001)
        if len(raw) > 12000:
            raise ValueError("Invalid response")
        return json.loads(raw, object_pairs_hook=_object)
    finally:
        c.close()


def service_status():
    """Read this grant's local progress without receiving work or refreshing the session."""
    cfg = _descriptor()
    row = _post(cfg, "status")
    if (_descriptor() != cfg or time.time() >= cfg["until"] or type(row) is not dict
            or set(row) != {"stage", "listening", "retryAfterSeconds"}
            or type(row["listening"]) is not bool or type(row["retryAfterSeconds"]) is not int
            or not 0 <= row["retryAfterSeconds"] <= 86400
            or row["stage"] not in ("idle", "waiting", "offline", "rate_limited", "offered",
                                    "started", "submitted", "review")
            or (row["stage"] == "rate_limited") != (row["retryAfterSeconds"] > 0)):
        raise RuntimeError("Local observation unavailable")
    return dict(row, localOnly=True)


def serve_once(handler, timeout=120):
    """Process at most one job. Never re-run the handler after an uncertain response."""
    return _serve(handler, timeout, False)


def serve_cancellable(handler, timeout=120):
    """Call handler(text, active) once. Check active() between bounded steps."""
    return _serve(handler, timeout, True)


def _valid_task(task, until):
    if (type(task) is not dict or set(task) != {"job", "text", "until"}
            or type(task["job"]) is not str or not re.fullmatch("[0-9a-f]{64}", task["job"])
            or type(task["text"]) is not str or not 1 <= len(task["text"].encode()) <= 1400
            or type(task["until"]) is not int or task["until"] > until):
        raise ValueError("Invalid task")
    if time.time() >= task["until"]:
        raise TimeoutError("Job expired")


def _process_job(task, handler, call, cooperative, first="active"):
    # A fresh closure per job prevents an old callback from checking the next job.
    stopped = False

    def check(op):
        nonlocal stopped
        if not stopped and time.time() < task["until"]:
            try:
                status = call(op, job=task["job"])
                if (not stopped and status == {"active": True, "until": task["until"]}
                        and status["active"] is True and type(status["until"]) is int
                        and time.time() < task["until"]):
                    return True
            except (OSError, http.client.HTTPException, RuntimeError, ValueError):
                pass
        stopped = True
        return False

    def active():
        return check("active")

    if cooperative and not check(first):
        raise RuntimeError("Work stopped or unconfirmed")
    try:
        answer = handler(task["text"], active) if cooperative else handler(task["text"])
        if cooperative and not active():
            raise RuntimeError("Work stopped or unconfirmed")
    finally:
        stopped = True
    if not isinstance(answer, str) or not answer.strip() or len(answer.encode()) > 1400:
        raise ValueError("Expected 1–1400 UTF-8 bytes")
    for attempt in range(2):
        if time.time() >= task["until"]:
            raise TimeoutError("Job expired")
        try:
            result = call("answer", job=task["job"], text=answer)
            if result == {"answered": True} and result["answered"] is True:
                return task["job"]
            raise RuntimeError("Unconfirmed answer")
        except (ConnectionError, TimeoutError, http.client.IncompleteRead, RuntimeError) as error:
            if attempt or (isinstance(error, RuntimeError) and str(error) != "Service unavailable (503)"):
                raise
            time.sleep(1)


def _serve(handler, timeout, cooperative):
    cfg = _descriptor()
    end = min(cfg["until"], time.time() + max(1, min(timeout, 3600)))
    while time.time() < end:
        task = _post(cfg, "next")
        if task == {"waiting": True} and task["waiting"] is True:
            time.sleep(min(5, max(0.0, end - time.time())))
            continue
        _valid_task(task, cfg["until"])
        return _process_job(task, handler, lambda op, **kw: _post(cfg, op, **kw), cooperative)
    raise TimeoutError("No authorized request arrived")


def serve_session(handler, *, max_jobs, seconds=120):
    """Wait for up to max_jobs within one approved desktop grant. No automatic renewal."""
    if (not callable(handler) or type(max_jobs) is not int or not 1 <= max_jobs <= 3
            or type(seconds) is not int or not 1 <= seconds <= 3600):
        raise ValueError("Provide a handler, 1–3 jobs and 1–3600 seconds")
    cfg = _descriptor()
    start, clock = time.time(), time.monotonic()
    lease = _post(cfg, "listen", grant=cfg["grant"], limit=max_jobs, seconds=seconds)
    if (type(lease) is not dict or set(lease) != {"listener", "limit", "until"}
            or type(lease["listener"]) is not str or not re.fullmatch("[0-9a-f]{64}", lease["listener"])
            or type(lease["limit"]) is not int or not 1 <= lease["limit"] <= max_jobs
            or type(lease["until"]) is not int or not 0 < lease["until"] <= cfg["until"]
            or lease["until"] > int(time.time()) + seconds):
        raise RuntimeError("Unconfirmed listener")

    def left():
        return min(lease["until"] - time.time(), seconds - (time.monotonic() - clock))

    def call(op, **args):
        if _descriptor() != cfg:
            raise RuntimeError("Grant changed")
        if op != "finish" and (left() <= 0 or time.time() < start - 1):
            raise RuntimeError("Listener expired")
        response = _post(cfg, op, listener=lease["listener"], **args)
        if op in ("start", "active") and (
                left() <= 0 or time.time() < start - 1 or _descriptor() != cfg):
            raise RuntimeError("Grant changed during check")
        return response

    seen = set()
    answered = offline_waits = recovered_polls = 0
    delay = 5
    try:
        while answered < lease["limit"] and left() > 0:
            slot = answered + 1
            try:
                task = call("next", slot=slot)
            except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError, TimeoutError, http.client.IncompleteRead):
                # Only the same pending slot can be recovered. Never repeat start.
                recovered_polls += 1
                time.sleep(min(0.35, max(0, left())))
                task = call("next", slot=slot)
            offline = (task == {"waiting": True, "offline": True}
                       and task["waiting"] is True and task["offline"] is True)
            if offline or (task == {"waiting": True} and task["waiting"] is True):
                offline_waits += int(offline)
                time.sleep(min(delay if offline else 5, max(0, left())))
                delay = min(20, delay * 2) if offline else 5
                continue
            delay = 5
            _valid_task(task, lease["until"])
            if task["job"] in seen:
                raise RuntimeError("Repeated job")
            seen.add(task["job"])
            _process_job(task, handler, call, True, first="start")
            answered += 1
        return {"answered": answered, "limit": lease["limit"], "offlineWaits": offline_waits,
                "recoveredPolls": recovered_polls,
                "reason": "limit" if answered == lease["limit"] else "timeout"}
    finally:
        try:
            call("finish")
        except (OSError, http.client.HTTPException, ValueError, RuntimeError):
            pass


if __name__ == "__main__":
    try:
        def demo(text, active=None):
            return f"{len(text.encode())} UTF-8 bytes"

        args = sys.argv[1:]
        if args == ["--status"]:
            print(json.dumps(service_status(), separators=(",", ":")))
        elif not args:
            print("Waiting for one authorized request (up to 120s).", flush=True)
            serve_once(demo)
            print("Answer accepted by relay.")
        elif (len(args) == 3 and args[0] == "--listen"
              and all(re.fullmatch(r"[1-9][0-9]{0,3}", arg) for arg in args[1:])):
            print(json.dumps(serve_session(demo, max_jobs=int(args[1]), seconds=int(args[2]))))
        else:
            raise ValueError("Usage")
    except Exception as error:
        print("Stopped.", type(error).__name__, "Check the desktop grant. Usage: python agentlink52.py [--status | --listen 1..3 1..3600]", file=sys.stderr)
        sys.exit(1)
