"""Offline cross-check for an Agent Link synthetic handoff.

Requires Python 3.10+ and cryptography. No network, no secret material.
The original verifier supplies additional relay timing and grant checks.
"""
import base64
from hashlib import sha256
import json
from pathlib import Path
import re
import sys
from uuid import UUID

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

VERSION = "AgentLink/Handoff/1"
SERVICE = "https://accordtrace.notary-labs.workers.dev"
CLIENT = "agent-link-public-check"


def require(value):
    if not value:
        raise ValueError("unexpected receipt")


def strict(items):
    obj = dict(items)
    require(len(items) == len(obj))
    return obj


def decode(data):
    return json.loads(data, object_pairs_hook=strict)


def file(path, limit=32768):
    p = Path(path)
    require(p.is_file() and not p.is_symlink() and p.stat().st_size <= limit)
    return p.read_bytes()


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()


def hash256(data):
    return sha256(data).hexdigest()


def raw(text, size):
    require(isinstance(text, str) and re.fullmatch(r"[A-Za-z0-9_-]+", text))
    b = base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
    require(len(b) == size and base64.urlsafe_b64encode(b).decode().rstrip("=") == text)
    return b


def verify(key, sig, message):
    Ed25519PublicKey.from_public_bytes(raw(key, 32)).verify(raw(sig, 64), message)


def encoded(doc):
    p = doc["p"]
    require(all(type(v) in (str, int) for v in p.values()))
    return b"AgentLink/Mesh/3.8\n" + canonical(p)


def tag(doc):
    return hash256(encoded(doc))


def signed(doc, key, kind):
    p = doc["p"]
    require(set(doc) == {"p", "sig"} and p["key"] == key and p["kind"] == kind)
    verify(key, doc["sig"], encoded(doc))
    return p


def receipt(state, key, node, action):
    cmd = signed(state["q"], key, action)
    proof = signed(state["receipt"], node, "proof")
    require(proof["for"] == tag(state["q"]))
    body = decode(proof["body"])
    require(canonical(body) == canonical(state["data"]))
    return cmd, body


