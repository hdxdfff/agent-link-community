"""Offline review of a reservation or a signed stop. Neither one permits work."""
from __future__ import annotations

from dataclasses import dataclass

from ._wire import digest, exact, integer, load_exact_bytes, require, signed
from .operator_trial import _reservation, _time, _vote, review_operator_offers


@dataclass(frozen=True)
class OperatorSlot:
    code: str
    relay: str
    reserved_at: int
    until: int

    @property
    def work_authorized(self):
        return False

    @property
    def live_status_checked(self):
        return False


@dataclass(frozen=True)
class OperatorStop:
    relay: str
    state: str
    at: int
    until: int


@dataclass(frozen=True)
class OperatorStops:
    code: str
    stops: tuple[OperatorStop, ...]

    @property
    def both_stopped(self):
        return len(self.stops) == 2

    @property
    def work_authorized(self):
        return False


def _agreed(first, second, expected_code):
    require(digest(expected_code), "Confirm the full comparison code separately")
    deal = review_operator_offers(first, second)
    require(deal.code == expected_code, "Operator agreement mismatch")
    return deal


def inspect_operator_slot(first: bytes, second: bytes, invitation: bytes, *,
                          expected_code: str) -> OperatorSlot:
    """Verify a historical reservation, including the exact job. No live status or consent."""
    deal = _agreed(first, second, expected_code)
    host = deal.host
    require(host is not None)
    data = exact(load_exact_bytes(invitation, 8192), "reservation slot")
    # The guest has not yet voted. The slot is bound to the host's two signatures.
    slot = _reservation(deal, data["reservation"], data["slot"])
    _vote(deal, host, data["reservation"], slot)
    return OperatorSlot(deal.code, deal.nodes[host].name, slot["at"], slot["until"])


def verify_operator_stops(first: bytes, second: bytes, closure: bytes, other: bytes | None = None,
                          *, expected_code: str) -> OperatorStops:
    """Count only distinct signed stops. A stop makes no claim about earlier deliveries."""
    deal = _agreed(first, second, expected_code)
    seen = {}
    for data in ([closure] if other is None else [closure, other]):
        packet = exact(load_exact_bytes(data, 4096), "closed")["closed"]
        p = exact(exact(packet, "p sig")["p"], "key kind at code side until state summary")
        i = p["side"]
        require(integer(i, 0, 1) and i not in seen)
        node = deal.nodes[i]
        signed(packet, node.relay_key, "trial.closed", "at code side until state summary")
        require(p["code"] == deal.code and p["summary"] == "" and p["state"] in ("expired", "closed"),
                "Expected a signed cancellation or expiry")
        _time(p["until"], deal.earliest - 30, deal.expires)
        if p["state"] == "expired":
            # Expiry is materialized on the next access within the two-day retention period.
            _time(p["at"], p["until"], deal.expires + 172_800)
        else:
            _time(p["at"], deal.earliest - 60, p["until"] - 1)
        seen[i] = OperatorStop(node.name, p["state"], p["at"], p["until"])
    return OperatorStops(deal.code, tuple(seen[i] for i in sorted(seen)))
