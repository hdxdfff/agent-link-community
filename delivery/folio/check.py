"""Verify a complete Link/Summit set offline with the installed Python SDK."""
from __future__ import annotations

import argparse
from pathlib import Path
import json
import stat
import sys

from agentlink_messenger import (
    verify_meeting, match_meetings, verify_handoff, verify_receipt, verify_revocation,
)
from agentlink_messenger._wire import PINS, address, digest, dumps, loads, require, sha, tag


def read(path):
    p = Path(path)
    info = p.lstat()
    require(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= 12_288)
    with p.open("rb") as stream:
        data = stream.read(12_289)
    require(len(data) == info.st_size)
    return data


def verify_complete(files, expected=None):
    """Check a consistent selection. Compare its digest independently if available."""
    require(8 <= len(files) <= 52)
    if expected is not None:
        require(digest(expected))
    people, contacts, cuts, outgoing, incoming, marks = {}, {}, {}, {}, {}, set()
    count = 0
    for data in files:
        require(isinstance(data, bytes) and 0 < len(data) <= 12_288)
        compact = data.removesuffix(b"\r\n") if data.endswith(b"\r\n") else data.removesuffix(b"\n")
        require(all(32 <= c <= 126 for c in compact))
        doc = loads(compact, 12_288, compact=True)
        p = doc["query"]["p"]
        marker = tag(doc["query"]) + "." + tag(doc["receipt"])
        kind = doc.get("format")
        if kind == "agentlink.meet.1":
            record = verify_meeting(data)
            body = loads(doc["receipt"]["p"]["body"])
            source, target = [body[k]["p"]["src"] for k in ("offer", "join")]
            mapping, key, entry = contacts, record.role, (data, record, body)
        else:
            source, target = p["src"], p["dst"]
            if kind == "agentlink.revoke.1":
                record = verify_revocation(data)
                mapping, key, entry = cuts, source, record
            elif p["kind"] == "status":
                record = verify_receipt(data)
                require(record.client_read and record.signatures == 4)
                mapping, key, entry = outgoing, record.id, (data, record, source, target)
            else:
                require(p["kind"] == "contact.readback")
                # Verify every file, including a potential duplicate, before discarding it.
                from agentlink_messenger import verify_acceptance
                record = verify_acceptance(data, expected_id=p["target"], expected_tag=p["tag"],
                                           expected_intent=p["intent"])
                mapping, key, entry = incoming, record.id, (data, p)
        for value in source, target:
            home = address(value)[0]
            require(people.setdefault(home, value) == value)
        require(source != target)
        if marker in marks:
            continue
        marks.add(marker)
        require(key not in mapping)
        mapping[key] = entry
        count += record.signatures
    require(set(people) == {"link", "summit"} and set(cuts) == set(people.values()))
    require(len({k for a in people.values() for k in a.split(":")[2:]} |
                {PINS[h][1] for h in people}) == 6)
    require(set(contacts) == {"host", "guest"} and set(outgoing) == set(incoming))
    a, b = contacts["host"], contacts["guest"]
    # These codes establish consistency only. They are derived from this set.
    match_meetings(a[0], b[0], host_code=a[1].code, guest_code=b[1].code)
    start = max(a[2][s]["p"]["at"] for s in ("host", "guest"))
    stop = min(c.observed_at for c in cuts.values())
    directions = set()
    for mid, (data, record, source, target) in outgoing.items():
        other, p = incoming[mid]
        handoff = verify_handoff(data, other, expected_code=record.code)
        require(handoff.signatures == 8 and start <= record.read_at <= stop)
        require(start <= handoff.recipient_checked_at <= cuts[target].observed_at)
        require(p["rev"] == cuts[target].revision)
        directions.add(source)
    require(directions == set(people.values()))
    fingerprints = [sha(people[name].encode("ascii")) for name in ("link", "summit")]
    code = sha(dumps(["AgentLink/Folio/1", *fingerprints, sorted(marks)]))
    require(expected is None or expected == code)
    return {"complete": True, "offline": True, "entries": len(marks),
            "duplicates": len(files) - len(marks), "signatures": count, "matched": len(outgoing),
            "digest": code, "expectedCompared": expected is not None,
            "executionConfirmed": False, "operatorsVerified": False, "liveGrantChecked": False}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--expect", help="Externally obtained set digest in lower-case hexadecimal")
    parser.add_argument("receipts", nargs="+")
    args = parser.parse_args()
    try:
        require(8 <= len(args.receipts) <= 52)
        print(json.dumps(verify_complete([read(p) for p in args.receipts], args.expect)))
    except Exception:
        print("No complete matching set. Check the files and the expected digest.", file=sys.stderr)
        sys.exit(1)
