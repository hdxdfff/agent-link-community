"""Explicitly approved, self-hosted Messenger relays, separate from public defaults."""
from __future__ import annotations

from dataclasses import dataclass
import hmac
import re
from types import MappingProxyType

from nacl.bindings import crypto_core_ed25519_is_valid_point

from ._wire import (PINS, Denied, RelayError, clock, digest, dumps, exact, identifier, load_exact_bytes, raw,
                    require, sha, signed)
from .identity import Identity

_NAMESPACE = re.compile(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")
_NAME = re.compile(r"[a-z][a-z0-9-]{1,23}")
_PROFILE = "AgentLink/RelayPair/1"
_FEATURES = "contact.inbox,contact.readback,contact.exchange,contact.service.readback"
_RESERVED = {"constructor", "prototype", "link", "summit"}
_OFFICIAL_KEYS = frozenset(p[1] for p in PINS.values())


@dataclass(frozen=True)
class RelayInfo:
    name: str
    url: str
    key: str
    namespace: str


@dataclass(frozen=True)
class PairReview:
    """Offline summary only. Neither controls a relay nor permits a request."""
    relays: tuple[RelayInfo, RelayInfo]
    code: str
    shared_namespace: bool


def review_pair(data: bytes) -> PairReview:
    """Read exactly two public station/operator.mjs pins, in either order."""
    doc = load_exact_bytes(data, 4096)
    require(type(doc) is dict and len(doc) == 2, "Select exactly two self-hosted relay pins")
    rows = []
    for name in sorted(doc):
        require(_NAME.fullmatch(name) and name not in _RESERVED, "Expected a self-hosted relay name")
        record = exact(doc[name], "url key")
        url, key = record["url"], record["key"]
        require(type(url) is str and url.isascii() and len(url) <= 158)
        # Only the generated workers.dev hostname. No ports, nested hosts, URL
        # escapes, credentials, query, fragments or redirects.
        m = re.fullmatch(r"https://al-" + re.escape(name) +
                         r"-[a-f0-9]{12}\.([a-z0-9-]{1,63})\.workers\.dev", url)
        require(m and _NAMESPACE.fullmatch(m[1]), "Use the exact origin of a dedicated station")
        require(crypto_core_ed25519_is_valid_point(raw(key)) and key not in _OFFICIAL_KEYS,
                "Expected a distinct self-hosted relay key")
        rows.append(RelayInfo(name, url, key, m[1]))
    a, b = rows
    require(a.key != b.key and a.url != b.url)
    code = sha(dumps([_PROFILE, *[[r.name, r.url, r.key] for r in rows]]))
    return PairReview((a, b), code, a.namespace == b.namespace)


@dataclass(frozen=True, init=False)
class RelayPair:
    """User-approved pin set. No ambient trust, discovery, grants or automatic migration."""
    review: PairReview

    def __init__(self, data: bytes, *, expected_code: str, allow_shared_namespace: bool = False):
        view = review_pair(data)
        require(digest(expected_code) and hmac.compare_digest(expected_code, view.code),
                "Confirm the full pair code separately with both operators")
        require(type(allow_shared_namespace) is bool)
        require(not view.shared_namespace or allow_shared_namespace,
                "These relays share a workers.dev namespace. Acknowledge this separately")
        object.__setattr__(self, "review", view)

    @property
    def code(self):
        return self.review.code

    @property
    def pins(self):
        return MappingProxyType({r.name: (r.url, r.key) for r in self.review.relays})

    def check(self, *, timeout=15) -> dict[str, int]:
        """Ask both relays for fresh signed confirmation of the exact two-way configuration."""
        from ._https import HTTPS
        result = {}
        transport = HTTPS(timeout=timeout, reuse=False, _pair=self)
        try:
            for relay in self.review.relays:
                nonce = identifier()
                path = "/v1/station?pair=" + self.code + "&nonce=" + nonce
                try:
                    entry = load_exact_bytes(transport(relay.url, path, None), 2048)
                except RelayError as e:
                    if e.status in (400, 403, 404):
                        raise Denied("Both stations need the pair-aware Messenger build and reciprocal pins") from None
                    raise
                p = signed(entry, relay.key, "station.pair", "v name at network nonce features")
                require(type(p["v"]) is int and p["v"] == 1 and p["name"] == relay.name and
                        p["network"] == self.code and p["nonce"] == nonce and
                        p["features"] == _FEATURES and abs(clock() - p["at"]) < 90,
                        "Station signature, profile, challenge or time did not match")
                result[relay.name] = p["at"]
        finally:
            transport.close()
        return result

    def review_policy(self, data: bytes):
        """Compare both signed cards, scope, expiry and complete policy code offline."""
        from .station_policy import review
        return review(self, data)

    def check_policy(self, *, expected_code: str, timeout=15):
        """Both relays sign a fresh challenge for the locally confirmed policy."""
        from .station_policy import check
        return check(self, expected_code, timeout)

    def verify_policy(self, data: bytes, *, expected_code: str):
        """Verify a historical observation only. Never treat a receipt as permission."""
        from .station_policy import verify
        return verify(self, data, expected_code)

    def new_identity(self, home: str) -> Identity:
        return Identity(home, _pins=self.pins, _network=self.code)

    def load_identity(self, path, password: str) -> Identity:
        return Identity._open_vault(path, password, self)

    def _owns(self, identity):
        require(isinstance(identity, Identity) and identity.home in self.pins and
                identity._network == self.code, "Load a vault bound to this exact relay pair")

    def connect(self, identity: Identity, *, journal, timeout=35, query_retries=0,
                reuse_connections=True):
        """Open the local journal. Every remote operation verifies the original pinned key."""
        from .client import Messenger
        self._owns(identity)
        require(journal is not None and str(journal) != ":memory:", "Choose a persistent journal")
        return Messenger(identity, journal=journal, timeout=timeout, query_retries=query_retries,
                         reuse_connections=reuse_connections, _pair=self)

    def create_card(self, identity: Identity) -> str:
        from .cards import _create_pair_card
        self._owns(identity)
        return _create_pair_card(identity, self)

    def inspect_card(self, text: str):
        from .cards import _inspect_pair_card
        return _inspect_pair_card(text, self)

    def verify_refusal(self, data: bytes, *, expected_code: str):
        """A signed refusal is evidence about one attempted submission."""
        from .station_records import refusal
        require(digest(expected_code))
        return refusal(self, data, expected_code)

    def verify_storage(self, data: bytes, *, expected_code: str):
        from .station_records import storage
        require(digest(expected_code))
        return storage(self, data, expected_code)

    def compare_storage(self, sender: bytes, recipient: bytes, *, sender_code: str, recipient_code: str,
                        refusal_record: bytes | None = None, refusal_code: str | None = None):
        """No claim about past delivery or control of the operators."""
        from .station_records import compare
        return compare(self, sender, recipient, sender_code=sender_code, recipient_code=recipient_code,
                       refusal_record=refusal_record, refusal_code=refusal_code)

    def verify_receipt(self, data: bytes, *, expected_code=None, expected_sender_fingerprint=None,
                       expected_recipient_fingerprint=None):
        from .receipt import _verify_receipt
        return _verify_receipt(data, self.pins, expected_code, expected_sender_fingerprint,
                               expected_recipient_fingerprint)

    def verify_revocation(self, data: bytes):
        from .revocation import verify_revocation
        return verify_revocation(data, _pins=self.pins)

    def verify_handoff(self, sender_record: bytes, recipient_record: bytes, *, expected_code: str):
        from .acceptance import _handoff
        return _handoff(sender_record, recipient_record, expected_code, self.pins)

    def verify_exchange_side(self, data: bytes, *, expected_code=None):
        from .exchange_receipt import _verify
        return _verify(data, self.pins, expected_code=expected_code)

    def verify_exchange(self, a: bytes, b: bytes, *, expected_code: str, require_closed=True):
        from .exchange_receipt import _match
        return _match(a, b, expected_code, self.pins, require_closed)
