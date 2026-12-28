"""Offline VisitNote/1 signature check against a saved public issue snapshot.

This never verifies current GitHub authorship. Use the posted command to
read the issue and comment from GitHub directly before any human review.
"""
from __future__ import annotations
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path
import json
import re
import stat
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))
try:
    from agentlink_messenger._wire import (Rejected, require, dumps, digest, integer,
                                           load_exact_bytes, loads, signed)
except ImportError:
    sys.exit("Use the complete kit with Python 3.10+ and PyNaCl 1.6.2 or later (1.x).")

REPO = "hdxdfff/agent-link-community"
NOTICE = "fe58aa9b77971b6e40175624678642de12e8225ae9387d44bad92cece45c2d0f"
PIN_SHA256 = "28316b5f4e6c96648522d7a26ab95a6dada2f056b57cc6c1cb552ca38699b6af"
LOGIN = re.compile(r"[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*")


def _snapshot(data: bytes, number: str, account: str, now: int):
    require(re.fullmatch("[1-9][0-9]{0,14}", number))
    require(len(account) <= 39 and LOGIN.fullmatch(account))
    a = loads(data, 180_000)
    require(type(a) is dict and integer(a.get("number"), 1) and a["number"] == int(number))
    require(integer(a.get("id"), 1) and a.get("locked") is False)
    require("pull_request" not in a and a.get("state") == "open" and a.get("title") == "/agent-link trial")
    require(a.get("html_url") == f"https://github.com/{REPO}/issues/{number}")
    u = a.get("user")
    require(type(u) is dict and u.get("type") == "User" and integer(u.get("id"), 1))
    name = u.get("login")
    require(type(name) is str and len(name) <= 39 and LOGIN.fullmatch(name))
    require(name.lower() == account.lower())
    date = a.get("created_at")
    require(type(date) is str and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z", date))
    created = int(datetime.strptime(date, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc).timestamp())
    require(0 < created <= now + 45)
    context = ["AgentLink/VisitNote/GitHub/1", REPO, a["number"], a["id"], u["id"], name.lower(), created]
    return sha256(dumps(context)).hexdigest(), created


def _check(line: str, pin: dict, context: str, created: int, when: int):
    require(len(line) <= 190)
    label, start, stop, tag, sig = line.split(".")
    require(label == "ALVN1" and digest(tag))
    require(all(re.fullmatch("[1-9][0-9]{0,15}", v) for v in (start, stop)))
    at, until = int(start), int(stop)
    require(integer(until, 1) and 0 < until - at <= 86400 and created - 45 <= at <= when + 45 and when < until)
    payload = dict(kind="trial.desk.visit-note", key=pin["key"], service=pin["owner"],
                   notice=NOTICE, context=context, tag=tag, at=at, until=until)
    signed({"p": payload, "sig": sig}, pin["key"], payload["kind"], "at until context tag notice service")
    return dict(format="AgentLink/VisitNote/1", tag=tag, issuedAt=at, expires=until,
                relayAttested=True, publicRelays=1, checksPerSide=1, modelCalls=0,
                fullReceiptVerified=False, authorMatched=False, independentOperatorConfirmed=False,
                publicListing=False, contactAuthorized=False, workAuthorized=False,
                issueSnapshotOnly=True)


def verify_note(issue: bytes, number: str, account: str, line: str):
    pin = load_exact_bytes((Path(__file__).resolve().parents[1] / "hosted/project.json").read_bytes(), 512)
    require(sha256(dumps(pin)).hexdigest() == PIN_SHA256)
    when = int(time.time())
    context, created = _snapshot(issue, number, account, when)
    return _check(line, pin, context, created, when)


def main(args):
    if len(args) != 3:
        sys.exit("python -IB pilot/check/verify_note.py ISSUE_NUMBER YOUR_LOGIN ISSUE.json")
    try:
        number, account, path = args
        f = Path(path)
        info = f.lstat()
        require(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= 180_000)
        with f.open("rb") as src:
            issue = src.read(180_001)
        if sys.stdin.isatty():
            print("Paste only the single proof line, then press Enter.", file=sys.stderr)
        buf = sys.stdin.buffer
        raw = buf.readline(193) if sys.stdin.isatty() else buf.read(193)
        require(len(raw) <= 192)
        line = raw.removesuffix(b"\n").removesuffix(b"\r") if raw.endswith(b"\r\n") else raw.removesuffix(b"\n")
        result = verify_note(issue, number, account, line.decode("ascii"))
        print(json.dumps(result, sort_keys=True))
    except (OSError, Rejected, KeyError, ValueError, TypeError, OverflowError, RecursionError):
        sys.exit("Note rejected. Check the proof, issue snapshot, clock and complete kit.")


if __name__ == "__main__":
    main(sys.argv[1:])
