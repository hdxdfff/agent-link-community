"""Offline Agent Link Beacon receipt verification. No network access or credentials."""
import argparse
import base64
import hashlib
import json
import re
import sys
import time

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

# A trust decision belongs to the verifier. This pin predates the receipt profile.
PIN = "-utx0ol3ApDmz1QCVzwvqcHar5pyFxpdjA0PHa1pB0c"
PREFIX = b"agent-link-connect/2.2\n"
LIMIT = 8192


def require(ok):
    if not ok:
        raise ValueError("Invalid Beacon receipt or mismatched request")


def decode(value, size):
    require(type(value) is str and re.fullmatch("[A-Za-z0-9_-]+", value))
    data = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
    require(len(data) == size and base64.urlsafe_b64encode(data).decode().rstrip("=") == value)
    return data


def unique(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs))
    return obj


def verify_receipt(raw, expected_id, marker, *, archive=False, window=None, detached=False):
    """Pass original UTF-8 receipt bytes and independently retained request values."""
    require(type(raw) is bytes and len(raw) <= LIMIT and type(archive) is bool)
    require(type(detached) is bool)
    if window is not None:
        require(not archive and isinstance(window, (list, tuple)) and len(window) == 2)
        require(all(type(t) is int for t in window) and 0 < window[0] < window[1] < 2**53)
    require(type(expected_id) is str and 0 < len(expected_id.encode("utf-16-le")) <= 256)
    require(type(marker) is str and 0 < len(marker.encode("utf-8")) <= 2048)
    proof = json.loads(raw.decode("utf-8"), object_pairs_hook=unique)
    if detached:
        require(type(proof) is dict and set(proof) == {"p", "signature"})
        proof["key"] = PIN
    require(type(proof) is dict and set(proof) == {"p", "key", "signature"})
    require(proof["key"] == PIN)
    p = proof["p"]
    require(type(p) is dict and set(p) == {"op", "id", "digest", "time"})
    require(p["op"] == "checksum" and p["id"] == expected_id)
    require(p["digest"] == hashlib.sha256(marker.encode("utf-8")).hexdigest())
    require(type(p["time"]) is int and 0 < p["time"] < 2**53)
    signed = PREFIX + json.dumps(p, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    key = Ed25519PublicKey.from_public_bytes(decode(PIN, 32))
    key.verify(decode(proof["signature"], 64), signed)
    if window is not None:
        require(window[0] <= p["time"] < window[1] and p["time"] <= int(time.time()) + 120)
    elif not archive:
        require(abs(int(time.time()) - p["time"]) <= 120)
    return {"verified": True, "mode": "window" if window is not None else ("archived" if archive else "fresh"),
            "issuedAt": p["time"], "digest": p["digest"]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--detached", action="store_true", help="Expect only p and signature, using the built-in pin")
    timing = parser.add_mutually_exclusive_group()
    timing.add_argument("--window", type=int, nargs=2, metavar=("START", "END"),
                        help="Require issue time in a pre-agreed interval of Unix seconds [START, END)")
    timing.add_argument("--archive", action="store_true", help="Skip only the 120-second freshness check")
    parser.add_argument("receipt", help="Local file containing the first text part's JSON")
    parser.add_argument("message_id")
    parser.add_argument("public_marker")
    args = parser.parse_args()
    try:
        with open(args.receipt, "rb") as fp:
            result = verify_receipt(fp.read(LIMIT + 1), args.message_id, args.public_marker, archive=args.archive,
                                    window=args.window, detached=args.detached)
    except (OSError, ValueError, RecursionError, InvalidSignature):
        sys.exit("Receipt rejected. Check the original input, signature, pin and selected time mode.")
    print(json.dumps(result))


if __name__ == "__main__":
    main()
