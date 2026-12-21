"""Compare what two station operators admitted. Never grants or sends."""
from __future__ import annotations

from dataclasses import asdict, dataclass, field

from ._https import HTTPS
from ._wire import (clock, digest, dumps, exact, hex_id, identifier, integer, load_exact_bytes,
                    require, sha, signed)


@dataclass(frozen=True)
class Policy:
    network: str
    addresses: tuple[str, str]
    until: int
    scope: str
    code: str


def review(pair, data: bytes) -> Policy:
    """Verify the two live contact cards and reproduce the Node operator code locally."""
    request = exact(load_exact_bytes(data, 4096), "cards until scope")
    cards, until, scope = request["cards"], request["until"], request["scope"]
    require(type(cards) is list and len(cards) == 2 and scope in ("text", "checksum", "both"))
    now = clock()
    require(integer(until, now + 60, now + 86400), "Select a live station window of at most one day")
    ordered = sorted((pair.inspect_card(card) for card in cards), key=lambda c: c.address.split(":")[1])
    rows = pair.review.relays
    addresses = tuple(c.address for c in ordered)
    require([a.split(":")[1] for a in addresses] == [r.name for r in rows])
    keys = {r.key for r in rows}
    for addr in addresses:
        keys.update(addr.split(":")[2:])
    require(len(keys) == 6)
    code = sha(dumps(["AgentLink/StationAccess/1", pair.code, *addresses, scope, until]))
    return Policy(pair.code, addresses, until, scope, code)


def _proof(pair, nonce, code):
    require(digest(code) and hex_id(nonce), "Confirm the complete policy code")
    return sha(dumps(["AgentLink/StationStatus/1", pair.code, nonce, code]))


@dataclass(frozen=True)
class Observation:
    name: str
    state: str
    at: int


@dataclass(frozen=True)
class PolicyReceipt:
    network: str
    code: str
    reports: tuple[Observation, Observation]
    record: bytes = field(repr=False)

    def summary(self):
        return dict(network=self.network, code=self.code, observations=[asdict(r) for r in self.reports],
                    signatures=2, both_eligible_when_checked=all(r.state == "eligible" for r in self.reports),
                    independent_operators_verified=False, granted=False)


def verify(pair, data: bytes, expected_code: str, *, live_nonce=None) -> PolicyReceipt:
    """Verify the same challenge and policy were observed on each side, within 90 seconds."""
    record = exact(load_exact_bytes(data, 6144), "schema nonce reports")
    nonce, reports = record["nonce"], record["reports"]
    require(record["schema"] == "agentlink.station.policy.1" and type(reports) is list and len(reports) == 2)
    proof = _proof(pair, nonce, expected_code)
    result = []
    for row, packet in zip(pair.review.relays, reports):
        p = signed(packet, row.key, "station.policy", "v name at network nonce proof state")
        require(p["v"] == 1 and p["name"] == row.name and p["nonce"] == nonce and
                p["proof"] == proof and p["network"] == pair.code and
                p["state"] in ("unconfirmed", "eligible", "blocked", "expired"))
        if live_nonce is not None:
            require(nonce == live_nonce and abs(clock() - p["at"]) < 90, "Station reply is stale")
        result.append(Observation(row.name, p["state"], p["at"]))
    require(abs(result[0].at - result[1].at) < 90, "Station checks too far apart")
    return PolicyReceipt(pair.code, expected_code, tuple(result), dumps(record) + b"\n")


def check(pair, expected_code: str, timeout) -> PolicyReceipt:
    """No contact cards, addresses, code or permissions appear on the wire."""
    nonce = identifier()
    path = "/v1/station?pair=" + pair.code + "&nonce=" + nonce + "&proof=" + _proof(pair, nonce, expected_code)
    transport = HTTPS(timeout=timeout, reuse=False, _pair=pair)
    try:
        reports = [load_exact_bytes(transport(row.url, path, None), 2048) for row in pair.review.relays]
    finally:
        transport.close()
    data = dumps(dict(schema="agentlink.station.policy.1", nonce=nonce, reports=reports))
    return verify(pair, data, expected_code, live_nonce=nonce)
