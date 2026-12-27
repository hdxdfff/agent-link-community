"""Offline Task receipt reader. Independent of the JavaScript implementation."""
from datetime import datetime, timezone
from pathlib import Path
from hashlib import sha256
import json
import re
import sys
import time
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from verify import unique, require, decode

BASE = "https://agent-link-tasks.agentlink-lab.workers.dev"
URI = BASE + "/extensions/task-receipt/v1"
FORMAT = "AgentLink/Task/1"
COMPLETE = "TASK_STATE_COMPLETED"
CANCEL = "TASK_STATE_CANCELED"


def obj(v, keys):
    require(type(v) is dict and set(v) == set(keys.split()))
    return v


def bounded(path):
    p = Path(path)
    require(not p.is_symlink() and p.is_file())
    with p.open("rb") as f:
        raw = f.read(32769)
    require(0 < len(raw) <= 32768)
    return json.loads(raw.decode("utf-8"), object_pairs_hook=unique)


def pin():
    value = obj(bounded(Path(__file__).with_name("task-issuer.json")), "issuer uri")
    require(value["uri"] == URI)
    decode(value["issuer"], 32)
    return value["issuer"]


def wire(p):
    require(all(type(x) is str and x.isascii() for x in p.values()))
    return b"AgentLink/Federation/3.7\n" + json.dumps(
        p, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("ascii")


def matches(v, n=32):
    return type(v) is str and re.fullmatch("[a-f0-9]{"+str(n)+"}", v) is not None


def signature(signed, kind, fields, key):
    obj(signed, "p sig")
    p = obj(signed["p"], "key kind "+fields)
    require(p["kind"] == kind and p["key"] == key and p["aud"] == URI)
    Ed25519PublicKey.from_public_bytes(decode(key, 32)).verify(decode(signed["sig"], 64), wire(p))
    return p


def instant(v):
    require(type(v) is str and re.fullmatch("[1-9][0-9]{12}", v))
    return int(v)


def iso(t):
    dt = datetime.fromtimestamp(t // 1000, timezone.utc)
    return dt.strftime("%Y-%m-%dT%H:%M:%S.") + f"{t % 1000:03d}Z"


def verify_outcome(data, issuer, expected, now=None):
    obj(data, "format input task")
    require(data["format"] == FORMAT and type(data["input"]) is str)
    require(re.fullmatch(r"agentlink\.check\.[a-f0-9]{32}", data["input"]))
    require(matches(expected, 64))
    t = data["task"]
    require(type(t["metadata"]) is dict and set(t["metadata"]) == {URI})
    pair = obj(t["metadata"][URI], "request terminal")
    f = signature(pair["terminal"], "a2a.check.terminal.1",
                  "aud request task state accepted closed expires result", issuer)
    req = pair["request"]
    p = signature(req, "a2a.check.request.1", "aud issuer workspace message context input mode at",
                  req["p"]["key"])
    require(p["issuer"] == issuer and p["key"] != issuer)
    require(sha256(wire(p)).hexdigest() == expected == f["request"])
    require(all(matches(v) for v in [p["workspace"], p["message"], p["context"], f["task"]]))
    require(t["id"] == f["task"] and t["contextId"] == p["context"])
    require(p["input"] == sha256(data["input"].encode("ascii")).hexdigest())
    state = f["state"]
    require(state in (COMPLETE, CANCEL) and p["mode"] in ("direct", "deferred", "stream"))
    require(t["status"] == dict(state=state, timestamp=iso(instant(f["closed"]))))
    start, end, until = [instant(f[x]) for x in ("accepted", "closed", "expires")]
    at = instant(p["at"])
    clock = time.time_ns() // 1000000 if now is None else now
    require(type(clock) is int and until - 1800000 <= start <= end < until)
    require(start - 120000 <= at <= start + 30000 and end <= clock + 30000 and at <= clock + 60000)
    if p["mode"] != "deferred":
        require(start == end and state == COMPLETE)
    elif state == COMPLETE:
        require(end >= start + 15000)
    else:
        require(end < start + 15000)
    if state == COMPLETE:
        obj(t, "id contextId status artifacts metadata")
        require(f["result"] == p["input"])
        require(t["artifacts"] == [dict(artifactId=t["id"], name="SHA-256", parts=[dict(text=p["input"])])])
    else:
        obj(t, "id contextId status metadata")
        require(f["result"] == "")
    return dict(verified=True, signatures=2, request=expected, task=t["id"], state=state, mode=p["mode"],
                historyOnly=True, authorization="none", independentOwnerVerified=False, inferenceChecked=False,
                executionStopped=None, costStopped=None)


def review(directory, issuer=None):
    trusted = pin() if issuer is None else issuer
    folder = Path(directory)
    names = ("complete", "cancel")
    codes = obj(bounded(folder / "original.json"), "complete cancel")
    records = [bounded(folder / (n+".json")) for n in names]
    checked = [verify_outcome(item, trusted, codes[n]) for item, n in zip(records, names)]
    a, b = [x["task"]["metadata"][URI]["request"]["p"] for x in records]
    require(all(a[k] == b[k] for k in ("workspace", "key", "context")))
    require(a["message"] != b["message"] and a["input"] != b["input"])
    require(checked[0]["task"] != checked[1]["task"] and a["mode"] == "direct" and b["mode"] == "deferred")
    require([x["state"] for x in checked] == [COMPLETE, CANCEL])
    return dict(verified=True, states=[COMPLETE, CANCEL], requests=[codes[n] for n in names], signatures=4,
                workspaces=1, historyOnly=True, authorization="none", independentOwnerVerified=False,
                inferenceChecked=False, executionStopped=None, costStopped=None)


def one(code, file):
    return verify_outcome(bounded(file), pin(), code)


if __name__ == "__main__":
    try:
        if len(sys.argv) == 3 and sys.argv[1] == "--check":
            result = review(sys.argv[2])
        elif len(sys.argv) == 4 and sys.argv[1] == "--receipt":
            result = one(sys.argv[2], sys.argv[3])
        else:
            raise SystemExit("Use task_check.py --check SAVED_DIRECTORY or --receipt ORIGINAL_CODE RECORD")
        print(json.dumps(result, separators=(",", ":")))
    except Exception:
        raise SystemExit("No verdict. Check the original request codes, issuer pin and both task records.") from None
