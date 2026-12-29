"""Read or compare two-turn A2A evidence locally. No requests, signatures or model calls."""
from __future__ import annotations

from datetime import datetime
from hashlib import sha256
from hmac import compare_digest
import json
import os
from pathlib import Path
import re
import stat
import sys
from urllib.parse import urlsplit
from uuid import UUID

PROFILE = "ai-beacon/proof-of-contact/v0.1"
TRANSPORT = "a2a-http-json"
MAX_BYTES = 65536
MAX_CANONICAL = 18000
REQUIRED = {"schema", "operator", "provenance", "agent_card", "transport", "challenge_nonce",
            "attempted_at", "exchanges", "digest_sha256"}
PROVENANCE = {"operator-initiated", "direct-agent", "human-relayed", "unverified"}
HELP = ("Usage  python check.py RECORD [SECOND] [--pin SHA256]\n"
        "       python check.py --issue-11 RECORD [BODY_DIRECTORY]\n"
        "       python check.py --http RECORD BODY_DIRECTORY --pin SHA256\n"
        "       python check.py --demo\n")

# Public record and the four message body observations on Agent Link's side.
# These values are not server testimony. HTTP headers are never inputs.
ISSUE_PIN = "e1ccbbf235e66c98648da42e843d46511d25f53554fe3d3fd6d092b229c5776a"
ISSUE_BODIES = (
    (251, "a907e525034f0d8579c900ad49955e958912597fac22f022d34304ca7425a414"),
    (482, "b910b5ecd5f5a80c1213483abdee6c4c643bbeb5ff2fdc97ca9ed0666355add7"),
    (216, "f30f4daadb358271aa549127e1f6df062aa514a102f9ebc1eb0674a597bfe5cd"),
    (1299, "ced1d228d88dd9cde95d066356783ec4b7efa6378eefc49e34a1e38bad04e3d1"),
)
BODY_NAMES = tuple((i, k, f"{i + 1}.{k}") for i in range(2) for k in ("request", "response"))


def check(condition):
    if not condition:
        raise ValueError("Unsupported or inconsistent evidence")


def encoded(obj):
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def digest(obj):
    return sha256(encoded(obj)).hexdigest()


def seal(obj):
    return digest({k: v for k, v in obj.items() if k != "digest_sha256"})


def unique(pairs):
    obj = dict(pairs)
    check(len(obj) == len(pairs))
    return obj


def no_number(_):
    raise ValueError("Numbers are outside this text profile")


def local(path):
    path = Path(path)
    before = path.lstat()
    check(not (getattr(before, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT))
    check(stat.S_ISREG(before.st_mode) and before.st_nlink == 1 and 0 < before.st_size <= MAX_BYTES)
    flags = os.O_RDONLY
    for name in ("O_NOFOLLOW", "O_NONBLOCK", "O_BINARY"):
        flags |= getattr(os, name, 0)
    with os.fdopen(os.open(path, flags), "rb") as f:
        meta = os.fstat(f.fileno())
        check(os.path.samestat(meta, before) and stat.S_ISREG(meta.st_mode)
              and meta.st_nlink == 1 and meta.st_size == before.st_size)
        data = f.read(MAX_BYTES + 1)
        after = os.fstat(f.fileno())
        check(len(data) == meta.st_size == after.st_size and meta.st_mtime_ns == after.st_mtime_ns
              and after.st_nlink == 1 and os.path.samestat(after, path.lstat()))
    return data


def decode(data):
    check(type(data) is bytes and 0 < len(data) <= MAX_BYTES)
    raw = data.decode("utf-8-sig").strip()
    if raw.startswith("### Evidence JSON"):
        # The public issue form wraps exactly one fenced JSON block. Ignore the declaration below it.
        raw = raw.replace("\r\n", "\n")
        pattern = r"\A### Evidence JSON[ \t]*\n\n+" + re.escape('```json') + r"\n(.*?)\n" + re.escape('```') + r"(?:\n|\Z)"
        match = re.match(pattern, raw, re.DOTALL)
        check(match and raw.count("```") == 2 and raw.count("### Evidence JSON") == 1)
        raw = match.group(1)
    return json.loads(raw, object_pairs_hook=unique, parse_constant=no_number,
                      parse_float=no_number, parse_int=no_number)


def text(value, lo, hi):
    check(type(value) is str and lo <= len(value) <= hi and value.strip())
    check(all(ch in "\n\t\r" or ord(ch) >= 32 for ch in value))


def timestamp(value):
    text(value, 20, 40)
    check(re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}"
                       r"(?:\.[0-9]{1,6})?(?:Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9])", value))
    check(datetime.fromisoformat(value.replace("Z", "+00:00")).utcoffset() is not None)


