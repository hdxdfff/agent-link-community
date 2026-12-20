"""Strict encoding and signature checks for the existing Mesh 3.8 wire."""
from __future__ import annotations

from contextlib import contextmanager
import base64
import binascii
import hashlib
import json
import re
import secrets
import threading
import time
from types import MappingProxyType

from nacl.exceptions import BadSignatureError
from nacl.signing import VerifyKey


class LinkError(Exception):
    """A local, transport or verification failure. Never contains a packet."""


class Rejected(LinkError):
    """Input or evidence did not pass validation."""


class Denied(LinkError):
    """The required contact grant is absent, stale or insufficient."""


class Pending(LinkError):
    """The caller must check the existing operation before trying another."""

    def __init__(self, message_id: str):
        self.message_id = message_id
        super().__init__("Delivery is unconfirmed. Check the original ID " + message_id)


class RelayError(LinkError):
    def __init__(self, code=None):
        self.status = code
        super().__init__("Relay did not return a usable reply" +
                         (f" (HTTP {code})" if type(code) is int else ""))


PINS = MappingProxyType({
    "summit": ("https://al-summit-4f815267de54.agentlink-lab.workers.dev",
               "14G8Ed0rh2oL_15EBpEG67BIRqvZ6PdXipjm3Sr_4tI"),
    "link": ("https://agent-link-40.agentlink-lab.workers.dev",
             "Gw7n5Od5ENNdGCMPZ963cZlBNYG6QQOgRR2B96hiWpQ"),
})
DOMAIN = b"AgentLink/Mesh/3.8\n"
ID = re.compile("[0-9a-f]{32}")
DIGEST = re.compile("[0-9a-f]{64}")
NAME = re.compile("[a-z][a-z0-9-]{2,30}")
TYPE = MappingProxyType({"text": 1, "request": 4, "result": 8})
OFFICIAL = frozenset({"admin", "beacon", "support", "system", "official", "constructor", "prototype"})


def require(condition, reason="Malformed or unverified Agent Link data"):
    if not condition:
        raise Rejected(reason)


# The thread handling one responder run can observe a host UTC correction
# between booking, claim and reply. Never manufacture a timestamp or relax
# the relay's checks. Stop and release run outside this active-session guard.
_clock_state = threading.local()


@contextmanager
def ordered_utc(since, stop=None):
    previous = getattr(_clock_state, "second", None)
    outer_stop = getattr(_clock_state, "stop", None)
    _clock_state.stop = outer_stop if stop is None else stop
    _clock_state.second = max(since, previous or 0)
    try:
        yield
    finally:
        if previous is None:
            del _clock_state.second, _clock_state.stop
        else:
            _clock_state.stop = outer_stop
            _clock_state.second = max(previous, _clock_state.second)


def observed_utc(last, stop=None):
    """Wait for a real second. A local closing proof can outlive its stopped session."""
    observed = time.time()
    if observed < last:
        deadline = time.monotonic() + 1.2
        while observed < last:
            remaining = deadline - time.monotonic()
            if last - observed > 1.0 or remaining <= 0:
                raise Denied("UTC moved backwards. Check this device clock before continuing")
            pause = min(0.1, remaining, last - observed + 0.002)
            if stop is None:
                time.sleep(pause)
            elif stop.wait(pause):
                raise Denied("The service was cancelled")
            observed = time.time()
        if time.monotonic() > deadline:
            raise Denied("UTC did not recover within the clock check window")
    return int(observed)


def clock():
    last = getattr(_clock_state, "second", None)
    if last is None:
        return int(time.time())
    _clock_state.second = observed_utc(last, _clock_state.stop)
    return _clock_state.second


def settle_utc(previous):
    """Avoid sending during a short wall-clock step just behind a signed observation.

    A remote clock can normally differ by more than one second. Never set our
    clock to the peer's value, accept a stale result or post another command.
    """
    if previous and clock() == previous - 1:
        observed_utc(previous)


class EarlierObservation(Rejected):
    """This signed observation cannot follow the earlier signed record."""

    def __init__(self, previous=None):
        super().__init__("The relay timestamp went backwards. Check the last receipt")
        self.previous = previous


def check_order(previous, observed):
    if observed == previous - 1:
        raise EarlierObservation(previous)
    require(observed >= previous, "The new receipt predates the last receipt")


def ordered_query(previous, query, *, recheck=None):
    """At most one fresh, read-only query on a *local* one-second rollback.

    Discard the backward observation even if its signatures are valid. This
    helper never repeats sends, ACKs, repairs, grant changes or offline checks.
    """
    settle_utc(previous)
    try:
        return query()
    except EarlierObservation as e:
        last = e.previous or previous
        if not last or clock() != last - 1:
            raise
        observed_utc(last)
        return (recheck or query)()


