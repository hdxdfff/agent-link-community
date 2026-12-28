"""Read up to two signed desktop receipts offline. Python 3.10+, cryptography >= 41."""
import base64
import hashlib
import json
import os
import re
import stat
import sys
import time

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

ORIGIN = "https://agent-link-open.agentlink-lab.workers.dev"
FORMAT = "AgentLink/Stop/1"
DOMAIN = b"AgentLink/Federation/3.7\n"
FIELDS = {
    "publish": "label peer listed limit until", "call": "service text",
    "claim": "job", "answer": "job claim text", "confirm": "job answer decision",
    "stop": "service job", "noticed": "job claim stop",
}


def require(value):
    if not value:
        raise ValueError("Unverified desktop evidence")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def compact(data):
    return json.dumps(data, ensure_ascii=True, separators=(",", ":")).encode("ascii")


def read_file(path, limit):
    before = os.lstat(path)
    require(stat.S_ISREG(before.st_mode) and before.st_nlink == 1 and 0 < before.st_size <= limit)
    flags = os.O_RDONLY
    for flag in ("O_BINARY", "O_NOFOLLOW", "O_NONBLOCK"):
        flags |= getattr(os, flag, 0)
    with os.fdopen(os.open(path, flags), "rb") as stream:
        current = os.fstat(stream.fileno())
        require(stat.S_ISREG(current.st_mode) and current.st_nlink == 1)
        require(os.path.samestat(before, current) and before.st_size == current.st_size)
        raw = stream.read(limit + 1)
        require(len(raw) == current.st_size)
    return raw


def load_file(path):
    raw = read_file(path, 16384)
    doc = json.loads(raw.decode("ascii"))
    # In this profile no field name or value may contain whitespace.
    # Reject duplicate properties, escaped aliases and alternate number spellings.
    require(compact(doc) == re.sub(rb"[ \n\r\t]", b"", raw))
    return doc


def shape(value, names):
    require(type(value) is dict and set(value) == set(names.split()))


def b64(value, size=None):
    require(type(value) is str and re.fullmatch("[0-9A-Za-z_-]+", value))
    raw = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
    require(base64.urlsafe_b64encode(raw).rstrip(b"=").decode() == value)
    require(size is None or len(raw) == size)
    return raw


def checked(msg, kind, clock):
    shape(msg, "p sig")
    p = msg["p"]
    shape(p, "key kind nonce aud at " + FIELDS[kind])
    require(p["kind"] == kind + "48" and p["aud"] == ORIGIN)
    require(type(p["at"]) is int and 0 < p["at"] <= clock + 30)
    require(re.fullmatch("[a-f0-9]{32}", p["nonce"]))
    for name in ("job", "service", "stop", "claim", "answer"):
        if name in p:
            require(re.fullmatch("[a-f0-9]{64}", p[name]))
    if kind == "publish":
        require(type(p["listed"]) is int and p["listed"] in (0, 1))
        require(type(p["limit"]) is int and 1 <= p["limit"] <= 10)
        require(type(p["until"]) is int and p["at"] < p["until"] <= p["at"] + 86400)
        require(re.fullmatch("sealed(?:49|50)-[a-z][a-z0-9-]{0,30}", p["label"]))
    if kind in ("call", "answer"):
        text = p["text"]
        require(text.startswith("AL49:") and 49 <= len(b64(text[5:])) <= 1448)
    body = DOMAIN + compact(dict(sorted(p.items())))
    Ed25519PublicKey.from_public_bytes(b64(p["key"], 32)).verify(b64(msg["sig"], 64), body)
    return p, digest(body)


def checked_request(path, clock):
    doc = load_file(path)
    if "format" in doc:
        shape(doc, "format intent claim noticed")
        require(doc["format"] == FORMAT)
        i, intent = checked(doc["intent"], "stop", clock)
        c, claim = checked(doc["claim"], "claim", clock)
        n, notice = checked(doc["noticed"], "noticed", clock)
        caller, provider, service, job = i["key"], c["key"], i["service"], i["job"]
        require(n["key"] == provider and n["job"] == c["job"] == job)
        require(n["claim"] == claim and n["stop"] == intent)
        stamps = [i["at"], c["at"], n["at"]]
        require(max(stamps) - min(stamps) <= 86460 and n["at"] >= max(stamps[:2]) - 30)
        outcome = "provider_saw_stop"
        ids = (intent, claim, notice)
    else:
        shape(doc, "offer call claim answer confirm")
        p, service = checked(doc["offer"], "publish", clock)
        q, job = checked(doc["call"], "call", clock)
        c, claim = checked(doc["claim"], "claim", clock)
        a, answer = checked(doc["answer"], "answer", clock)
        f, confirmation = checked(doc["confirm"], "confirm", clock)
        provider, caller = p["key"], q["key"]
        require(p["peer"] == f["key"] == caller and c["key"] == a["key"] == provider)
        require(q["service"] == service and c["job"] == a["job"] == f["job"] == job)
        require(a["claim"] == claim and f["answer"] == answer)
        for x, y in ((p, q), (q, c), (c, a), (a, f)):
            require(x["at"] - 30 <= y["at"] < p["until"])
        require(f["decision"] in ("accept", "dispute"))
        outcome = "caller_accepted" if f["decision"] == "accept" else "caller_disputed"
        ids = (service, job, claim, answer, confirmation)
    require(caller != provider)
    return dict(caller=caller, provider=provider, service=service, job=job, outcome=outcome, ids=ids,
                limit=None if "format" in doc else p["limit"],
                code=digest(compact([FORMAT, caller, provider, service, job])))


def inspect(path, code, clock):
    result = checked_request(path, clock)
    require(result["code"] == code)
    return result["outcome"], result["ids"]


def review(code, first, second=None):
    require(type(code) is str and re.fullmatch("[a-f0-9]{64}", code))
    clock = int(time.time())
    outcome, ids = inspect(first, code, clock)
    multiple = False
    if second is not None:
        other, more = inspect(second, code, clock)
        if more != ids:
            multiple = True
            outcome = "different_records" if outcome == other else "conflict"
            ids += more
    return dict(scope="desktop-request", state="review_required" if multiple else "verified",
                verified=not multiple, signaturesVerified=True, signatures=len(set(ids)),
                codeMatched=True, distinctRecords=2 if multiple else 1, outcome=outcome,
                historyOnly=True, authorization="none", inferenceChecked=False,
                executionStopped=None, costStopped=None)


if __name__ == "__main__":
    try:
        print(json.dumps(review(*sys.argv[1:]), separators=(",", ":")))
    except Exception:
        print("No verdict. Use request_check.py ORIGINAL_CODE RECEIPT [SECOND_RECEIPT].", file=sys.stderr)
        sys.exit(1)
