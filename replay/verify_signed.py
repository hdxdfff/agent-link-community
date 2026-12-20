"""Offline verification of a signed MARC lifecycle receipt, using a separate sender pin."""
import argparse
import base64
import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

RECEIVER = "rhqaLZB9TJYm_Mqa5hcbReWYZ8T-If2SbBmMzNjVFlY"
FIXTURE = "4688d241ee4bc1d2d7020a797afe408a9684c6e751f2c2da7912becfb8260127"
ORDER = (0, 1, 2, 1)


def require(value):
    if not value:
        raise ValueError("Unexpected evidence")


def distinct(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs))
    return obj


def parse(text):
    require(type(text) is str and len(text) < 12000)
    return json.loads(text, object_pairs_hook=distinct)


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def raw(value, size=32):
    require(type(value) is str and re.fullmatch(r"[A-Za-z0-9_-]{1,86}", value))
    buf = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
    require(len(buf) == size and base64.urlsafe_b64encode(buf).rstrip(b"=").decode() == value)
    return buf


def check_envelope(document, fixture, run, sender, *, receiver):
    """Validate the final four-step receipt. A partial run never passes this check."""
    return check_prefix(document, fixture, run, sender, receiver=receiver, step=4)


def check_prefix(document, fixture, run, sender, *, receiver, step):
    """Validate exactly the requested prefix for a sender waiting on each reply."""
    require(type(step) is int and 1 <= step <= len(ORDER))
    require(len(document) < 12000 and hashlib.sha256(fixture).hexdigest() == FIXTURE)
    require(re.fullmatch("[0-9a-f]{32}", run) and sender != receiver)
    witness = Ed25519PublicKey.from_public_bytes(raw(sender))
    server = Ed25519PublicKey.from_public_bytes(raw(receiver))
    receipt = parse(document.decode("utf-8"))
    require(type(receipt) is dict and set(receipt) == {"p", "sig"})
    p = receipt["p"]
    require(type(p) is dict and set(p) == set("run step sender kind key at fixture test records summary".split()))
    server.verify(raw(receipt["sig"], 64), b"AgentLink/Mesh/3.8\n" + canonical(p))
    require(p["key"] == receiver and p["kind"] == "replay" and p["sender"] == sender)
    require(p["fixture"] == FIXTURE and p["test"] == "late-retrieval-replay" and p["run"] == run)
    require(type(p["step"]) is int and p["step"] == step and type(p["at"]) is int)
    records = parse(p["records"])
    require(type(records) is list and len(records) == step)
    source = parse(fixture.decode("utf-8"))
    objects = source["objects"]
    require(source["task"]["marc_disclosure"] is None)
    state, clock = {}, []
    for i, (row, index) in enumerate(zip(records, ORDER), 1):
        require(type(row) is dict and set(row) == set("id step digest result at signature".split()))
        require(type(row["step"]) is int and row["step"] == i)
        require(type(row["at"]) is int and 0 < row["at"] < 2**53)
        clock.append(row["at"])
        obj = objects[index]
        digest = hashlib.sha256(canonical(obj)).hexdigest()
        require(row["id"] == obj["id"] and row["digest"] == digest)
        witness.verify(raw(row["signature"], 64), f"AgentLink/MARC/v1\n{run}\n{i}\n{digest}".encode())
        prior = state.get(row["id"])
        require(row["result"] == ("inserted" if prior is None else "duplicate"))
        require(prior is None or prior == digest)
        state[row["id"]] = digest
    require(clock == sorted(clock) and clock[-1] == p["at"] and clock[-1] - clock[0] <= 3600)
    require([x["marc_disclosure"]["selected_action"] for x in objects] == ["CLARIFY", "RETRIEVE", "ANSWER"])
    require(len(state) == min(step, 3))
    summary = {
        "deliveries": len(records), "logical": len(state),
        "retrieve": int(objects[1]["id"] in state),
        "answerUnchanged": step >= 3 and state[objects[2]["id"]] == records[2]["digest"],
        "taskDisclosure": source["task"]["marc_disclosure"],
    }
    require(canonical(parse(p["summary"])) == canonical(summary))
    return {
        "test": p["test"], "run": run, "at": datetime.fromtimestamp(p["at"], timezone.utc).isoformat(),
        "sequence": list(ORDER[:step]), "fixtureSHA256": FIXTURE, "steps": [r["result"] for r in records],
        "senderPublicKeySHA256": hashlib.sha256(raw(sender)).hexdigest(),
        "receiverPublicKeySHA256": hashlib.sha256(raw(receiver)).hexdigest(),
        "senderSignatures": len(records), **({"finalReceiverSignatures": 1} if step == 4 else {"partialReceiverSignatures": 1}), **summary,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fixture", type=Path)
    parser.add_argument("receipt", type=Path)
    parser.add_argument("run", help="public run ID in the sender's statement")
    parser.add_argument("sender", help="ephemeral public key in that statement")
    args = parser.parse_args()
    try:
        with args.fixture.open("rb") as f, args.receipt.open("rb") as r:
            result = check_envelope(r.read(12000), f.read(12000), args.run, args.sender, receiver=RECEIVER)
    except (OSError, ValueError, TypeError, KeyError, OverflowError, InvalidSignature, RecursionError):
        parser.exit(1, "Evidence rejected. Check the original fixture, receipt, run and public key.\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
