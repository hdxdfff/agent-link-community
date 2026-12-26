"""Offline check of the completed Agent Link / IPvX receipt exchange.

Python 3.10+, cryptography 41+. No network, private keys or bridge runtime.
The expected identifiers are from the published result, not the input file.
"""
import base64
import hashlib
import json
import re
import sys
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

RUN = "al-ipvx-20261226-01"
LOCAL = "rua4nGvobH7da6ggyBRnkAF26mTlAT7G5Q35HqmCfwg"
REMOTE = "DYK9Rxxi2ZXMGWcksXO62vhjBfej26Qs907kJW1JHx8"
CONTROL = "MnyI4lwjtNbmci4TNz_34uJx4HEEvSmlTm3pBUaGlV8"
ORIGIN = "https://ipvx-receipt-probe-2406.vercel.app"
RULE = "https://github.com/a2aproject/A2A/discussions/2406#discussioncomment-20771241"
FIRST = "79507b17-5766-40db-8382-a69bf8b1c35b"
RETURN = "6911acbd-b085-483e-b488-4a414cac134e"
START, END = 1798308000, 1798309800


def require(condition):
    if not condition:
        raise ValueError("unexpected record")


def unique(items):
    result = {}
    for key, value in items:
        require(key not in result)
        result[key] = value
    return result


def fields(value, expected):
    require(type(value) is dict and set(value) == set(expected.split()))


def wire(data):
    return json.dumps(data, allow_nan=False, separators=(",", ":")).encode("ascii")


def decode(value, size):
    require(isinstance(value, str) and re.fullmatch("[A-Za-z0-9_-]+", value))
    data = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
    require(len(data) == size and base64.urlsafe_b64encode(data).rstrip(b"=").decode() == value)
    return data


def verify(key, signed, signature):
    Ed25519PublicKey.from_public_bytes(decode(key, 32)).verify(decode(signature, 64), wire(signed))


def instant(value):
    require(type(value) is int and START <= value < END)
    return value


def direction(row, request_id, sender, recipient, requester_key, responder_key):
    fields(row, "request response at")
    at = instant(row["at"])
    request = ["receipt_probe", RUN, request_id, sender, recipient]
    digest = hashlib.sha256(wire(request)).hexdigest()
    for reply in (False, True):
        envelope = row["response" if reply else "request"]
        kind = "result" if reply else "params"
        fields(envelope, "jsonrpc id result" if reply else "jsonrpc id method params")
        require(envelope["id"] == request_id and envelope["jsonrpc"] == "2.0")
        if not reply:
            require(envelope["method"] == "SendMessage")
        fields(envelope[kind], "message")
        message = envelope[kind]["message"]
        fields(message, "role messageId parts")
        require(message["role"] == ("ROLE_AGENT" if reply else "ROLE_USER"))
        require(message["messageId"] == (("receipt-" if reply else "") + request_id))
        require(type(message["parts"]) is list and len(message["parts"]) == 1)
        part = message["parts"][0]
        fields(part, "data")
        data = part["data"]
        fields(data, "action runId requestId sender recipient signature" + (" digest" if reply else ""))
        signed = [data[k] for k in ("action", "runId", "requestId", "sender", "recipient")]
        if reply:
            signed.append(data["digest"])
            require(signed == ["receipt", *request[1:], digest])
        else:
            require(signed == request)
        verify(responder_key if reply else requester_key, signed, data["signature"])
    return {"direction": f"{sender}-to-{recipient}", "id": request_id, "at": at, "digest": digest}


def audit(source):
    require(isinstance(source, bytes) and 0 < len(source) <= 16384)
    doc = json.loads(source.decode("utf-8"), object_pairs_hook=unique)
    fields(doc, "incoming approval outgoing")
    a = direction(doc["incoming"], FIRST, "ipvx", "agent-link", REMOTE, LOCAL)
    b = direction(doc["outgoing"], RETURN, "agent-link", "ipvx", LOCAL, REMOTE)
    approval = doc["approval"]
    fields(approval, "at reference signature signal")
    stamp = instant(approval["at"])
    require(a["at"] <= stamp <= b["at"] and stamp + 16 < END)
    require(approval["reference"] == RULE)
    signal = approval["signal"]
    fields(signal, "operator run pub action firstRequestId observedAt active firstVerified returnReady")
    require(signal["operator"] == "ipvx" and signal["run"] == RUN and signal["pub"] == REMOTE)
    require(signal["action"] == "receipt_probe" and signal["firstRequestId"] == FIRST)
    require(all(signal[k] is True for k in ("active", "firstVerified", "returnReady")))
    observed = instant(signal["observedAt"])
    require(a["at"] <= observed + 5 and -5 <= stamp - observed <= 30)
    verify(CONTROL, [RUN, "/send", LOCAL, REMOTE, ORIGIN + "/a2a", str(START), str(END),
                     FIRST, a["digest"], RULE, ORIGIN + "/status", observed, True, True, True],
           approval["signature"])
    return {"run": RUN, "directions": 2, "wireSignatures": 4, "localReturnApproval": True,
            "reference": RULE, "rows": [a, b]}


if __name__ == "__main__":
    try:
        require(len(sys.argv) == 2)
        with Path(sys.argv[1]).open("rb") as file:
            print(json.dumps(audit(file.read(16385)), indent=2))
    except (ValueError, InvalidSignature, OSError, RecursionError, TypeError):
        sys.exit("The file does not verify against the published two-direction result.")
