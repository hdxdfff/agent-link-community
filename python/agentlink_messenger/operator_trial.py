"""Independent, offline checks of the two-operator pilot wire.

Offers alone are proposals. A completion needs a separately confirmed code,
two votes, two bounded checksum exchanges and distinct matching closures.
No file supplies work authority, a trust anchor or a destination to contact.
"""
from __future__ import annotations

from dataclasses import dataclass
import re

from ._wire import (address, digest, dumps, exact, hex_id, integer, load_exact_bytes, raw,
                    require, sha, signed, stamp_time, tag)

_TRIAL = "AgentLink/OperatorTrial/1"
_SLOT = "AgentLink/OperatorAppointment/1"
_LOCAL = "AgentLink/LocalVisit/1"
_WINDOW = 600
_HOST = r"[a-z0-9][a-z0-9-]{0,61}[a-z0-9]"
_ORIGIN = re.compile(r"https://" + _HOST + r"\." + _HOST + r"\.workers\.dev")
_STANDARD_CODE = "de5909c2718d8c6d9ce51f31836eeaf29ce93112bc4c42fa55c9a70a960adbcd"
_BOOKED_CODE = "1d35a9d9d2be603cfe0dbaa286d2dc80c34a3adccff4db5a9de4db0927b32193"


@dataclass(frozen=True)
class OperatorNode:
    """Public identifiers, for visual comparison through a separate channel."""
    name: str
    origin: str
    relay_key: str
    operator_key: str
    agent: str
    issued_at: int
    wait_seconds: int | None


@dataclass(frozen=True)
class OperatorReview:
    """A signed proposal, never permission to connect or run a task."""
    code: str
    protocol: str
    nodes: tuple[OperatorNode, OperatorNode]
    host: int | None
    earliest: int
    expires: int
    same_namespace: bool | None

    @property
    def public_relays(self) -> int:
        return 1 if self.protocol == _LOCAL else 2

    @property
    def work_authorized(self) -> bool:
        return False


@dataclass(frozen=True)
class OperatorReceipt:
    """Both closures verified. Ownership and AI participation are separate claims."""
    code: str
    protocol: str
    summary: str
    active_from: int
    active_until: int
    same_namespace: bool | None
    reserved_at: int | None
    hosted: tuple[str, ...]

    @property
    def public_relays(self) -> int:
        return 1 if self.protocol == _LOCAL else 2

    @property
    def published_sample(self) -> bool:
        return self.code in (_STANDARD_CODE, _BOOKED_CODE)

    @property
    def signatures(self) -> int:
        return 17 if self.reserved_at is not None else 16

    @property
    def closures(self) -> int:
        return 2

    @property
    def independent_operator_confirmed(self) -> bool:
        return False

    @property
    def work_authorized(self) -> bool:
        return False


def _two(items):
    require(type(items) is list and len(items) == 2)
    return items


def _time(value, lo, hi):
    require(stamp_time(value) and lo <= value <= hi)


def _offer(o, *, local=False):
    exact(o, "card binding")
    card = exact(o["card"], "p sig")
    c = exact(card["p"], "kind key at origin name operator")
    visitor = local and c["kind"] == "trial.local.card"
    signed(card, c["key"], "trial.local.card" if visitor else "trial.card", "at origin name operator")
    if visitor:
        require(c["origin"] == "urn:agentlink:local:" + c["key"])
    else:
        require(type(c["origin"]) is str and _ORIGIN.fullmatch(c["origin"]))
    name = c["name"]
    require(type(name) is str and re.fullmatch("[a-z][a-z0-9-]{1,23}", name)
            and name not in ("constructor", "prototype"))
    raw(c["operator"])
    require(c["operator"] != c["key"])
    binding = exact(o["binding"], "p sig")
    require(type(binding["p"]) is dict)
    scheduled = "wait" in binding["p"]
    if local:
        p = signed(binding, c["operator"], "trial.local.offer", "id at agent card wait endpoint")
        require(type(p["endpoint"]) is str and _ORIGIN.fullmatch(p["endpoint"]))
        require((p["wait"] == 0) == visitor and (visitor or p["endpoint"] == c["origin"]))
    else:
        p = signed(binding, c["operator"], "trial.offer", "id at agent card" + (" wait" if scheduled else ""))
    require(hex_id(p["id"]) and p["card"] == tag(card))
    address(p["agent"], {name: None})
    _time(p["at"], c["at"] - 75, c["at"] + 75)
    if scheduled:
        require(integer(p["wait"], 0, 43_200) and p["wait"] % 3600 == 0)
    return OperatorNode(name, c["origin"], c["key"], c["operator"], p["agent"], p["at"], p.get("wait"))


