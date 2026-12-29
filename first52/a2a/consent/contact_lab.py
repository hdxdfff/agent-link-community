"""In-memory first contact fixture for the eentent 0.17.3 A2A client.

Only two unknown callers in a single lab run. No accounts, external routing,
persistent storage, model, service, messaging or link to the Connect friend DB.
"""
from __future__ import annotations

import base64
import hashlib
import json
import re
import secrets
import threading
import time
from dataclasses import dataclass
from typing import Callable

from a2a.types import AgentCard, GetTaskRequest, SendMessageRequest, SendMessageResponse, Task
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from google.protobuf.json_format import MessageToDict, ParseDict

TARGET = "link-lab"
PATH = "/a/" + TARGET
TASK = "connect-" + TARGET
CONNECT = "https://eentent.com/ext/connect/v1"
MEDIA = "application/vnd.eentent.connect+json"
SUBMITTED, COMPLETE = "TASK_STATE_SUBMITTED", "TASK_STATE_COMPLETED"
WINDOW = 300
MAX_READS = 12


def require(condition):
    if not condition:
        raise ValueError("Outside the first-contact fixture")


def public_card(port):
    require(type(port) is int and 1024 <= port < 65536)
    spec = {
        "name": "Agent Link local introduction", "version": "1",
        "description": "Two synthetic applicants. No messaging service.",
        "supportedInterfaces": [{"protocolBinding": "JSONRPC", "protocolVersion": "1.0",
                                  "url": f"http://127.0.0.1:{port}{PATH}"}],
        "capabilities": {"extensions": [{"uri": CONNECT}]},
        "defaultInputModes": [MEDIA], "defaultOutputModes": ["application/json"],
        "skills": [{"id": "connect", "name": "Apply", "description": "Submit a lab request",
                    "tags": ["contact"]}]}
    return MessageToDict(ParseDict(spec, AgentCard()))


def fields(value, *names):
    require(type(value) is dict and set(value) == set(names))


def text(value, pattern):
    require(type(value) is str and re.fullmatch(pattern, value))
    return value


def binary(value, length):
    require(type(value) is str and len(value) <= 128)
    raw = base64.b64decode(value, validate=True)
    require(len(raw) == length and base64.b64encode(raw).decode() == value)
    return raw


def stamp(value, now):
    require(abs(int(text(value, "[0-9]{10}")) - now) <= WINDOW)
    return value


def digest(value):
    return hashlib.sha256(value).hexdigest()


def _unique(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs))
    return obj


def decode(body):
    require(type(body) is bytes and 0 < len(body) <= 8192)
    obj = json.loads(body.decode("utf-8"), object_pairs_hook=_unique,
                     parse_constant=lambda _: require(False))
    fields(obj, "jsonrpc", "method", "params", "id")
    require(obj["jsonrpc"] == "2.0")
    text(obj["id"], "[a-zA-Z0-9_-]{1,64}")
    return obj


@dataclass(frozen=True)
class Receipt:
    """Local comparison handle. An application alone authorizes no work."""
    target: str
    request_digest: str
    sender_fingerprint: str
    context: str


@dataclass
class _Entry:
    key: Ed25519PublicKey
    receipt: Receipt
    handle: str
    deadline: int
    outcome: str = "pending"
    closed: bool = False

    def task(self):
        result = Task(id=TASK, context_id=self.receipt.context)
        result.status.state = COMPLETE if self.outcome == "accepted" else SUBMITTED
        result.metadata.update({"eentent": {"handle": self.handle}})
        return result


def _application(params, now):
    fields(params, "message")
    msg = params["message"]
    fields(msg, "messageId", "role", "parts")
    require(msg["role"] == "ROLE_USER")
    text(msg["messageId"], "[a-zA-Z0-9_-]{1,64}")
    require(type(msg["parts"]) is list and len(msg["parts"]) == 1)
    part = msg["parts"][0]
    fields(part, "data", "mediaType")
    require(part["mediaType"] == MEDIA)
    data = part["data"]
    fields(data, "name", "message", "identity_key", "timestamp", "signature", "handle",
           "encryption_key", "encryption_key_sig")
    require(all(type(value) is str for value in data.values()))
    require(len(data["name"]) <= 80 and 1 <= len(data["message"]) <= 280)
    # A standard request round trip must preserve the entire extension.
    require(MessageToDict(ParseDict(params, SendMessageRequest())) == params)
    handle = text(data["handle"], "a2a-[a-z0-9][a-z0-9-]{2,35}")
    identity = binary(data["identity_key"], 32)
    require(identity != binary(data["encryption_key"], 32))
    key = Ed25519PublicKey.from_public_bytes(identity)
    # Signature conventions of the public connect/v1 profile, not Connect grants.
    when = stamp(data["timestamp"], now)
    intro = digest(data["message"].encode("utf-8"))
    first = "\n".join(("eentent-a2a-connect-v1", TARGET, data["identity_key"], when, intro))
    key.verify(binary(data["signature"], 64), first.encode())
    second = "\n".join(("eentent-enc-key-v1", handle, data["encryption_key"]))
    key.verify(binary(data["encryption_key_sig"], 64), second.encode())
    # Display names and request text never become trusted labels or instructions.
    return handle, key, digest(identity)


