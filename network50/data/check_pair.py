"""Independent application-log comparison, offline. Python 3.10+, cryptography 41+.

The archive pin and the plan pin must come from an agreed source outside the
input. This program does not open a network connection or extract archive files.
"""
import base64
import hashlib
import io
import json
import re
import stat
import sys
import zipfile
import zlib
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

MAX_FILE = 131072
MAX_ARCHIVE = 524288
NAMES = ("plan.json", "left.json", "right.json")
SIDES = ("left", "right")
EXAMPLE = "75d461bdde8b823bd8a71e488504b40140fa56d32c68d9a1532e6a2a1b471e09"
CLOSED_KEYS = {
    "rua4nGvobH7da6ggyBRnkAF26mTlAT7G5Q35HqmCfwg",
    "DYK9Rxxi2ZXMGWcksXO62vhjBfej26Qs907kJW1JHx8",
}


def require(ok):
    if not ok:
        raise ValueError("invalid observations")


def sha(b):
    return hashlib.sha256(b).hexdigest()


def compact(v):
    return json.dumps(v, separators=(",", ":"), allow_nan=False).encode("ascii")


def exact(obj, fields):
    require(type(obj) is dict and set(obj) == set(fields.split()))


def unique(items):
    require(len(items) == len(dict(items)))
    return dict(items)


def document(raw):
    require(type(raw) is bytes and 0 < len(raw) <= MAX_FILE)
    # The agreement uses no Unicode, escapes, or whitespace inside string values.
    text = raw.decode("ascii")
    require("\\" not in text)
    obj = json.loads(text, object_pairs_hook=unique)
    require(compact(obj) == raw.translate(None, b" \n\r\t"))
    return obj


def decode(text, maximum):
    require(type(text) is str and 0 < len(text) <= (4 * maximum + 2) // 3)
    b = base64.b64decode(text + "=" * (-len(text) % 4), altchars=b"-_", validate=True)
    require(len(b) <= maximum and base64.urlsafe_b64encode(b).rstrip(b"=") == text.encode("ascii"))
    return b


def read_file(path, limit=MAX_FILE):
    path = Path(path)
    require(path.is_file() and not path.is_symlink())
    with path.open("rb") as f:
        raw = f.read(limit + 1)
    require(0 < len(raw) <= limit)
    return raw


def read_archive(path, archive_pin):
    raw = read_file(path, MAX_ARCHIVE)
    require(sha(raw) == archive_pin)
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        require(sorted(z.namelist()) == sorted(NAMES))
        for entry in z.infolist():
            require(entry.orig_filename == entry.filename)
            require(0 < entry.file_size <= MAX_FILE and not entry.flag_bits & 1)
            require(entry.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED))
            require(stat.S_IFMT(entry.external_attr >> 16) in (0, stat.S_IFREG))
        return tuple(z.read(name) for name in NAMES)


def token(x):
    return type(x) is str and re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}", x)


def validate_plan(p):
    exact(p, "format run path gateway left right requests")
    require(p["format"] == "agent-link/data-plan/1" and token(p["run"]) and p["run"] != "al-ipvx-20261226-01")
    require(p["path"] in ("offline-fixture", "isolated-ipvx") and p["gateway"] in (*SIDES, "both", "none"))
    require(p["path"] != "offline-fixture" or p["gateway"] == "none")
    keys = {}
    for name in SIDES:
        side = p[name]
        exact(side, "id publicKey")
        require(token(side["id"]) and type(side["publicKey"]) is str and side["publicKey"] not in CLOSED_KEYS)
        keys[name] = Ed25519PublicKey.from_public_bytes(decode(side["publicKey"], 32))
    for name in ("id", "publicKey"):
        require(p["left"][name] != p["right"][name])
    reqs = p["requests"]
    require(type(reqs) is list and len(reqs) in (1, 2))
    for req in reqs:
        exact(req, "id from")
        require(req["from"] in SIDES and type(req["id"]) is str)
        require(re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}", req["id"], re.I))
    require(len({q["id"].lower() for q in reqs}) == len({q["from"] for q in reqs}) == len(reqs))
    return keys


def valid_body(raw, plan, req, receipt, key):
    try:
        msg = document(raw)
        rid = req["id"]
        source = req["from"]
        target, = set(SIDES) - {source}
        sid, dest = plan[source]["id"], plan[target]["id"]
        base = [plan["run"], rid, sid, dest]
        question = ["receipt_probe", *base]
        digest = sha(compact(question))
        transcript = ["receipt", *base, digest] if receipt else question
        block = msg["result" if receipt else "params"]["message"]
        sig = block["parts"][0]["data"]["signature"]
        expected = {"action": transcript[0], "runId": plan["run"], "requestId": rid,
                    "sender": sid, "recipient": dest, "signature": sig}
        if receipt:
            expected["digest"] = digest
        body = {"message": {"role": "ROLE_AGENT" if receipt else "ROLE_USER",
                            "messageId": ("receipt-" if receipt else "") + rid, "parts": [{"data": expected}]}}
        envelope = {"jsonrpc": "2.0", "id": rid}
        envelope.update({"result": body} if receipt else {"params": body, "method": "SendMessage"})
        require(msg == envelope)
        key.verify(decode(sig, 64), compact(transcript))
        return True
    except (InvalidSignature, ValueError, TypeError, KeyError, IndexError, RecursionError):
        return False


