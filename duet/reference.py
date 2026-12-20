"""Independent, offline AL-AFBP-1 byte-level reference. Requires cryptography."""
import hashlib
import re
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat


def pin(private_key):
    return private_key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw).hex()


def frame(sender, tag, *, result=False):
    if sender not in ("AL", "AF") or re.fullmatch("[a-f0-9]{32}", tag) is None:
        raise ValueError("Invalid direction or ID")
    dest, value = ("AF", b"al-to-af-01") if sender == "AL" else ("AL", b"af-to-al-01")
    kind = "result" if result else "request"
    if result:
        sender, dest = dest, sender
        value = hashlib.sha256(value).hexdigest().encode("ascii")
    header = f"AL-AFBP-1\n{kind}\n{tag}\n{sender}\n{dest}\n".encode("ascii")
    return header + value + b"\n"


def sign(key, sender, tag, *, result=False):
    data = frame(sender, tag, result=result)
    return data + key.sign(data).hex().encode("ascii") + b"\n"


def check(raw, expected_key, sender, tag, *, result=False):
    data = frame(sender, tag, result=result)
    if (not isinstance(raw, bytes) or not raw.startswith(data)
            or re.fullmatch(rb"[0-9a-f]{128}\n", raw[len(data):]) is None
            or re.fullmatch("[a-f0-9]{64}", expected_key) is None):
        raise ValueError("Unexpected trial bytes")
    public_key = Ed25519PublicKey.from_public_bytes(bytes.fromhex(expected_key))
    public_key.verify(bytes.fromhex(raw[len(data):-1].decode("ascii")), data)
    return hashlib.sha256(raw).hexdigest()
