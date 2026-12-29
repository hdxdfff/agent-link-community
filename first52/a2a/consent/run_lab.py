"""Exercise two fresh upstream clients in an isolated Linux network namespace."""
import argparse
import ast
import base64
import hashlib
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey

sys.path.insert(0, str(Path(__file__).resolve().parent))
from contact_lab import (Inbox, PATH, TARGET, SUBMITTED, COMPLETE, TASK, public_card,
                         decode, digest, binary, require, review_bytes)

SOURCE = "64464b63f6dd5d7e15ae82d2d56b69154fd586eb64de71acd4543534c4f33703"


def release(root):
    """Pin the upstream bytes before parsing the embedded public verification key."""
    script = root / "eentent-agent.py"
    manifest = root / "eentent-agent.json"
    require(all(p.is_file() and not p.is_symlink() for p in (script, manifest)))
    require(script.stat().st_size == 66541 and manifest.stat().st_size <= 2048)
    raw = script.read_bytes()
    require(hashlib.sha256(raw).hexdigest() == SOURCE)
    package = json.loads(manifest.read_bytes())
    require(package["sha256"] == SOURCE and package["bytes"] == len(raw) and package["version"] == "0.17.3")
    value, = (a.value.value for a in ast.parse(raw).body if isinstance(a, ast.Assign)
              and getattr(a.targets[0], "id", None) == "RELEASE_KEY")
    key = Ed25519PublicKey.from_public_bytes(base64.b64decode(value, validate=True))
    key.verify(binary(package["signature"], 64), f"eentent-client-v1\n0.17.3\n{SOURCE}".encode())
    return script


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(4)

    def reply(self, code, value):
        raw = json.dumps(value, separators=(",", ":")).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path != PATH + "/.well-known/agent-card.json":
            return self.reply(404, {})
        self.server.cards += 1
        self.reply(200, public_card(self.server.server_port))

    def do_POST(self):
        try:
            headers = {k.lower(): v for k, v in self.headers.items()}
            require(len(headers) == len(self.headers.items()))
            require(headers["content-type"] == "application/json" and "transfer-encoding" not in headers)
            size = int(headers["content-length"])
            require(0 < size <= 8192)
            body = self.rfile.read(size)
            require(len(body) == size)
            result = self.server.inbox.call(self.path, body, headers)
            rpc = decode(body)
            if rpc["method"] == "SendMessage":
                data = rpc["params"]["message"]["parts"][0]["data"]
                self.server.keys.append(digest(binary(data["identity_key"], 32)))
            self.server.methods.append(rpc["method"])
        except Exception as error:
            self.server.failures.append(type(error).__name__)
            return self.reply(400, {"error": {"code": -32602, "message": "Fixture refused"}})
        self.reply(200, result)


def isolated():
    if (sys.platform != "linux" or {name for _, name in socket.if_nameindex()} != {"lo"}
            or Path("/mnt/c").exists() or Path("/root").exists()
            or not Path("/tmp/home").is_dir() or os.environ.get("HOME") != "/tmp/home"):
        raise SystemExit("Start this fixture using the documented isolated launcher.")


def upstream(script, home, endpoint, operation):
    params = (["a2a-connect", endpoint, "One synthetic contact. 只核对联系申请。", "--name", "Visiting Desk"]
              if operation == "connect" else ["a2a-get", endpoint, TASK])
    result = subprocess.run([sys.executable, "-IB", str(script), *params],
                            env={"HOME": str(home), "LANG": "C.UTF-8"},
                            cwd=home, stdin=subprocess.DEVNULL, capture_output=True, timeout=12)
    if result.returncode:
        raise RuntimeError(f"Reference client stopped during {operation} ({result.returncode})")
    response = json.loads(result.stdout)
    require(response["task_id"] == TASK and response["context_id"])
    return response


def exercise_pair(server, script, issuer, first, second):
    address = f"http://127.0.0.1:{server.server_port}{PATH}"
    orders = [upstream(script, h, address, "connect") for h in (first, second)]
    require(all(x["state"] == SUBMITTED for x in orders))
    require(orders[0]["context_id"] != orders[1]["context_id"])
    require(orders[0]["eentent"]["handle"] != orders[1]["eentent"]["handle"])
    contacts = [server.inbox.find(f) for f in server.keys]
    require(len(contacts) == 2 and all(not server.inbox.active(r) for r in contacts))
    states = []

    def read(index, expected):
        result = upstream(script, (first, second)[index], address, "read")
        require(result["context_id"] == orders[index]["context_id"] == contacts[index].context)
        require(result["eentent"] == orders[index]["eentent"] and result["state"] == expected)
        states.append(dict(applicant=index+1, observed=result["state"],
                           localContactActive=server.inbox.active(contacts[index])))

    def choose(index, action):
        receipt = contacts[index]
        server.inbox.review(receipt, action, issuer.sign(review_bytes(receipt, action)))

    read(0, SUBMITTED)
    # Only the synthetic lab owner can decide. No reviewer operation is routable.
    choose(0, "accept")
    choose(1, "decline")
    require(server.inbox.active(contacts[0]) and not server.inbox.active(contacts[1]))
    read(0, COMPLETE)
    read(1, SUBMITTED)
    choose(0, "close")
    require(not any(server.inbox.active(r) for r in contacts))
    read(0, COMPLETE)
    read(1, SUBMITTED)
    require(server.methods == ["SendMessage"] * 2 + ["GetTask"] * 5)
    require(not server.failures and server.cards == 7)
    return {"sourceSHA256": SOURCE, "upstreamClient": "0.17.3", "target": TARGET,
            "oneTaskID": TASK, "distinctContexts": 2, "sameDisplayName": True,
            "cardReads": server.cards, "signedApplications": 2, "signedReads": states,
            "declinePrivate": True, "activeAfterClose": 0,
            "connectFriendsCreated": 0, "chatGrants": 0, "modelCalls": 0,
            "scope": "loopback-only, one operator, two test applicants"}


def run():
    isolated()
    script = release(Path("/upstream"))
    issuer = Ed25519PrivateKey.generate()
    with (tempfile.TemporaryDirectory(dir="/tmp") as left,
          tempfile.TemporaryDirectory(dir="/tmp") as right,
          HTTPServer(("127.0.0.1", 0), Handler) as server):
        server.inbox = Inbox(issuer.public_key())
        server.keys, server.cards, server.methods, server.failures = [], 0, [], []
        thread = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        thread.start()
        try:
            return exercise_pair(server, script, issuer, left, right)
        finally:
            server.shutdown()
            thread.join(timeout=3)
            require(not thread.is_alive())


if __name__ == "__main__":
    argparse.ArgumentParser(description=__doc__).parse_args()
    print(json.dumps(run(), indent=2))
