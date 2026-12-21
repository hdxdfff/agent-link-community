"""Historical revocation evidence. Reading an export never acts on a grant."""
from __future__ import annotations

from dataclasses import dataclass

from ._wire import (PINS, dumps, endpoints, exact, hex_id, integer, load_exact_bytes,
                    proof, require, sha, signed, tag)
from .identity import _exclusive


@dataclass(frozen=True, repr=False)
class Revocation:
    """Two signatures on a specific transition. A later grant can exist."""
    address_fingerprint: str
    peer_fingerprint: str
    revision: int
    closed_revision: int
    observed_at: int
    code: str
    _record: bytes

    @property
    def signatures(self):
        return 2

    def to_bytes(self):
        return self._record

    def save(self, path):
        """Save the signed metadata once. Never overwrite an existing file."""
        _exclusive(path, self._record)


def verify_revocation(data: bytes, *, _pins=PINS) -> Revocation:
    """Check the signed cut and the pinned home reply offline."""
    raw = exact(load_exact_bytes(data, 3000), "format query receipt")
    require(raw["format"] == "agentlink.revoke.1")
    q, r = raw["query"], raw["receipt"]
    p = exact(exact(q, "p sig")["p"], "src dst id at rev kind key")
    a, b = endpoints(p["src"], p["dst"], _pins)
    require(len(set(a[1:]+b[1:])) == 4)
    signed(q, a[1], "cut", "src dst id at rev")
    require(hex_id(p["id"]) and integer(p["rev"], 1, 2**53-2))
    d = exact(proof(r, _pins[a[0]][1], q, now=None), "rev mask until")
    require(integer(d["rev"], 2) and d["rev"] == p["rev"]+1
            and integer(d["mask"], 0, 0) and integer(d["until"], 0, 0))
    return Revocation(sha(p["src"].encode("ascii")), sha(p["dst"].encode("ascii")), p["rev"], d["rev"],
                      r["p"]["at"], tag(r), dumps(raw))
