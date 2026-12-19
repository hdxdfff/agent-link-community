"""Independent offline reader. Python 3 + cryptography. Pass file and expected responder public key."""
import base64
import hashlib
import json
import sys
import time
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

ROOT = "4SM0g36J447gNC4iHPi1voKS7F5NHmMbFdBnxOiNxmM"


def require(condition):
    if not condition:
        raise ValueError("Rejected")


def decode(value, size):
    raw = base64.urlsafe_b64decode(value + "==")
    require(len(raw) == size and base64.urlsafe_b64encode(raw).decode().strip("=") == value)
    return raw


def verify(record, peer):
    relay = record["cert"]["p"]["to"]
    require(len({peer, ROOT, relay}) == 3)
    sid = record["grant"]["p"]["sid"]
    require(len(sid) == 32 and bytes.fromhex(sid).hex() == sid)
    steps = [("grant", peer, ROOT, "until"), ("cert", ROOT, relay, "prev until"),
             ("ask", relay, peer, "prev text"), ("answer", peer, relay, "prev value"),
             ("ack", relay, peer, "prev")]
    require(set(record) == {x[0] for x in steps})
    last_time = 0
    prev = None
    for name, sender, target, fields in steps:
        m = record[name]
        p = m["p"]
        require(set(m) == {"p", "sig"} and set(p) == set(("op from to sid time " + fields).split()))
        require(p["op"] == name and p["sid"] == sid and p["from"] == sender and p["to"] == target)
        require(type(p["time"]) is int and last_time <= p["time"] <= time.time() + 15)
        if name == "grant":
            expiry = p["time"] + 600
        require(p.get("until", expiry) == expiry and p["time"] < expiry and p.get("prev") == prev)
        if name == "ask":
            text = p["text"]
            require(len(text) == 32 and bytes.fromhex(text).hex() == text)
        if name == "answer":
            require(p["value"] == hashlib.sha256(text.encode("ascii")).hexdigest())
        wire = b"AgentLink/one/1\n" + json.dumps(p, separators=(",", ":"), sort_keys=True).encode()
        Ed25519PublicKey.from_public_bytes(decode(sender, 32)).verify(decode(m["sig"], 64), wire)
        prev = hashlib.sha256(wire).hexdigest()
        last_time = p["time"]
    return dict(sid=sid, peer=peer, relay=relay, signatures=5, checksums=1)


if __name__ == "__main__":
    print(json.dumps(verify(json.loads(Path(sys.argv[1]).read_bytes()), sys.argv[2])))