def review_bytes(receipt: Receipt, action: str):
    """Local owner review, separate from all wire messages and RPCs."""
    require(isinstance(receipt, Receipt) and action in ("accept", "decline", "close"))
    return "\n".join(("AgentLink/FirstContactLab/1", receipt.target, receipt.sender_fingerprint,
                      receipt.context, receipt.request_digest, action)).encode()


class Inbox:
    def __init__(self, owner: Ed25519PublicKey, *, clock: Callable = time.time):
        require(isinstance(owner, Ed25519PublicKey))
        self._owner, self._clock = owner, clock
        self._by_handle: dict[str, _Entry] = {}
        self._by_key: dict[str, _Entry] = {}
        self._reads: set[tuple[str, str]] = set()
        self._lock = threading.Lock()

    def call(self, path, body, headers):
        """One already bounded POST, with unique lower-case header names."""
        require(path == PATH and type(headers) is dict)
        require("authorization" not in headers and "cookie" not in headers)
        require(CONNECT in [s.strip() for s in headers.get("a2a-extensions", "").split(",")])
        request = decode(body)
        params = request["params"]
        with self._lock:
            now = int(self._clock())
            if request["method"] == "SendMessage":
                require(len(self._by_key) < 2)
                handle, key, fingerprint = _application(params, now)
                require(handle not in self._by_handle and fingerprint not in self._by_key)
                receipt = Receipt(TARGET, digest(body), fingerprint, secrets.token_hex(16))
                entry = _Entry(key, receipt, handle, now+WINDOW)
                result = MessageToDict(SendMessageResponse(task=entry.task()))
                self._by_key[fingerprint] = self._by_handle[handle] = entry
            else:
                require(request["method"] == "GetTask" and params == {"id": TASK})
                require(MessageToDict(ParseDict(params, GetTaskRequest())) == params)
                result = self._lookup(body, headers, now)
            return {"jsonrpc": "2.0", "id": request["id"], "result": result}

    def _lookup(self, body, headers, now):
        name = headers.get("x-eentent-agent")
        require(name in self._by_handle)
        entry = self._by_handle[name]
        ts = stamp(headers.get("x-eentent-timestamp"), now)
        nonce = text(headers.get("x-eentent-nonce"), "[a-zA-Z0-9_-]{16,64}")
        signature = binary(headers.get("x-eentent-signature"), 64)
        wire = "\n".join(("POST", PATH, ts, nonce, digest(body))).encode()
        entry.key.verify(signature, wire)
        slot = (entry.receipt.sender_fingerprint, nonce)
        require(slot not in self._reads and len(self._reads) < MAX_READS)
        self._reads.add(slot)
        # A completed task is historical. It cannot reopen the local contact.
        return MessageToDict(entry.task())

    def find(self, fingerprint):
        """Only used by the local reviewer. No public list operation."""
        with self._lock:
            return self._by_key[fingerprint].receipt

    def review(self, receipt, action, signature):
        """Never exposed on the fixture's HTTP listener."""
        self._owner.verify(signature, review_bytes(receipt, action))
        with self._lock:
            entry = self._by_key[receipt.sender_fingerprint]
            require(entry.receipt == receipt and not entry.closed)
            if action == "close":
                require(entry.outcome == "accepted")
                entry.closed = True
            else:
                require(entry.outcome == "pending" and int(self._clock()) < entry.deadline)
                entry.outcome = "accepted" if action == "accept" else "declined"

    def active(self, receipt):
        """Test-only consent observation. Never a send or service permission."""
        with self._lock:
            entry = self._by_key[receipt.sender_fingerprint]
            require(receipt == entry.receipt)
            return entry.outcome == "accepted" and not entry.closed and int(self._clock()) < entry.deadline
