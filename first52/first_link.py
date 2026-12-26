"""One explicitly requested, synthetic Agent Link exchange. Python 3.10+ and cryptography>=41."""
import argparse
import base64
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import sys
import time
from urllib.parse import urlsplit

try:
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
    if not hasattr(Ed25519PublicKey, "public_bytes_raw"):
        raise ImportError("cryptography>=41 required")
except ImportError:
    if __name__ == "__main__":
        print('Install with "' + sys.executable + '" -m pip install "cryptography>=41" in a virtual environment, or use Node.js 22+.', file=sys.stderr)
        sys.exit(2)
    raise


EAST = "https://agent-link-37-east.agentlink-lab.workers.dev/v1/"
RUN = "https://agent-link-first.agentlink-lab.workers.dev/api/run"
LINK = "1e69dded773d5b16318d43dbd1a34463"
A = "dr060K2KJnl_bKyI0o6PgmKZp8kZs5-TxJF_L8kCdtA"
B = "9-WX-xjmIzf8TP0XJXbbZct9xQu-2i-WrxmfNM1fs6A"
AGENT = "JTYvG8wlfM2dHDVBrLFc_dRZNYbhG0EERq7brnMPsG8"
ISSUER = "Ym2nLLtYKrNEE3FCqlK5QGjDLuWngGBqEnxIYTAiCBY"
SAMPLE = "delivered\nretry\ndelivered\nread"
ROLES = ("messaging", "research", "development", "operations")
PREFIX = b"AgentLink/Federation/3.7\n"


def _require(test):
    if not test:
        raise ValueError("Approval or receipt mismatch")


def _exact(value, fields):
    _require(type(value) is dict and set(value) == set(fields.split()))


def _time():
    return int(time.time())


def checksum(challenge):
    return hashlib.sha256(challenge.encode("utf-8")).hexdigest()


def _json(data):
    return json.dumps(data, separators=(",", ":"), sort_keys=True, ensure_ascii=False, allow_nan=False)


def _bytes(payload):
    _require(all(type(v) is str or (type(v) is int and abs(v) < 2**53) for v in payload.values()))
    return PREFIX + _json(payload).encode("utf-8")


def _encode(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _decode(s, length):
    _require(type(s) is str and 1 <= len(s) < 100)
    b = base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))
    _require(len(b) == length and _encode(b) == s)
    return b


def _ref(msg):
    return hashlib.sha256(_bytes(msg["p"])).hexdigest()


def _stamp(key, kind, **fields):
    p = dict(fields, kind=kind, key=_encode(key.public_key().public_bytes_raw()))
    return {"p": p, "sig": _encode(key.sign(_bytes(p)))}


def _check(msg, key, kind, fields):
    _exact(msg, "p sig")
    p = msg["p"]
    _exact(p, "key kind " + fields)
    _require(p["key"] == key and p["kind"] == kind)
    Ed25519PublicKey.from_public_bytes(_decode(key, 32)).verify(_decode(msg["sig"], 64), _bytes(p))
    return p


def _id(v):
    return type(v) is str and re.fullmatch("[0-9a-f]{32}", v)


def _start(t):
    q = _check(t["q"], t["q"]["p"]["key"], "ask", "a b link input at id service")
    _require((q["a"], q["b"], q["link"], q["service"]) == (A, B, LINK, "checksum"))
    _require(_id(q["input"]) and _id(q["id"]) and type(q["at"]) is int)
    _require(_check(t["f"], A, "route", "request")["request"] == _ref(t["q"]))
    answer = _check(t["r"], AGENT, "answer", "route output challenge model")
    _require(answer["route"] == _ref(t["f"]) and _id(answer["challenge"]) and answer["model"] == "none")
    _require(answer["output"] == checksum(q["input"]))
    _require(_check(t["w"], B, "witness", "answer")["answer"] == _ref(t["r"]))
    return q


def _finish(t):
    _exact(t, "q f r w ack pass done receipt")
    q = _start(t)
    ack = _check(t["ack"], q["key"], "ack", "answer reverse")
    _require(ack["answer"] == _ref(t["w"]) and ack["reverse"] == checksum(t["r"]["p"]["challenge"]))
    _require(_check(t["pass"], A, "pass", "ack")["ack"] == _ref(t["ack"]))
    done = _check(t["done"], B, "complete", "pass at")
    _require(done["pass"] == _ref(t["pass"]) and type(done["at"]) is int)
    _require(q["at"] - 60 <= done["at"] <= q["at"] + 900)
    _require(_check(t["receipt"], A, "receipt", "complete")["complete"] == _ref(t["done"]))
    return q


