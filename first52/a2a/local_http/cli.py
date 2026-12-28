"""Local A2A connector. Output is structured, deliberately free of traffic bodies."""
from pathlib import Path
import json
import os
import re
import secrets
import stat
import sys

from .lease import binding, desktop, serve
from .protocol import Stop, encode, load, need, parse, policy, request, response
from .transport import Exchange, inspect


def first_link():
    try:
        from first52 import first_link as sdk
        return sdk
    except ImportError:
        raise Stop("cryptography") from None


def summary(report):
    need(report["verified"] and report["signatures"] == 10, "proof")
    return {"signatures": 10, "publicExample": "counts", "verified": True}


def path_for(label):
    need(re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_-]{0,55}", label) and
         label.lower() not in ("con", "prn", "aux", "nul", "clock", "com0", "lpt0")
         and not re.fullmatch("(com|lpt)[1-9]", label.lower()), "folder")
    return Path(label)


def trial(exchange, name):
    sdk = first_link()
    target = path_for(name)
    try:
        target.mkdir(mode=0o700)
    except OSError:
        raise Stop("folder") from None
    result = sdk.run_trial(lambda text: exchange.run(text, lambda: True))
    data = result["data"]
    check = summary(sdk.verify_trial(data))
    fd = os.open(target / "proof.json", os.O_EXCL | os.O_CREAT | os.O_WRONLY |
                 getattr(os, "O_BINARY", 0), 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(encode(data) + b"\n")
        f.flush()
        os.fsync(f.fileno())
    return check


def verify(name):
    folder = path_for(name)
    path = folder / "proof.json"
    need(stat.S_ISDIR(folder.lstat().st_mode) and stat.S_ISREG(path.lstat().st_mode)
         and path.lstat().st_size <= 30000, "folder")
    with path.open("rb") as f:
        data = parse(f.read(30001), 30000, "proof")
    return summary(first_link().verify_trial(data))


def run(args, out):
    if list(args) == ["check"]:
        p = policy(encode(dict(port=18742, path="/rpc", seconds=10, mode="exact",
                               pairs=[dict(input="sample", outputs=["ready"])])))
        packet = request("sample")
        payload = {"jsonrpc": "2.0", "id": packet["id"], "result": {"message": {
            "messageId": "reply", "role": "ROLE_AGENT", "parts": [{"text": "ready"}]}}}
        kind, result = response(packet, parse(encode(payload), 1024, "sample"))
        need(kind == "message" and result in p.allowed("sample"), "sample")
        out.update(state="sample", offline=True, serviceChecked=False)
        return
    if len(args) == 2 and args[0] == "verify":
        out.update(verify(args[1]), state="history", offline=True)
        return
    cmd = args[0] if args else ""
    need(cmd in ("inspect", "test", "trial", "bind", "listen") and len(args) ==
         {"inspect": 2, "bind": 2, "test": 3, "trial": 4, "listen": 3}[cmd], "usage")
    p = load(args[1])
    out.update(mode=p.mode, pairs=len(p.pairs))
    need(cmd != "trial" or p.mode == "checksum", "mode")
    need(cmd not in ("bind", "listen") or p.mode == "exact", "mode")
    if cmd == "trial":
        need(not path_for(args[3]).exists(), "folder")
        first_link()
    if len(args) >= 3:
        need(re.fullmatch("[0-9a-f]{64}", args[2]), "pin")
    cfg = desktop() if cmd in ("bind", "listen") else None
    pin = inspect(p)
    expected = binding(cfg, pin) if cfg else pin
    if cmd in ("inspect", "bind"):
        need(load(args[1]) == p, "changed")
        if cfg:
            need(desktop() == cfg, "grant")
        out.update(state="bound" if cfg else "ready", check=expected,
                   protocol="1.0", binding="JSONRPC", loopbackPort=p.port)
        return
    need(secrets.compare_digest(args[2], expected), "changed")
    exchange = Exchange(args[1], p, pin)
    try:
        if cmd == "trial":
            out.update(trial(exchange, args[3]), state="verified")
        elif cmd == "test":
            text = p.pairs[0][0] if p.pairs else secrets.token_hex(16)
            exchange.run(text, lambda: True)
            out.update(state="local_result")
        else:
            serve(cfg, exchange)
            out.update(state="submitted", relayConfirmed=True)
    finally:
        out.update(attempts=int(exchange.attempted), checkedResponse=exchange.accepted)


HELP = """Local A2A 1.0  |  Agent Link
  python -I connect.py check
  python -I connect.py inspect checksum.json
  python -I connect.py test checksum.json CHECK
  python -I connect.py trial checksum.json CHECK NEW_FOLDER
  python -I connect.py verify NEW_FOLDER
  python -I connect.py bind tickets.json
  python -I connect.py listen tickets.json BOUND_CHECK
check parses a built-in example offline. inspect and bind read a loopback card.
test calls the local service once.
trial uses public relays. listen serves one approved desktop request.
verify reads files offline. See README.md for the local example and limits."""


def main(args):
    if not args or args == ["--help"]:
        print(HELP)
        return 0
    out = dict(state="stopped", attempts=0, registered=False, acceptedByCustomer=None)
    try:
        run(args, out)
    except Stop as exc:
        out.update(reason=str(exc))
    except (KeyboardInterrupt, Exception):
        out.update(reason="unconfirmed")
    print(json.dumps(out, separators=(",", ":")))
    return 1 if out["state"] == "stopped" else 0