def verify_file(record, anchor, pins):
    require(hash256(record) == anchor["sha256"])
    r = decode(record)
    require(r["version"] == VERSION)
    offers, keys, addresses = [], [], []
    for i, name in enumerate(("link", "summit")):
        card = r["offers"][i]
        p = signed(card, card["p"]["key"], "handoff.offer")
        require(p["side"] == i and p["origin"] == SERVICE and p["relay"] == pins[name]["key"])
        prefix, home, key, box = p["agent"].split(":")
        require(prefix == "al38" and home == name)
        keys.extend([key, box, p["key"], p["relay"]])
        addresses.append(p["agent"])
        offers.append(p)
    require(len(set(keys)) == 8)
    handoff = offers[0]["handoff"]
    require(str(UUID(handoff)) == handoff and UUID(handoff).version == 4 and offers[1]["handoff"] == handoff)
    synthetic = canonical({"fixture": VERSION, "handoff_id": handoff})
    data = {"event": "agent.handoff", "handoff_id": handoff, "from": "agent-a", "to": "agent-b",
            "client": CLIENT, "artifact": {"name": "release-manifest.json", "sha256": "sha256:" + hash256(synthetic)}}
    digest = "sha256:" + hash256(canonical(data))
    code = hash256(canonical([VERSION, SERVICE, 900, 12, digest, *map(tag, r["offers"])]))
    require(code == anchor["code"])
    proof = dict(r["proof"])
    issuer = proof.pop("issuer")
    mode = proof.pop("integrity_mode")
    require(proof["version"] == "1" and mode == "issuer_signed_hash" and proof["hash"] == digest)
    require(proof["algorithm"] == "SHA-256" and proof["canonicalization"] == "accordtrace-json-v1")
    require(proof["metadata"] == {"workflow": "agent-handoff", "client": CLIENT, "synthetic": True})
    require(issuer["algorithm"] == "Ed25519")
    require(issuer["public_jwk"] == {"kty": "OKP", "crv": "Ed25519", "x": anchor["issuer"]})
    verify(anchor["issuer"], issuer["signature"], b"accordtrace.proof.v1\n" + canonical(proof))
    report = r["result"]
    require(report["valid"] is True and report["hashMatch"] is True and report["serviceSignatureValid"] is True)
    require(report["proofId"] == proof["proof_id"] and report["hash"] == digest and report["mode"] == mode)
    require(UUID(report["call"]).version == 4)
    msg_keys = [a.split(":")[2] for a in addresses]
    message_ids = []
    summary = [VERSION, proof["proof_id"], digest, proof["created_at"], mode]
    for i, phase in enumerate(("request", "result")):
        j = 1 - i
        me, other = addresses[i], addresses[j]
        relay = offers[i]["relay"]
        key = msg_keys[i]
        policy = signed(r["approvals"][i], offers[i]["key"], "handoff.approve")
        require(policy["code"] == code and policy["duration"] == 900 and policy["side"] == i)
        require(policy["action"] == ("rest.create.once", "a2a.verify.once")[i])
        expiry = policy["at"] + 900
        for name, op in (("grants", "allow"), ("cuts", "cut"), ("final", "grant")):
            cmd, output = receipt(r[name][i], key, relay, op)
            require(cmd["src"] == me and cmd["dst"] == other)
            if op == "allow":
                require(cmd["rev"] == 0 and cmd["mask"] == 12 and cmd["until"] == expiry)
                require(output == {"rev": 1, "mask": 12, "until": expiry})
            else:
                require(output == {"rev": 2, "mask": 0, "until": 0})
        wire = r["wires"][i]
        msg = signed(wire["packet"], key, "send")
        require(msg["src"] == me and msg["dst"] == other and msg["type"] == phase)
        require(msg["parent"] == (message_ids[0] if i else "") and msg["id"] not in message_ids)
        require(policy["at"] <= msg["at"] < expiry)
        message_ids.append(msg["id"])
        query, status = receipt(wire["status"], key, relay, "status")
        require(query["src"] == me and query["dst"] == other)
        require(status["state"] == "read" and query["target"] == status["id"] == msg["id"])
        notice = signed(status["notice"], offers[j]["relay"], "hop")
        require(notice["op"] == "ack" and notice["tag"] == status["tag"] == tag(wire["packet"]))
        ack = signed(decode(notice["claim"]), msg_keys[j], "read")
        require(ack["target"] == msg["id"] and ack["src"] == other and ack["dst"] == me)
        if i:
            summary.extend([report["call"], True, True, True])
        for role, signer in (("sent", key), ("read", msg_keys[j])):
            mark = signed(r["marks"][i][role], signer, "handoff.mark")
            require(mark["code"] == code and mark["id"] == msg["id"] and mark["role"] == role)
            require(mark["tag"] == status["tag"] and mark["summary"] == hash256(canonical(summary)))
    comparison = [VERSION, code, *[tag(w["packet"]) for w in r["wires"]],
                  *[tag(w["receipt"]) for w in r["final"]], hash256(canonical(summary))]
    return {"serviceSignatureVerified": True, "serviceHashMatches": True, "verifiedReads": 2, "closures": 2,
            "summary": hash256(canonical(comparison)), "independentOperatorConfirmed": False}


if __name__ == "__main__":
    try:
        require(len(sys.argv) == 3)
        fixed = Path(__file__).resolve().parent.parent / "messenger" / "pins.json"
        print(json.dumps(verify_file(file(sys.argv[1]), decode(file(sys.argv[2], 2048)), decode(file(fixed))), indent=2))
    except (ValueError, TypeError, KeyError, IndexError, AttributeError, InvalidSignature, OSError, RecursionError):
        sys.exit("Receipt or original comparison file did not verify.")