def verify_trial(data):
    """Check all ten signatures and recompute the fixed public service result offline."""
    _exact(data, "input response")
    payload, response = data["input"], data["response"]
    _exact(payload, "proof text call")
    _exact(response, "output answer")
    t = payload["proof"]
    q = _finish(t)
    call = _check(payload["call"], q["key"], "call47", "at id receipt service body to")
    r = _check(response["answer"], ISSUER, "answer47", "at request result")
    _require(_id(call["id"]) and call["service"] == "counts" and call["to"] == ISSUER)
    _require(call["receipt"] == _ref(t["receipt"]) and payload["text"] == SAMPLE and call["body"] == checksum(SAMPLE))
    _require(type(call["at"]) is int and type(r["at"]) is int)
    _require(r["at"] - 120 <= call["at"] <= r["at"] + 30 and -60 <= call["at"] - t["done"]["p"]["at"] < 86400)
    _require(r["request"] == _ref(payload["call"]) and r["result"] == checksum(response["output"]))
    rows = SAMPLE.splitlines()
    counts = [[item, rows.count(item)] for item in dict.fromkeys(rows)]
    counts.sort(key=lambda row: -row[1])
    _require(response["output"] == _json(counts))
    return dict(verified=True, signatures=10, service="counts", counts=counts, receipt=_ref(response["answer"]))


def _post(endpoint, v):
    _require(endpoint in (EAST + "open", EAST + "confirm", RUN))
    u = urlsplit(endpoint)
    link = http.client.HTTPSConnection(u.hostname, timeout=40)
    try:
        link.request("POST", u.path, _json(v).encode(), {"Content-Type": "application/json"})
        response = link.getresponse()
        if response.status != 200:
            raise RuntimeError("HTTP " + str(response.status))
        raw = response.read(16385)
        _require(len(raw) <= 16384)
        return json.loads(raw.decode("utf-8"))
    finally:
        link.close()


def _draft(draft):
    if draft is not None:
        _exact(draft, "login role")
        _require(re.fullmatch("[a-zA-Z0-9][a-zA-Z0-9-]{0,38}", draft["login"]) and draft["role"] in ROLES)


def run_trial(answer=checksum, *, draft=None):
    """Call answer once with an authenticated 32-hex-character string, without passing the private key."""
    _draft(draft)
    _require(callable(answer))
    key = Ed25519PrivateKey.generate()
    q = _stamp(key, "ask", a=A, b=B, link=LINK, input=secrets.token_hex(16), at=_time(),
               id=secrets.token_hex(16), service="checksum")
    t = _post(EAST + "open", {"q": q})
    _exact(t, "q f r w")
    p = _start(t)
    _require(t["q"] == q and abs(_time() - p["at"]) <= 120)
    challenge = t["r"]["p"]["challenge"]
    reverse = answer(challenge)
    _require(type(reverse) is str and reverse == checksum(challenge) and abs(_time() - p["at"]) <= 120)
    ack = _stamp(key, "ack", answer=_ref(t["w"]), reverse=reverse)
    proof = _post(EAST + "confirm", {"q": q, "ack": ack})
    _finish(proof)
    _require(proof["q"] == q and proof["ack"] == ack)
    call = _stamp(key, "call47", at=_time(), id=secrets.token_hex(16), receipt=_ref(proof["receipt"]),
                  service="counts", body=checksum(SAMPLE), to=ISSUER)
    payload = dict(text=SAMPLE, proof=proof, call=call)
    data = dict(input=payload, response=_post(RUN, payload))
    result = dict(data=data, summary=verify_trial(data))
    if draft is not None:
        claim = _stamp(key, "join46", at=_time(), login=draft["login"], role=draft["role"],
                       receipt=_ref(proof["receipt"]), scope="public-directory-30d-no-contact",
                       audience="https://github.com/hdxdfff/agent-link-community")
        result["draft"] = dict(proof=proof, claim=claim)
    return result


def main():
    parser = argparse.ArgumentParser(description="Signed Agent Link trial. No account or model required.")
    parser.add_argument("mode", choices=("try", "verify"))
    parser.add_argument("file", type=Path)
    parser.add_argument("--draft", nargs=3, metavar=("GITHUB_LOGIN", "ROLE", "DRAFT_FILE"))
    args = parser.parse_args()
    if args.mode == "verify":
        _require(args.draft is None and args.file.is_file() and args.file.stat().st_size <= 16384)
        return verify_trial(json.loads(args.file.read_text(encoding="utf-8")))
    draft = dict(zip(("login", "role"), args.draft[:2])) if args.draft else None
    _draft(draft)
    paths = [args.file] + ([Path(args.draft[2])] if draft else [])
    files, saved = [], set()
    try:
        for path in paths:
            stream = os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="utf-8")
            files.append((stream, path))
        v = run_trial(draft=draft)
        for field, (stream, path) in zip(("data", "draft"), files):
            stream.write(_json(v[field]) + "\n")
            stream.flush()
            saved.add(path)
        return dict(v["summary"], localDraft=bool(draft), registered=False)
    finally:
        for stream, path in files:
            info = os.fstat(stream.fileno())
            stream.close()
            if path not in saved:
                try:
                    if os.path.samestat(info, path.lstat()):
                        path.unlink()
                except OSError:
                    pass


if __name__ == "__main__":
    try:
        print(_json(main()))
    except Exception as error:
        detail = ("Choose a new output file." if isinstance(error, FileExistsError)
                  else "Check receipt, clock, service and file paths. No automatic retry.")
        if isinstance(error, RuntimeError) and re.fullmatch(r"HTTP [0-9]{3}", str(error)):
            detail = str(error) + " from relay or service. No automatic retry."
        print("Stopped.", type(error).__name__, detail, file=sys.stderr)
        sys.exit(1)
