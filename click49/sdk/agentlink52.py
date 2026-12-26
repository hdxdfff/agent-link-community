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
    if not stat.S_ISREG(info.st_mode) or info.st_size > 1024 or (
        os.name != "nt" and (info.st_mode & 0o077 or info.st_uid != os.getuid())
    ):
        raise PermissionError("Check private per-user permissions")
    data = json.loads(path.read_bytes())
    if (not isinstance(data["port"], int) or not 1 <= data["port"] <= 65535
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
        return json.loads(r.read(12000))
    finally:
        c.close()


def serve_once(handler, timeout=120):
    """Process at most one job. Never re-run the handler after an uncertain response."""
    cfg = _descriptor()
    end = min(cfg["until"], time.time() + max(1, min(timeout, 3600)))
    while time.time() < end:
        task = _post(cfg, "next")
        if task.get("waiting"):
            time.sleep(5)
            continue
        if time.time() >= task["until"]:
            raise TimeoutError("Job expired")
        answer = handler(task["text"])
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
