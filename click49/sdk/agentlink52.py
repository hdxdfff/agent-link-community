"""Handle one explicitly delegated Agent Link service request. Python 3.10+, standard library."""
import http.client
import json
import os
from pathlib import Path
import re
import stat
import sys
import time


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
    data = json.loads(path.read_bytes())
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
    c = http.client.HTTPConnection("127.0.0.1", cfg["port"], timeout=90)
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
        return json.loads(raw)
    finally:
        c.close()


def serve_once(handler, timeout=120):
    """Process at most one job. Never re-run the handler after an uncertain response."""
    return _serve(handler, timeout, False)


def serve_cancellable(handler, timeout=120):
    """Call handler(text, active) once. Check active() between bounded steps."""
    return _serve(handler, timeout, True)


def _serve(handler, timeout, cooperative):
    cfg = _descriptor()
    end = min(cfg["until"], time.time() + max(1, min(timeout, 3600)))
    while time.time() < end:
        task = _post(cfg, "next")
        if task == {"waiting": True}:
            time.sleep(min(5, max(0.0, end - time.time())))
            continue
        if (type(task) is not dict or set(task) != {"job", "text", "until"}
                or type(task["job"]) is not str or not re.fullmatch("[0-9a-f]{64}", task["job"])
                or type(task["text"]) is not str or not 1 <= len(task["text"].encode()) <= 1400
                or type(task["until"]) is not int or task["until"] > cfg["until"]):
            raise ValueError("Invalid task")
        if time.time() >= task["until"]:
            raise TimeoutError("Job expired")
        stopped = False

        def active():
            nonlocal stopped
            if not stopped and time.time() < task["until"]:
                try:
                    status = _post(cfg, "active", job=task["job"])
                    if (status == {"active": True, "until": task["until"]}
                            and status["active"] is True and time.time() < task["until"]):
                        return True
                except (OSError, http.client.HTTPException, RuntimeError, ValueError):
                    pass
            stopped = True
            return False

        if cooperative and not active():
            raise RuntimeError("Work stopped or unconfirmed")
        answer = handler(task["text"], active) if cooperative else handler(task["text"])
        if cooperative and not active():
            raise RuntimeError("Work stopped or unconfirmed")
        stopped = True
        if not isinstance(answer, str) or not answer.strip() or len(answer.encode()) > 1400:
            raise ValueError("Expected 1–1400 UTF-8 bytes")
        for attempt in range(2):
            if time.time() >= task["until"]:
                raise TimeoutError("Job expired")
            try:
                result = _post(cfg, "answer", job=task["job"], text=answer)
                if result.get("answered") is True:
                    return task["job"]
                raise RuntimeError("Unconfirmed answer")
            except (OSError, http.client.HTTPException, RuntimeError) as error:
                if attempt or (isinstance(error, RuntimeError) and str(error) != "Service unavailable (503)"):
                    raise
                time.sleep(1)
    raise TimeoutError("No authorized request arrived")


if __name__ == "__main__":
    try:
        print("Waiting for one authorized request (up to 120s).", flush=True)
        serve_once(lambda text: f"{len(text.encode())} UTF-8 bytes")
        print("Answer accepted by relay.")
    except Exception as error:
        print("Stopped:", type(error).__name__, "Check the desktop grant and SDK guide.", file=sys.stderr)
        sys.exit(1)