def index_events(plan, logs):
    edges = {}
    senders = {q["id"]: q["from"] for q in plan["requests"]}
    for side, log in logs.items():
        exact(log, "format run side complete events")
        require(log["run"] == plan["run"] and log["side"] == side and log["format"] == "agent-link/data-log/1")
        require(type(log["complete"]) is bool and type(log["events"]) is list and len(log["events"]) <= 16)
        for i, entry in enumerate(log["events"], start=1):
            exact(entry, "id kind edge bytes")
            rid, kind = entry["id"], entry["kind"]
            require(type(rid) is str and rid in senders and kind in ("request", "receipt"))
            outbound = (senders[rid] == side) == (kind == "request")
            require(entry["edge"] == ("send" if outbound else "deliver"))
            edges.setdefault((rid, kind, side), []).append((i, decode(entry["bytes"], 4096)))
    return edges


def compare(plan_pin, plan_bytes, left_bytes, right_bytes):
    require(type(plan_bytes) is bytes and len(plan_bytes) <= MAX_FILE and sha(plan_bytes) == plan_pin)
    p = document(plan_bytes)
    keys = validate_plan(p)
    logs = {"left": document(left_bytes), "right": document(right_bytes)}
    edges = index_events(p, logs)
    coverage = {k: log["complete"] for k, log in logs.items()}
    complete = all(coverage.values())
    failed, rows = False, []
    for req in p["requests"]:
        rid = req["id"]
        a = req["from"]
        b, = set(SIDES) - {a}
        order = {}
        for side in SIDES:
            ask = edges.get((rid, "request", side), [])
            ans = edges.get((rid, "receipt", side), [])
            order[side] = ask[0][0] < ans[0][0] if len(ask) == len(ans) == 1 else None
        failed |= False in order.values()
        for kind, src, dst in (("request", a, b), ("receipt", b, a)):
            sent = edges.get((rid, kind, src), [])
            delivered = edges.get((rid, kind, dst), [])
            copies = sent + delivered
            matching = all(raw == sent[0][1] for _, raw in copies) if sent and delivered else None
            verified = all(valid_body(raw, p, req, kind == "receipt", keys[src]) for _, raw in copies)
            if matching is None and verified:
                verified = None
            once = True if complete else None
            for side, entries in ((src, sent), (dst, delivered)):
                if len(entries) > 1 or (not entries and coverage[side]):
                    once = False
            failed |= False in (matching, verified, once)
            row = dict(id=rid, kind=kind, **{"from": src}, sends=len(sent), deliveries=len(delivered),
                       observedOnce=once, bytesMatch=matching, applicationVerified=verified,
                       sha256=dict(send=[sha(raw) for _, raw in sent], deliver=[sha(raw) for _, raw in delivered]))
            if kind == "receipt":
                row["requestBeforeReceipt"] = order
            rows.append(row)
    return dict(run=p["run"], planHash=plan_pin, pathAsReported=p["path"], httpsGatewayAsReported=p["gateway"],
                networkReceipts="not-evaluated", coverage=coverage,
                verdict="mismatch" if failed else "match" if complete else "incomplete", checks=rows)


def main(args):
    if args == ["--example"]:
        root = Path(__file__).resolve().parent / "example"
        return compare(EXAMPLE, *(read_file(root / name) for name in NAMES))
    if len(args) == 4 and args[0] == "--archive":
        _, archive_pin, plan_pin, path = args
        require(re.fullmatch("[0-9a-f]{64}", plan_pin))
        return compare(plan_pin, *read_archive(path, archive_pin))
    require(len(args) == 4 and re.fullmatch("[0-9a-f]{64}", args[0]))
    return compare(args[0], *(read_file(path) for path in args[1:]))


if __name__ == "__main__":
    try:
        result = main(sys.argv[1:])
        print(json.dumps(result, indent=2))
        sys.exit({"match": 0, "mismatch": 1, "incomplete": 2}[result["verdict"]])
    except (ValueError, OSError, KeyError, TypeError, RecursionError, RuntimeError, EOFError, OverflowError,
            zipfile.BadZipFile, zlib.error):
        sys.exit("Cannot verify. Use --example, PLAN_SHA256 plan.json left.json right.json, "
                 "or --archive ZIP_SHA256 PLAN_SHA256 export.zip.")
