"""Recheck a completed SDK trial offline. Historical signatures confer no grants."""
import argparse
import json
import sys
from cryptography.exceptions import InvalidSignature
from verify import require, verify_receipt, unique

LIMIT = 65536


def verify_trial(raw):
    require(type(raw) is bytes and len(raw) <= LIMIT)
    lines = raw.removesuffix(b"\n").split(b"\n")
    require(len(lines) == 3 and all(len(line) <= 24576 for line in lines))
    rows = [json.loads(line.decode("utf-8"), object_pairs_hook=unique) for line in lines]
    ids, digests, receipts = set(), set(), []
    for index, row in enumerate(rows[:2]):
        require(type(row) is dict and set(row) == {"stream", "marker", "inputId", "receipt", "result"})
        require(row["stream"] is (index == 1))
        text = json.dumps(row["receipt"], ensure_ascii=False, separators=(",", ":")).encode()
        result = verify_receipt(text, row["inputId"], row["marker"], archive=True)
        require(row["result"] == dict(result, mode="fresh"))
        require(type(row["result"]["verified"]) is bool and type(row["result"]["issuedAt"]) is int)
        ids.add(row["inputId"])
        digests.add(result["digest"])
        receipts.append(result)
    require(rows[2] == {"ListTasks": "empty", "pageSize": 3} and type(rows[2]["pageSize"]) is int)
    require(len(ids) == len(digests) == 2)
    return {"verified": True, "mode": "archived", "signatures": 2, "scope": "service-inputs",
            "transportAttested": False, "callerAuthenticated": False,
            "authorization": "none", "receipts": receipts}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", help="Original three UTF-8 JSON lines from either SDK")
    try:
        with open(parser.parse_args().file, "rb") as f:
            print(json.dumps(verify_trial(f.read(LIMIT + 1))))
    except (OSError, ValueError, RecursionError, InvalidSignature):
        sys.exit("Trial rejected. Check that both replies and the final page were saved exactly once.")
