"""Check the two original operator signatures against an agreed private receipt."""
from __future__ import annotations

import getpass
import json
from pathlib import Path
import re
import stat
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))
try:
    from agentlink_messenger.operator_trial import review_operator_offers, verify_operator_receipt
    from agentlink_messenger._wire import Rejected, dumps, exact, load_exact_bytes, require, sha, signed, tag
except ImportError:
    sys.exit("Use the full kit and Python 3.10+ with PyNaCl 1.6.2 or later (1.x).")


FORMAT = "AgentLink/OperatorReview/1"
KIND = "trial.receipt-review"


def verify(receipt: bytes, pair: bytes, expected: str, now: int):
    data = exact(load_exact_bytes(receipt, 32768), "bundle closures")
    record = verify_operator_receipt(receipt, expected_code=expected)
    deal = review_operator_offers(*(dumps(o) for o in data["bundle"]["offers"]))
    require(deal.code == expected and deal.public_relays == 2 and deal.host is not None)
    document = exact(load_exact_bytes(pair, 1024), "format first reply")
    require(document["format"] == FORMAT)
    first = deal.host
    binding = sha(dumps([FORMAT, record.protocol, expected, record.summary,
                         *(tag(v) for v in data["closures"])]))
    lower = max(v["p"]["at"] for v in data["closures"])
    expires = record.active_until + 48*3600
    times = []
    for part, name, side in (("A", "first", first), ("B", "reply", 1-first)):
        raw = document[name]
        require(type(raw) is str and len(raw) == 105)
        m = re.fullmatch(r"ALRC1-([AB])-([1-9][0-9]{9})-([A-Za-z0-9_-]{86})", raw)
        require(m is not None and m[1] == part)
        at = int(m[2])
        require(lower <= at < expires and at <= now+30)
        key = deal.nodes[side].operator_key
        fields = dict(key=key, kind=KIND, side=side, at=at, binding=binding,
                      recipient=deal.nodes[1-side].operator_key,
                      prior="none" if part == "A" else sha(document["first"].encode("ascii")))
        signed(dict(p=fields, sig=m[3]), key, KIND, "side at binding recipient prior")
        times.append(at)
    deadline = min(times[0]+86400, expires)
    require(times[0] <= times[1] < deadline)
    return dict(format=FORMAT, phase="both-signed", protocol=record.protocol,
                sameNamespace=record.same_namespace, receiptSignatures=record.signatures,
                operatorSignatures=2, closures=2, checks=2, firstAt=times[0],
                replyAt=times[1], replyUntil=deadline, historical=True,
                independentOperatorConfirmed=False, humanReviewConfirmed=False,
                modelCalls=0, workAuthorized=False, publicationAuthorized=False)


def local(name, size):
    p = Path(name)
    s = p.lstat()
    require(stat.S_ISREG(s.st_mode) and 0 < s.st_size <= size and s.st_nlink == 1)
    with p.open("rb") as f:
        return f.read(size+1)


def main():
    if len(sys.argv) != 3:
        sys.exit("python -IB pilot/check/verify_review.py RECEIPT.json REVIEW-PAIR.json")
    try:
        if sys.stdin.isatty():
            code = getpass.getpass("Original comparison code (hidden) ")
        else:
            code = sys.stdin.buffer.read(68).decode("ascii").removesuffix("\n").removesuffix("\r")
        result = verify(local(sys.argv[1], 32768), local(sys.argv[2], 1024), code, int(time.time()))
        print(json.dumps(result, separators=(",", ":")))
    except (Rejected, ValueError, KeyError, TypeError, OSError, EOFError, RecursionError):
        sys.exit("Review not confirmed. Check the original code and both private files.")


if __name__ == "__main__":
    main()
