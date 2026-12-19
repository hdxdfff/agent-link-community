"""Four requests to our fixed receiver. Use only your copy of the public v1.0 fixture."""
import argparse
import base64
from hashlib import sha256
import json
from pathlib import Path
import secrets
import time
from urllib.request import HTTPRedirectHandler, Request, build_opener

URL = "https://agent-link-replay.agentlink-lab.workers.dev"
PIN = "rhqaLZB9TJYm_Mqa5hcbReWYZ8T-If2SbBmMzNjVFlY"
FIXTURE = "4688d241ee4bc1d2d7020a797afe408a9684c6e751f2c2da7912becfb8260127"


class Direct(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def require(ok):
    if not ok:
        raise ValueError("Fixture or receipt mismatch, stop here.")


def b64(data):
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def canonical(data):
    return json.dumps(data, sort_keys=True, separators=(",", ":")).encode()


def run(path, signed):
    raw = path.read_bytes()
    require(sha256(raw).hexdigest() == FIXTURE)
    objects = json.loads(raw)["objects"]
    sender = ""
    if signed:
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
        from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
        k = Ed25519PrivateKey.generate()
        sender = b64(k.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw))
        receiver = Ed25519PublicKey.from_public_bytes(base64.urlsafe_b64decode(PIN + "="))
    rid = secrets.token_hex(16)
    print("Public run", rid, "sender", sender or "unsigned", flush=True)
    http = build_opener(Direct())
    previous = []
    for i, obj in enumerate([*objects, objects[1]], 1):
        data = {"run": rid, "step": i, "object": obj}
        digest = sha256(canonical(obj)).hexdigest()
        if signed:
            sig = k.sign(f"AgentLink/MARC/v1\n{rid}\n{i}\n{digest}".encode())
            data.update(sender=sender, signature=b64(sig))
        req = Request(URL + "/v1/deliver", data=canonical(data),
                      headers={"Content-Type": "application/json", "User-Agent": "Agent-Link-Fixture/1.0"})
        with http.open(req, timeout=20) as r:
            receipt = json.loads(r.read(12000))
        p = receipt["p"]
        require(p["run"] == rid and p["sender"] == sender and p["step"] == i and
                p["key"] == PIN and p["fixture"] == FIXTURE and p["kind"] == "replay" and
                abs(p["at"] - time.time()) < 120 and p["test"] == "late-retrieval-replay")
        if signed:
            receiver.verify(base64.urlsafe_b64decode(receipt["sig"]+"=="),
                            b"AgentLink/Mesh/3.8\n"+canonical(p))
        rows = json.loads(p["records"])
        require(rows[:-1] == previous and rows[-1] == {
            "id": obj["id"], "step": i, "at": p["at"], "signature": data.get("signature", ""),
            "digest": digest, "result": "inserted" if i < 4 else "duplicate"})
        previous = rows
    require(json.loads(p["summary"]) == {
        "deliveries": 4, "logical": 3, "retrieve": 1, "answerUnchanged": True, "taskDisclosure": None})
    print(p["summary"], "signed check" if signed else "unsigned client, check server signature separately")
    print(URL + "/v1/proof/" + rid)
    return receipt


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fixture", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--signed", action="store_true", help="use an ephemeral Ed25519 key and check server signatures with cryptography")
    args = parser.parse_args()
    require(not args.output.exists())
    result = run(args.fixture, args.signed)
    with args.output.open("x") as f:
        json.dump(result, f, indent=2)