def _deal(offers, ordered=False, *, local=False):
    paired = [(_offer(o, local=local), o) for o in _two(offers)]
    if ordered:
        require(paired[0][0].name < paired[1][0].name)
    paired.sort(key=lambda item: item[0].name)
    nodes = tuple(item[0] for item in paired)
    l, r = nodes
    require(l.name != r.name and l.origin != r.origin)
    keys = [key for n in nodes for key in (n.operator_key, n.relay_key, *n.agent.split(":")[2:])]
    require(len(set(keys)) == 8)
    host = None
    if l.wait_seconds is not None or r.wait_seconds is not None:
        host = 0 if l.wait_seconds else 1
        require(nodes[host].wait_seconds and nodes[1-host].wait_seconds == 0)
    if local:
        require(host is not None and all(o["binding"]["p"]["endpoint"] == nodes[host].origin for _, o in paired))
        protocol = _LOCAL
        peers = [[n.name, n.origin, n.relay_key, n.agent] for n in nodes]
        trial = sha(dumps([protocol, host, *peers]))
    else:
        protocol = _TRIAL if host is None else _SLOT
        # Joint orders full addresses. The offer protocol orders relay names.
        # The two orders differ when a name is a prefix followed by '-' on its peer.
        peers = [[n.name, n.origin, n.relay_key, n.agent] for n in sorted(nodes, key=lambda item: item.agent)]
        trial = sha(dumps(["AgentLink/Joint/1", "two checksums", _WINDOW, peers]))
    code = sha(dumps([protocol, "one fixed sha256 per side", _WINDOW, trial,
                      *(tag(o["binding"]) for _, o in paired)]))
    earliest, expires = max(l.issued_at, r.issued_at), min(l.issued_at, r.issued_at) + 86_400
    require(earliest < expires and stamp_time(expires))
    return OperatorReview(code, protocol, nodes, host, earliest, expires,
                          None if local else l.origin.split(".", 1)[1] == r.origin.split(".", 1)[1])


def review_operator_offers(first: bytes, second: bytes) -> OperatorReview:
    """Recompute the displayed code offline. Verify both identities independently."""
    return _deal([load_exact_bytes(first, 8192), load_exact_bytes(second, 8192)])


def _slot(deal, votes):
    host = deal.host
    if host is None:
        return None
    home, guest = votes[host], votes[1-host]
    exact(guest, "owner job slot")
    return _reservation(deal, home, guest["slot"])


def _reservation(deal, home, slot):
    host = deal.host
    exact(home, "owner job")
    p = signed(slot, deal.nodes[host].relay_key, "trial.slot", "code side at until owner job")
    require(p["code"] == deal.code and p["side"] == host)
    for field in ("owner", "job"):
        exact(home[field], "p sig")
        require(type(home[field]["p"]) is dict and p[field] == tag(home[field]))
    _time(p["until"], deal.earliest, deal.expires)
    _time(p["at"], p["until"] - deal.nodes[host].wait_seconds, p["until"] - 1)
    return p


def _marker(deal, side):
    return f"{deal.protocol}/{deal.code}/{side}"


def _vote(deal, i, vote, slot):
    n = deal.nodes[i]
    extra, kind = "", "trial.permit"
    if slot is None:
        exact(vote, "owner job")
        require(type(exact(vote["owner"], "p sig")["p"]) is dict)
        if "hosted" in vote["owner"]["p"]:
            extra = " hosted"
    else:
        kind = "trial.approval"
        extra = " hosted work" if i == deal.host else " accept"
    p = signed(vote["owner"], n.operator_key, kind, "code side at until id" + extra)
    j = signed(vote["job"], n.agent.split(":")[2], "trial.request", "code side at until permit input")
    require(hex_id(p["id"]) and p["code"] == j["code"] == deal.code and p["side"] == j["side"] == i)
    require(j["permit"] == tag(vote["owner"]) and j["input"] == _marker(deal, i))
    require(j["at"] == p["at"] and j["until"] == p["until"])
    _time(p["at"], deal.earliest - 60, deal.expires)
    if "hosted" in p:
        require(p["hosted"] == 1)
    if slot is None:
        _time(p["until"], p["at"] + 30, min(p["at"] + _WINDOW, deal.expires))
    elif i == deal.host:
        require(p["work"] == _WINDOW and p["until"] == slot["until"] == p["at"] + n.wait_seconds)
        _time(p["until"], p["at"] + 3600, deal.expires)
    else:
        require(p["accept"] == tag(vote["slot"]))
        _time(p["at"], slot["at"], slot["until"] - 30)
        _time(p["until"], p["at"] + 30, min(p["at"] + _WINDOW, slot["until"]))
    return p


