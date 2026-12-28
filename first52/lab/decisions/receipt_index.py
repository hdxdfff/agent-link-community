"""Offline comparison of one request. The optional reference digest stays out of MCP."""
from hashlib import sha256
import json
from pathlib import Path
import re
import sys
import time

HERE = Path(__file__).resolve().parent
# Source checkout or the official unpacked release, never the invoking directory.
sys.path.insert(0, str(HERE if (HERE / "request_check.py").is_file() else HERE.parents[1]))
from request_check import checked_request, read_file, require


def compare(anchor, *exports):
    require(1 <= len(exports) <= 2)
    raw = read_file(anchor, 69).decode("utf-8-sig")
    code = re.sub(r"\r?\n\Z", "", raw)
    require(re.fullmatch("[a-f0-9]{64}", code))
    clock = int(time.time())
    rows = [checked_request(p, clock) for p in exports]
    first = rows[0]
    for item in rows:
        require(item["code"] == code and all(item[k] == first[k] for k in
                                           ("caller", "provider", "service", "job")))
    observations = sorted({item["outcome"] for item in rows})
    records = {tuple(item["ids"]) for item in rows}
    ids = sorted({r for group in records for r in group})
    # Job references in a stop acknowledgement cannot stand in for the signed call.
    calls = [item["ids"][1] for item in rows if item["outcome"] != "provider_saw_stop"]
    require(all(call == first["job"] for call in calls))
    view = {"profile": "agent-link.references.v1", "signed_call_ref": calls[0] if calls else None,
            "signed_payload_refs": ids}
    enc = json.dumps(view, sort_keys=True, ensure_ascii=True, separators=(",", ":")).encode("ascii")
    digest = sha256(enc).hexdigest()
    multiple = len(records) > 1
    outcome = "conflict" if len(observations) > 1 else "different_records"
    return dict(profile=view["profile"], referenceViewSha256=digest, signedCallIncluded=bool(calls),
                observations=observations, signaturesVerified=True, signatures=len(ids),
                distinctRecords=len(records), codeMatched=True, historyOnly=True, verified=not multiple,
                state="review_required" if multiple else "verified",
                outcome=outcome if multiple else first["outcome"], terminalOrder=None,
                executionStopped=None, costStopped=None, inferenceChecked=False,
                independentOperators=None, authorization="none")


if __name__ == "__main__":
    try:
        print(json.dumps(compare(*sys.argv[1:]), ensure_ascii=True, separators=(",", ":")))
    except Exception:
        sys.exit("No index. Provide the saved code file and one or two matching original exports.")
