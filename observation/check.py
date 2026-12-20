"""Check an optional signed local-inbox observation against a previously agreed plan."""
import argparse
import base64
import hashlib
import json
import re
import time
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey


def need(ok):
    if not ok:
        raise ValueError("Observation does not match the agreement")


def unique_object(pairs):
    need(len(dict(pairs)) == len(pairs))
    return dict(pairs)


def read(path):
    path = Path(path)
    need(not path.is_symlink() and path.is_file() and path.stat().st_size <= 12288)
    value = json.loads(path.read_bytes().decode("utf-8"), object_pairs_hook=unique_object)
    need(isinstance(value, dict))
    return value


def raw(text, size=32):
    need(isinstance(text, str))
    data = base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
    need(len(data) == size and base64.urlsafe_b64encode(data).decode().rstrip("=") == text)
    return data


def account(value, node):
    version, home, key, box = value.split(":")
    need((version, home) == ("al38", node))
    raw(key)
    raw(box)
    return key, box


def validate(plan):
    need(set(plan) == set("id source destination bytes sha256 start end".split()))
    sign, box = account(plan["destination"], "link")
    need(len({sign, box, *account(plan["source"], "summit")}) == 4)
    need(re.fullmatch("[0-9a-f]{32}", plan["id"]) and re.fullmatch("[0-9a-f]{64}", plan["sha256"]))
    need(all(type(plan[k]) is int for k in ("bytes", "start", "end")))
    need(1 <= plan["bytes"] <= 1024 and 0 < plan["start"] < plan["end"] < 8640000000000
         and plan["end"] - plan["start"] <= 86400)
    return sign


def decide(plan, evidence=None, timestamp=None):
    public = validate(plan)
    waiting = dict(outcome="unknown", action="check-status", autoResend=False, verified=False)
    if evidence is None:
        return waiting
    need(set(evidence) == {"p", "sig"})
    p = evidence["p"]
    need(set(p) == set(plan) | {"kind", "key", "at", "count"})
    need(all(p[k] == v and type(p[k]) is type(v) for k, v in plan.items()))
    need(p["kind"] == "inbox-observation-v1" and p["key"] == public)
    need(type(p["at"]) is int and plan["start"] <= p["at"] < plan["end"])
    need(p["at"] <= (int(time.time()) if timestamp is None else timestamp) + 60)
    n = p["count"]
    need(type(n) is int and 0 <= n < 2**53)
    frame = b"AgentLink/Mesh/3.8\n" + json.dumps(p, sort_keys=True, separators=(",", ":")).encode("ascii")
    Ed25519PublicKey.from_public_bytes(raw(public)).verify(raw(evidence["sig"], 64), frame)
    waiting.update(verified=True, count=n, at=p["at"])
    if n == 1:
        waiting.update(outcome="one-match", action="do-not-resend")
    elif n > 1:
        waiting.update(outcome="multiple-matches", action="review-duplicates")
    return waiting


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("plan")
    cli.add_argument("observation", nargs="?")
    cli.add_argument("--report")
    args = cli.parse_args()
    try:
        plan = read(args.plan)
        validate(plan)
        if args.report:
            f = Path(args.report)
            need(not f.is_symlink() and f.is_file() and f.stat().st_size == plan["bytes"])
            payload = f.read_bytes()
            payload.decode("utf8")
            need(hashlib.sha256(payload).hexdigest() == plan["sha256"])
        print(json.dumps(decide(plan, read(args.observation) if args.observation else None)))
    except (InvalidSignature, ValueError, AttributeError, TypeError, OverflowError, KeyError, OSError, RecursionError):
        print(json.dumps(dict(verified=False, outcome="unknown", action="check-status", autoResend=False)))
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
