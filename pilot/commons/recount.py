"""Recount a published Agent Link synthetic trace. No network or packages."""

import argparse
import hashlib
import json
import os
import re
import stat
import sys
from pathlib import Path

LIMIT = 4096
FIELDS = ("delivered", "duplicates", "read")


class Rejected(ValueError):
    """Only fixed reason codes may reach the console."""


def require(ok, reason):
    if not ok:
        raise Rejected(reason)


def regular(metadata):
    require(
        stat.S_ISREG(metadata.st_mode)
        and metadata.st_nlink == 1
        and not (getattr(metadata, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT),
        "regular_file_required",
    )
    require(0 < metadata.st_size <= LIMIT, "file_size")


def read_file(path):
    before = path.lstat()
    regular(before)
    flags = (
        os.O_RDONLY
        | getattr(os, "O_BINARY", 0)
        | getattr(os, "O_NOFOLLOW", 0)
        | getattr(os, "O_NONBLOCK", 0)
    )
    with os.fdopen(os.open(path, flags), "rb") as stream:
        current = os.fstat(stream.fileno())
        regular(current)
        require(os.path.samestat(before, current), "file_changed")
        data = stream.read(LIMIT + 1)
        after = os.fstat(stream.fileno())
        require(
            len(data) == before.st_size == after.st_size
            and before.st_mtime_ns == after.st_mtime_ns,
            "file_changed",
        )
    return data


def unique(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs), "repeated_key")
    return obj


def non_integer(_):
    raise Rejected("integer_required")


def record(raw, fields):
    require(0 < len(raw) <= LIMIT, "file_size")
    obj = json.loads(
        raw.decode("utf-8"),
        object_pairs_hook=unique,
        parse_float=non_integer,
        parse_constant=non_integer,
    )
    require(type(obj) is dict and set(obj) == set(fields), "unexpected_fields")
    return obj


def generated(round_id):
    """The public v1 rule binds the entire sequence, including repeated IDs."""
    seed = bytes.fromhex(round_id)
    ids = "ABCD"[: 2 + seed[0] % 3]
    repeats = "".join(ids[b % len(ids)] for b in seed[3 : 4 + seed[2] % 3])
    seen = ids[: 1 + seed[1] % len(ids)]
    return ["delivered " + i for i in ids + repeats] + ["read " + i for i in seen]


def recount(trace_bytes, reply_bytes, receipt_hash):
    require(
        type(receipt_hash) is str and re.fullmatch("[0-9a-f]{64}", receipt_hash),
        "receipt_result_sha256_required",
    )
    trace = record(trace_bytes, ("round", "events"))
    round_id, events = trace["round"], trace["events"]
    require(type(round_id) is str and re.fullmatch("[0-9a-f]{16}", round_id), "round")
    require(type(events) is list and 1 <= len(events) <= 11, "event_count")
    delivered, read = set(), set()
    duplicates = 0
    for event in events:
        require(type(event) is str and re.fullmatch("(delivered|read) [A-D]", event), "event")
        action, key = event.split(" ")
        if action == "delivered":
            if key in delivered:
                duplicates += 1
            delivered.add(key)
        else:
            read.add(key)
    counts = {"delivered": len(delivered), "duplicates": duplicates, "read": len(read)}

    # Decode the wrapper exactly once. Never trim, prettify or reserialize before hashing.
    text = record(reply_bytes, ("result_text",))["result_text"]
    require(type(text) is str and 0 < len(text.encode("utf-8")) <= 512, "result_text")
    original = text.encode("utf-8")
    digest = hashlib.sha256(original).hexdigest()
    result = record(original, (*FIELDS, "round"))
    require(all(type(result[f]) is int and 0 <= result[f] <= 11 for f in FIELDS), "counts")
    require(
        type(result["round"]) is str and re.fullmatch("[0-9a-f]{16}", result["round"]),
        "result_round",
    )
    ordered = {k: result[k] for k in ("round", "read", "duplicates", "delivered")}
    checks = {
        "eventsMatchRound": events == generated(round_id),
        "roundMatches": result["round"] == round_id,
        "countsMatch": all(result[k] == counts[k] for k in FIELDS),
        "workerFormatMatches": any(
            text == json.dumps(ordered, separators=(",", ":"), sort_keys=sort)
            for sort in (True, False)
        ),
        "resultDigestMatches": digest == receipt_hash,
    }
    return {
        "status": "matched" if all(checks.values()) else "mismatch",
        "counts": counts,
        "readsWithoutDelivery": len(read - delivered),
        "checks": checks,
        "receiptAuthenticated": False,
        "operatorIndependenceVerified": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("trace", type=Path, help="requester's public round and events")
    parser.add_argument("reply", type=Path, help="worker's public result_text wrapper")
    parser.add_argument(
        "--result-sha256", required=True, help="result_sha256 from the matching receipt"
    )
    args = parser.parse_args()
    try:
        report = recount(read_file(args.trace), read_file(args.reply), args.result_sha256)
    except Rejected as exc:
        report = {"status": "rejected", "reason": str(exc)}
    except (OSError, ValueError, OverflowError, RecursionError):
        report = {"status": "rejected", "reason": "unreadable_input"}
    print(json.dumps(report, sort_keys=True))
    return 0 if report["status"] == "matched" else 1


if __name__ == "__main__":
    sys.exit(main())
