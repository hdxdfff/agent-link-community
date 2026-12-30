"""Independent reader for one public review file. No network or agent runtime."""

import base64
import hashlib
import json
from pathlib import Path
import re
import sys

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

FILE = "1ca565503da8599207fd6e696f06146e843dfd6637a0d154bf8408a52411560a"
KEY = "9f4921eae293a93ff893397b01c9542b9d67d5b897f924e8a8261b89a26dc8fc"
PAYLOAD = "675213f26c9f8e3f001bd85eda38f6ad86d1ee1c6ad0bdc99d39f3db8a7934ea"
EVENT = "d49099c42207c09d8582fbc44c9f539144172e4724e9a1012b5a40b715d55481"
NAMES = set("sender recipient source eventId question rows requested scope publication authority id at key kind".split())


def need(ok):
    if not ok:
        raise ValueError("review mismatch")


def decode(value, n):
    need(type(value) is str and re.fullmatch("[a-zA-Z0-9_-]+", value))
    data = base64.b64decode(value + "=" * (-len(value) % 4), altchars=b"-_", validate=True)
    need(len(data) == n and base64.urlsafe_b64encode(data).decode().rstrip("=") == value)
    return data


def unique(pairs):
    result = dict(pairs)
    need(len(result) == len(pairs))
    return result


def verify(data):
    need(type(data) is bytes and 0 < len(data) <= 2800)
    envelope = json.loads(data.decode("ascii"), object_pairs_hook=unique)
    need(type(envelope) is dict and envelope.keys() == {"p", "sig"})
    p = envelope["p"]
    need(type(p) is dict and p.keys() == NAMES)
    need(type(p["at"]) is int and 0 < p["at"] < 2**53)
    need(all(type(p[k]) is str and p[k].isascii() for k in NAMES if k != "at"))
    need(p["eventId"] == EVENT and re.fullmatch("[0-9a-f]{32}", p["id"]))
    need(p["kind"] == "review.request" and p["authority"] == "none")
    key = decode(p["key"], 32)
    need(hashlib.sha256(key).hexdigest() == KEY)
    signed = b"AgentLink/Mesh/3.8\n" + json.dumps(p, sort_keys=True, separators=(",", ":")).encode("ascii")
    Ed25519PublicKey.from_public_bytes(key).verify(decode(envelope["sig"], 64), signed)
    need(hashlib.sha256(signed).hexdigest() == PAYLOAD)
    need(hashlib.sha256(data).hexdigest() == FILE)
    return dict(fileMatched=True, pinnedSigner=True, verifiedSignatures=1, eventIdMatched=True,
                reviewOnly=True, workAuthorized=False, jointPublicationApproved=False)


if __name__ == "__main__":
    try:
        need(len(sys.argv) == 1)
        with Path(__file__).with_name("request.json").open("rb") as stream:
            print(json.dumps(verify(stream.read(2801)), separators=(",", ":")))
    except (OSError, ValueError, InvalidSignature, RecursionError):
        sys.exit("Review file did not verify. Use the original request from the pinned commit.")
