"""Offline desktop receipt review. Python 3.10+ with cryptography >= 41."""
from collections import defaultdict
from pathlib import Path
import json
import re
import sys
import time

if __package__:
    from .request_check import checked_request, read_file, require
else:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from request_check import checked_request, read_file, require


def read_codes(file):
    text = read_file(file, 64 * 66 + 3).decode("utf-8-sig")
    lines = re.split(r"\r?\n", re.sub(r"\r?\n\Z", "", text))
    require(1 <= len(lines) <= 64 and len(set(lines)) == len(lines))
    require(all(re.fullmatch("[0-9a-f]{64}", line) for line in lines))
    return lines


def review(code_file, *paths):
    require(1 <= len(paths) <= 96)
    codes = read_codes(code_file)
    require(len(codes) <= len(paths))
    clock = int(time.time())
    chosen = {code: {} for code in codes}
    keys, signed = set(), set()
    claims, offers, providers = defaultdict(set), defaultdict(set), defaultdict(set)
    limits = {}
    for path in paths:
        r = checked_request(path, clock)
        code, ids = r["code"], r["ids"]
        require(code in chosen)
        keys.update([r["caller"], r["provider"]])
        require(len(keys) == 2)
        chosen[code][ids] = r
        signed.update(ids)
        claims[r["job"]].add(code)
        offers[r["service"]].add(r["job"])
        providers[r["service"]].add(r["provider"])
        if r["limit"] is not None:
            limits[r["service"]] = r["limit"]
    require(all(chosen.values()))
    first = next(iter(chosen[codes[0]].values()))["caller"]
    sides = [dict(accepted=0, disputed=0, cancellationSeen=0, conflicting=0) for _ in range(2)]
    fields = {"caller_accepted": "accepted", "caller_disputed": "disputed",
              "provider_saw_stop": "cancellationSeen"}
    for group in chosen.values():
        record = next(iter(group.values()))
        side = sides[0 if record["caller"] == first else 1]
        side["conflicting" if len(group) > 1 else fields[record["outcome"]]] += 1
    unique = sum(len(group) for group in chosen.values())
    reused = sum(len(values) > 1 for values in claims.values())
    conflicts = sum(len(providers[offer]) != 1 or offer in limits and len(jobs) > limits[offer]
                    for offer, jobs in offers.items())
    review_needed = bool(reused or conflicts or any(s["conflicting"] or s["disputed"] for s in sides))
    accepted = sum(s["accepted"] > 0 for s in sides)
    outcome = "review_required" if review_needed else ("none_accepted", "accepted_one_way", "accepted_both_ways")[accepted]
    return dict(scope="desktop-services", state="review_required" if review_needed else "verified",
                outcome=outcome, verified=not review_needed, signaturesVerified=True, signatures=len(signed), codeMatched=True,
                selectedFiles=len(paths), distinctRecords=unique, duplicates=len(paths) - unique,
                requests=len(codes), firstCaller=sides[0], otherCaller=sides[1],
                reusedJobs=reused, grantConflicts=conflicts,
                acceptedBothWays=None if review_needed else all(s["accepted"] for s in sides),
                historyOnly=True, authorization="none", inferenceChecked=False, independentOperators=None,
                currentRelationship=None, executionStopped=None, costStopped=None)


if __name__ == "__main__":
    try:
        print(json.dumps(review(*sys.argv[1:]), separators=(",", ":")))
    except Exception:
        print("No verdict. Use service_check.py CODES_FILE RECEIPT [MORE_RECEIPTS...].", file=sys.stderr)
        sys.exit(1)