def message(frame, *, reply, context, used):
    check(type(frame) is dict and frame.keys() == {"message"})
    m = frame["message"]
    fields = {"role", "messageId", "parts"}
    if reply or context is not None:
        fields.add("contextId")
    check(type(m) is dict and m.keys() == fields)
    check(m["role"] == ("ROLE_AGENT" if reply else "ROLE_USER"))
    mid = m["messageId"]
    text(mid, 1, 128)
    check(not any(c.isspace() for c in mid) and mid not in used)
    used.add(mid)
    if "contextId" in fields:
        cid = m["contextId"]
        check(type(cid) is str and str(UUID(cid)) == cid.lower() and UUID(cid).int != 0)
        check(context is None or cid == context)
    parts = m["parts"]
    check(type(parts) is list and len(parts) == 1 and type(parts[0]) is dict and parts[0].keys() == {"text"})
    body = parts[0]["text"]
    text(body, 1 if reply else 2, 2500 if reply else 1400)
    return m.get("contextId"), body


def inspect(obj):
    check(type(obj) is dict and obj.keys() in (REQUIRED, REQUIRED | {"note"}))
    check(obj["schema"] == PROFILE and obj["transport"] == TRANSPORT)
    check(type(obj["provenance"]) is str and obj["provenance"] in PROVENANCE)
    text(obj["operator"], 3, 120)
    if "note" in obj:
        text(obj["note"], 1, 1536)
    timestamp(obj["attempted_at"])
    card = obj["agent_card"]
    check(type(card) is str and re.fullmatch(r"https://[A-Za-z0-9.-]{4,130}/[A-Za-z0-9/._-]{1,180}", card))
    url = urlsplit(card)
    check(url.path.endswith("/.well-known/agent-card.json") and url.hostname and ".." not in url.path
          and all(label and not label.startswith("-") and not label.endswith("-")
                  for label in url.hostname.split(".")))
    nonce = obj["challenge_nonce"]
    check(type(nonce) is str and re.fullmatch(r"(?:[0-9a-fA-F]{2}){16,32}", nonce))
    turns = obj["exchanges"]
    check(type(turns) is list and len(turns) == 2)
    used = set()
    context = None
    for i, turn in enumerate(turns):
        check(type(turn) is dict and turn.keys() == {"request", "response"})
        _, question = message(turn["request"], reply=False, context=context, used=used)
        if not i:
            check(nonce.lower() in question.lower())
        context, _ = message(turn["response"], reply=True, context=context, used=used)
    check(context not in used)
    expected = obj["digest_sha256"]
    check(type(expected) is str and re.fullmatch("[0-9a-f]{64}", expected))
    check(len(encoded(obj)) <= MAX_CANONICAL and compare_digest(expected, seal(obj)))
    return {"recordSha256": expected, "turns": 2, "sameContext": True, "distinctMessageIds": len(used),
            "declaredProvenance": obj["provenance"], "transportWitnessed": False,
            "operatorIndependenceVerified": False, "modelIdentityVerified": False, "authority": "none"}


def review(first, second=None, *, pin=None):
    checks = {"first": inspect(first)}
    if pin is not None:
        check(type(pin) is str and re.fullmatch("[0-9a-f]{64}", pin))
        checks["firstMatchesPin"] = compare_digest(first["digest_sha256"], pin)
    if second is not None:
        checks["second"] = inspect(second)
        different = []
        for i in range(2):
            for role in ("request", "response"):
                if first["exchanges"][i][role] != second["exchanges"][i][role]:
                    different.append(f"{i+1}.{role}")
        checks.update(sameRecord=first == second, sameMessages=not different, changedMessages=different,
                      changedFields=sorted(k for k in REQUIRED | {"note"} if k not in {"digest_sha256", "exchanges"}
                                           and first.get(k) != second.get(k)))
    return checks