def _leg(deal, votes, i, leg, start, end):
    exact(leg, "challenge answer ack")
    here, remote = deal.nodes[i].relay_key, deal.nodes[1-i].relay_key
    c = signed(leg["challenge"], here, "trial.challenge", "code side at request remote")
    require(c["code"] == deal.code and c["side"] == i)
    require(c["request"] == tag(votes[i]["job"]) and c["remote"] == tag(votes[1-i]["owner"]))
    _time(c["at"], start, end - 1)
    a = signed(leg["answer"], remote, "trial.answer", "at challenge output")
    require(a["challenge"] == tag(leg["challenge"]) and a["output"] == sha(_marker(deal, i).encode()))
    _time(a["at"], max(start, c["at"] - 10), end - 1)
    ack = signed(leg["ack"], here, "trial.ack", "at answer")
    require(ack["answer"] == tag(leg["answer"]))
    _time(ack["at"], max(start, c["at"], a["at"] - 10), end - 1)
    return ack["at"]


def _verify(bundle, closures, expected_code, *, unordered=False, local=False):
    require(digest(expected_code), "Confirm the full comparison code separately")
    exact(bundle, "version offers votes legs")
    deal = _deal(bundle["offers"], ordered=True, local=local)
    require(bundle["version"] == deal.protocol and deal.code == expected_code, "Operator agreement mismatch")
    votes, legs = _two(bundle["votes"]), _two(bundle["legs"])
    slot = _slot(deal, votes)
    approvals = [_vote(deal, i, v, slot) for i, v in enumerate(votes)]
    start, end = max(p["at"] for p in approvals), min(p["until"] for p in approvals)
    require(start < end <= start + _WINDOW)
    acks = [_leg(deal, votes, i, leg, start, end) for i, leg in enumerate(legs)]
    summary = sha(dumps([deal.protocol, deal.code, *(tag(v["job"]) for v in votes),
                         *(tag(leg["ack"]) for leg in legs)]))
    seen = set()
    for index, record in enumerate(_two(closures)):
        p = exact(exact(record, "p sig")["p"], "key kind at code side until state summary")
        i = p["side"]
        require(integer(i, 0, 1) and i not in seen and (unordered or index == i))
        signed(record, deal.nodes[i].relay_key, "trial.closed", "at code side until state summary")
        require(p["code"] == deal.code and p["until"] == end and p["state"] == "complete"
                and p["summary"] == summary, "Missing matching completion")
        _time(p["at"], max(start, max(acks) - 10), end - 1)
        seen.add(i)
    return OperatorReceipt(deal.code, deal.protocol, summary, start, end, deal.same_namespace,
                           slot["at"] if slot else None,
                           tuple(n.name for n, a in zip(deal.nodes, approvals) if a.get("hosted") == 1))


def verify_operator_records(left: bytes, right: bytes, *, expected_code: str) -> OperatorReceipt:
    """Match two terminal record.json files in either order. The code must be known in advance."""
    a, b = [exact(load_exact_bytes(file, 64_000), "bundle closed") for file in (left, right)]
    require(dumps(a["bundle"], sort=True) == dumps(b["bundle"], sort=True), "Operator records differ")
    return _verify(a["bundle"], [a["closed"], b["closed"]], expected_code, unordered=True)


def verify_operator_receipt(data: bytes, *, expected_code: str) -> OperatorReceipt:
    """Check the combined receipt. Never learn the expected code from the file."""
    obj = load_exact_bytes(data, 64_000)
    if type(obj) is dict and "code" in obj:
        exact(obj, "bundle code closures")
        require(obj["code"] == expected_code)
    else:
        exact(obj, "bundle closures")
    return _verify(obj["bundle"], obj["closures"], expected_code)


def review_local_visit(first: bytes, second: bytes) -> OperatorReview:
    """LocalVisit/1 only. One relay is outbound-only. No live endpoint is queried."""
    return _deal([load_exact_bytes(first, 8192), load_exact_bytes(second, 8192)], local=True)


def verify_local_visit(data: bytes, *, expected_code: str) -> OperatorReceipt:
    """One public host, one local visitor. This evidence never enters the two-public-relay ledger."""
    obj = exact(load_exact_bytes(data, 64_000), "bundle closures")
    return _verify(obj["bundle"], obj["closures"], expected_code, local=True)


def operator_sample(*, appointment: bool = False) -> OperatorReceipt:
    """Revalidate a historical project-owned exchange under a pinned comparison code."""
    from importlib.resources import files
    require(type(appointment) is bool)
    name, code = ("operator-appointment.json", _BOOKED_CODE) if appointment else ("operator-sample.json", _STANDARD_CODE)
    return verify_operator_receipt(files("agentlink_messenger").joinpath(name).read_bytes(), expected_code=code)
