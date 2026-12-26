"""Generate a NEW fictional offline fixture in an empty subdirectory. No external I/O."""
import base64
from hashlib import sha256
import json
from pathlib import Path
import sys
import uuid

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey


def encode(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def compact(value):
    return json.dumps(value, separators=(",", ":")).encode("utf-8")


def generate(dest):
    dest.mkdir(mode=0o700)
    sides = ["left", "right"]
    keys = {s: Ed25519PrivateKey.generate() for s in sides}
    run = "offline-" + uuid.uuid4().hex
    plan = {"format": "agent-link/data-plan/1", "run": run, "path": "offline-fixture", "gateway": "none"}
    logs = {}
    for side in sides:
        plan[side] = {"id": "lab-" + side, "publicKey": encode(keys[side].public_key().public_bytes_raw())}
        logs[side] = {"format": "agent-link/data-log/1", "run": run, "side": side, "complete": True, "events": []}
    plan["requests"] = []
    for a, b in (sides, sides[::-1]):
        uid = str(uuid.uuid4())
        plan["requests"].append({"id": uid, "from": a})
        sender, recipient = plan[a]["id"], plan[b]["id"]
        request = ["receipt_probe", run, uid, sender, recipient]
        digest = sha256(compact(request)).hexdigest()
        for reply in [False, True]:
            source, target = (b, a) if reply else (a, b)
            signed = ["receipt", run, uid, sender, recipient, digest] if reply else request
            data = dict(action=signed[0], runId=run, requestId=uid, sender=sender, recipient=recipient)
            if reply:
                data["digest"] = digest
            data["signature"] = encode(keys[source].sign(compact(signed)))
            message = dict(role="ROLE_AGENT" if reply else "ROLE_USER",
                           messageId=("receipt-" if reply else "") + uid, parts=[dict(data=data)])
            body = dict(jsonrpc="2.0", id=uid)
            if reply:
                body["result"] = dict(message=message)
            else:
                body.update(method="SendMessage", params=dict(message=message))
            for side, edge in [(source, "send"), (target, "deliver")]:
                logs[side]["events"].append(dict(id=uid, kind="receipt" if reply else "request",
                                                edge=edge, bytes=encode(compact(body))))
    for name, data in {"plan": plan, **logs}.items():
        (dest / (name + ".json")).write_bytes((json.dumps(data, indent=2) + "\n").encode("ascii"))
    print(sha256((dest / "plan.json").read_bytes()).hexdigest())


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Use a new directory for your offline example.")
    generate(Path(sys.argv[1]))