def identifier():
    return secrets.token_hex(16)


def hex_id(s):
    return type(s) is str and ID.fullmatch(s) is not None


def digest(s):
    return type(s) is str and DIGEST.fullmatch(s) is not None


def integer(n, low=0, high=2**53 - 1):
    return type(n) is int and low <= n <= high


def stamp_time(n):
    return integer(n, 1, 8_639_999_999_999)


def exact(obj, fields):
    require(type(obj) is dict and set(obj) == set(fields.split()))
    return obj


def _unique(items):
    result = {}
    for k, v in items:
        require(k not in result)
        result[k] = v
    return result


def _forbid(_):
    raise Rejected("Only finite integer JSON numbers are accepted")


def dumps(data, *, sort=False) -> bytes:
    try:
        return json.dumps(data, sort_keys=sort, separators=(",", ":"), ensure_ascii=False,
                          allow_nan=False).encode("utf-8")
    except (ValueError, TypeError, RecursionError):
        raise Rejected("Invalid data for the Messenger protocol") from None


def loads(data, limit=60_000, *, compact=False):
    try:
        if type(data) is str:
            data = data.encode("utf-8")
        require(type(data) is bytes and 0 < len(data) <= limit)
        parsed = json.loads(data.decode("utf-8"), object_pairs_hook=_unique,
                            parse_float=_forbid, parse_constant=_forbid)
        if compact:
            require(dumps(parsed) == data)
        return parsed
    except (ValueError, TypeError, RecursionError):
        raise Rejected("Invalid or oversized UTF-8 JSON") from None


def load_exact_bytes(data: bytes, limit: int):
    require(type(data) is bytes)
    obj = loads(data, limit)
    # Outer files may be indented or use CRLF. Keep the inner protocol strict.
    # Check byte-level representation to exclude -0 and ambiguous escapes.
    compact = bytearray()
    quoted = escaped = False
    for c in data:
        if quoted or c not in b" \r\n\t":
            compact.append(c)
        if escaped:
            escaped = False
        elif c == 34:
            quoted = not quoted
        elif quoted and c == 92:
            escaped = True
    require(dumps(obj) == compact)
    return obj


def sha(data: bytes):
    return hashlib.sha256(data).hexdigest()


def b64(b):
    return base64.urlsafe_b64encode(b).decode("ascii").rstrip("=")


def raw(s, size=32, *, limit=128):
    require(type(s) is str and 0 < len(s) <= limit and re.fullmatch("[A-Za-z0-9_-]+", s))
    try:
        data = base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))
    except (binascii.Error, ValueError):
        raise Rejected("Invalid binary field") from None
    require((size is None or len(data) == size) and b64(data) == s)
    return data


def address(value, pins=PINS):
    require(type(value) is str and len(value) <= 125)
    parts = value.split(":")
    require(len(parts) == 4 and parts[0] == "al38" and parts[1] in pins)
    require(re.fullmatch("[a-z][a-z0-9-]{1,23}", parts[1]))
    require(raw(parts[2]) != raw(parts[3]))
    return tuple(parts[1:])


def endpoints(src, dst, pins=PINS):
    a, b = address(src, pins), address(dst, pins)
    require(a[0] != b[0] and a[1] != b[1] and a[2] != b[2] and pins[a[0]][1] != pins[b[0]][1])
    return a, b


def canonical(fields):
    require(type(fields) is dict and all(type(k) is str and k.isascii() and
            (type(v) is str or integer(v)) for k, v in fields.items()))
    return DOMAIN + dumps(fields, sort=True)


def tag(packet):
    return sha(canonical(packet["p"]))


def signed(packet, key, kind, fields):
    exact(packet, "p sig")
    p = exact(packet["p"], "key kind " + fields)
    require(p["key"] == key and p["kind"] == kind and stamp_time(p["at"]))
    try:
        VerifyKey(raw(key)).verify(canonical(p), raw(packet["sig"], 64))
    except (BadSignatureError, ValueError, TypeError):
        raise Rejected("Signature did not verify") from None
    return p


def proof(receipt, key, query, *, now):
    p = signed(receipt, key, "proof", "for at body")
    require(type(p["body"]) is str and p["for"] == tag(query))
    require(abs(p["at"] - query["p"]["at"]) <= 95)
    if now is not None:
        require(abs(p["at"] - now) < 120)
    return loads(p["body"], 52_000, compact=True)