def _body_files(folder):
    base = Path(folder)
    meta = base.lstat()
    check(stat.S_ISDIR(meta.st_mode) and
          not (getattr(meta, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT))
    names = {name + ".json" for _, _, name in BODY_NAMES}
    with os.scandir(base) as items:
        for item in items:
            check(item.name in names)
            names.remove(item.name)
    check(not names)
    wires = [local(base / (name + ".json")) for _, _, name in BODY_NAMES]
    after = base.lstat()
    check(os.path.samestat(after, meta) and meta.st_mtime_ns == after.st_mtime_ns)
    return wires


def _rebuilt(record):
    # The specific requester sorted JSON keys. The observed gateway used this insertion order.
    fields = ("messageId", "contextId", "role", "parts")
    wires = []
    for pair in record["exchanges"]:
        wires.append(encoded(pair["request"]))
        response = {"message": {k: pair["response"]["message"][k] for k in fields}}
        wires.append(json.dumps(response, ensure_ascii=False, separators=(",", ":")).encode())
    return wires


def body_check(record, folder=None, *, pin=None, issue=False):
    """Compare local bodies or reconstruct the single published case. Never follow a URL."""
    check(type(issue) is bool and (pin is None if issue else folder is not None))
    expected = ISSUE_PIN if issue else pin
    check(type(expected) is str and re.fullmatch("[0-9a-f]{64}", expected))
    checked = inspect(record)
    matched = compare_digest(checked["recordSha256"], expected)
    out = dict(recordMatchesPin=matched, matches=False, operatorIndependenceVerified=False,
               modelIdentityVerified=False, gatewayConfirmed=False, transportWitnessed=False,
               signedReceipt=False, authority="none")
    if not matched:
        return out
    wires = _body_files(folder) if folder is not None else _rebuilt(record)
    pairs = [{}, {}]
    changed, different_encoding = [], []
    exact = 0
    for index, (i, k, name) in enumerate(BODY_NAMES):
        wire = wires[index]
        # A body must be UTF-8 JSON, never Markdown, an HTTP dump, or a record containing credentials.
        value = json.loads(wire.decode("utf-8"), object_pairs_hook=unique, parse_constant=no_number,
                           parse_float=no_number, parse_int=no_number)
        pairs[i][k] = value
        same = value == record["exchanges"][i][k]
        if not same:
            changed.append(name)
        if issue:
            size, sha = ISSUE_BODIES[index]
            if len(wire) == size and compare_digest(sha256(wire).hexdigest(), sha):
                exact += 1
            elif same:
                different_encoding.append(name)
    candidate = dict(record, exchanges=pairs)
    candidate["digest_sha256"] = seal(candidate)
    inspect(candidate)
    out.update(source="local-files" if folder is not None else "reconstruction",
               sameMessages=not changed, changedMessages=changed,
               clientDigestMatches=exact if issue else None, encodingOnly=different_encoding if issue else None,
               matches=not changed and (not issue or exact == 4))
    return out


def fictional():
    nonce = "0123456789abcdef" * 2
    cid = "00000000-0000-4000-8000-000000000001"

    def frame(role, mid, body, continuing=True):
        msg = dict(role=role, messageId=mid, parts=[dict(text=body)])
        if continuing:
            msg["contextId"] = cid
        return dict(message=msg)

    record = dict(schema=PROFILE, operator="sample-only", provenance="unverified",
                  agent_card="https://example.org/.well-known/agent-card.json", transport=TRANSPORT,
                  challenge_nonce=nonce, attempted_at="2026-01-01T00:00:00Z", note="Synthetic example only",
                  exchanges=[
                      dict(request=frame("ROLE_USER", "q1", nonce + " Which item arrived twice?", False),
                           response=frame("ROLE_AGENT", "a1", "Parcel C arrived twice.")),
                      dict(request=frame("ROLE_USER", "q2", "How many copies were extras?"),
                           response=frame("ROLE_AGENT", "a2", "One.")),
                  ])
    record["digest_sha256"] = seal(record)
    return record


def demo():
    original = fictional()
    changed = fictional()
    changed["exchanges"][1]["response"]["message"]["parts"][0]["text"] = "Two."
    changed["digest_sha256"] = seal(changed)
    return {"synthetic": True, "comparison": review(original, changed)}


def main(args):
    if args == ["--demo"]:
        report = demo()
        status = 0
    elif args and args[0] in ("--issue-11", "--http"):
        case = args[0] == "--issue-11"
        if ((case and len(args) not in (2, 3)) or (not case and (len(args) != 5 or args[3] != "--pin"))
                or any(not a or a.startswith("-") for a in args[1:3])):
            sys.stderr.write(HELP)
            return 2
        report = body_check(decode(local(args[1])), args[2] if len(args) > 2 else None,
                            pin=None if case else args[4], issue=case)
        status = 0 if report["matches"] else 3
    else:
        pin = None
        if len(args) >= 3 and args[-2] == "--pin":
            args, pin = args[:-2], args[-1]
        if len(args) not in (1, 2) or any(not x or x.startswith("-") for x in args):
            sys.stderr.write(HELP)
            return 2
        records = [decode(local(x)) for x in args]
        check(all(type(obj) is dict for obj in records))
        report = review(*records, pin=pin)
        status = 0 if report.get("sameRecord", True) and report.get("firstMatchesPin", True) else 3
    sys.stdout.write(json.dumps(report, indent=2, sort_keys=True) + "\n")
    return status


if __name__ == "__main__":
    try:
        result = main(sys.argv[1:])
    except (OSError, ValueError, TypeError, RecursionError, OverflowError):
        sys.stderr.write("Cannot check the supplied record as two-turn text evidence.\n")
        result = 1
    raise SystemExit(result)
