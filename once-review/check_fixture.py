"""Check only the three fixed offline files alongside this module. No network."""
import base64
import hashlib
import json
import sys
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parent
ROLES = {"grant": ("peer", "authority"), "cert": ("authority", "relay"),
         "ask": ("relay", "peer"), "answer": ("peer", "relay"), "ack": ("relay", "peer")}


def require(value):
    if not value:
        raise ValueError("Fixture mismatch")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def load(name, expected):
    data = (ROOT / name).read_bytes()
    require(sha(data) == expected)
    return json.loads(data)


def decode(value):
    data = base64.urlsafe_b64decode(value + "==")
    require(base64.urlsafe_b64encode(data).decode("ascii").rstrip("=") == value)
    return data


def main():
    require(len(sys.argv) == 1)
    record = load("vector.json", "e39455b90c3dd452477ea43c2c76a519a28cda16ba41b25fcaeeb01874736bf2")
    expected = load("expected.json", "8e98b19aeeee82404652fa0c980d497ff5df2d79df438dad7e22395442bf451b")
    schema = load("record.schema.json", "e712725ebb4d39b55dd04f3f727b718f3804202c5c51d18424ce0fa057c98864")
    require(expected["fixtureOnly"] is True)
    Draft202012Validator.check_schema(schema)
    checker = Draft202012Validator(schema)
    checker.validate(record)
    for attr, data in [("grant", record["grant"]), ("answer", record["answer"]),
                       ("inviteResponse", {k: record[k] for k in ("cert", "ask")}),
                       ("answerResponse", {"ack": record["ack"]})]:
        checker.evolve(schema=schema["$defs"][attr]).validate(data)
    keys = expected["publicKeys"]
    require(len(set(keys.values())) == 3)
    start = record["grant"]["p"]
    expiry = start["time"] + 600
    last, prev = 0, None
    for step, (src, dst) in ROLES.items():
        m = record[step]
        p = m["p"]
        require(p["op"] == step and p["from"] == keys[src] and p["to"] == keys[dst])
        require(p["sid"] == start["sid"] and p.get("prev") == prev)
        require(type(p["time"]) is int and last <= p["time"] < expiry)
        require(p.get("until", expiry) == expiry)
        wire = b"AgentLink/one/1\n" + json.dumps(p, sort_keys=True, separators=(",", ":")).encode("ascii")
        Ed25519PublicKey.from_public_bytes(decode(keys[src])).verify(decode(m["sig"]), wire)
        last, prev = p["time"], sha(wire)
        require(expected["steps"][step] == {"signedBytesHex": wire.hex(),
                                           "payloadReference": prev, "bytes": len(wire)})
    text = record["ask"]["p"]["text"].encode("ascii")
    require(expected["answerInputHex"] == text.hex())
    require(sha(text) == record["answer"]["p"]["value"] == expected["answerValue"])
    print("offline fixture only | 5 signatures | 1 checksum | 0 network calls")


if __name__ == "__main__":
    main()
