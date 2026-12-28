"""Private, historical comparison only. No network transport or authorization endpoint."""
from __future__ import annotations

from dataclasses import dataclass
import os
from pathlib import Path
import re
import subprocess

from agentlink_messenger import check_relay
from agentlink_messenger._wire import (
    address, digest, dumps, endpoints, exact, load_exact_bytes, raw, require, sha, signed,
)
from agentlink_messenger.operator_trial import review_operator_offers, verify_operator_receipt

import agent_link_pair as choice
import verify_review

FORMAT = "AgentLink/ContactHistory/1"
AGENT = "contact.history.agent"
OPERATOR = "contact.history.operator"
SIGNER = Path(__file__).resolve().with_name("operator.mjs")
FIRST = "contact-history-first.json"
PAIR = "contact-history-pair.json"
STOP = "contact-history-stop.json"
SINGLE = re.compile(r"ALH1\.([AB])\.([1-9][0-9]{9})\.([A-Za-z0-9_-]{86})\.([A-Za-z0-9_-]{86})")
LIFETIME = 7 * 86400
REPLY = 86400


def original(path, limit=32768):
    s = choice.protected(path)
    require(0 < s.st_size <= limit)
    fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0)
                 | getattr(os, "O_BINARY", 0))
    with os.fdopen(fd, "rb") as f:
        require(os.path.samestat(os.fstat(fd), s))
        data = f.read(limit+1)
        require(len(data) == s.st_size)
        return data


def document(root, name, limit=32768):
    return load_exact_bytes(original(root / name, limit), limit)


def commitment(*parts):
    return sha(dumps([FORMAT, *parts]))


@dataclass(frozen=True, repr=False)
class Appointment:
    local: str
    operators: tuple
    names: tuple
    excluded: frozenset
    trial: str
    reviewed: int
    same_namespace: bool


def appointment(root, code, now):
    """Verify 17 signatures and both operator reviews, then identify this side."""
    require(digest(code))
    receipt = original(root / "receipt.json")
    review = original(root / "review-pair.json", 1024)
    summary = verify_review.verify(receipt, review, code, now)
    record = verify_operator_receipt(receipt, expected_code=code)
    require(record.signatures == 17 and not record.published_sample)
    contents = load_exact_bytes(receipt, 32768)
    pair = load_exact_bytes(review, 1024)
    bundle, ends = contents["bundle"], contents["closures"]
    deal = review_operator_offers(*(dumps(o) for o in bundle["offers"]))
    own = document(root, "offer.json")
    i, = [j for j, item in enumerate(bundle["offers"]) if dumps(item) == dumps(own)]
    require(dumps(document(root, "approval.json")) == dumps(bundle["votes"][i]))
    require(dumps(document(root, "record.json")) == dumps(dict(bundle=bundle, closed=ends[i])))
    require(dumps(document(root, "closure.json")) == dumps(dict(closed=ends[i])))
    a = deal.host
    require(a in (0, 1))
    if i == a:
        first = document(root, "review-start.json", 1024)
        require(first == dict(format=verify_review.FORMAT, first=pair["first"]))
    else:
        require(not os.path.lexists(root / "review-start.json"))
    nodes = (deal.nodes[a], deal.nodes[1-a])
    excluded = frozenset(k for n in nodes for k in (n.operator_key, n.relay_key, *n.agent.split(":")[2:]))
    require(len(excluded) == 8)
    return Appointment("A" if i == a else "B", tuple(n.operator_key for n in nodes),
                       tuple(n.name for n in nodes), excluded,
                       commitment("appointment", code, pair["first"], pair["reply"]),
                       summary["replyAt"], summary["sameNamespace"])


@dataclass(frozen=True, repr=False)
class Selection:
    trial: Appointment
    # Ordered by host A, then visitor B. No owner is inferred from an address.
    agents: tuple
    fingerprints: tuple
    host_role: str
    revisions: tuple
    history: str
    binding: str
    earliest: int

    @property
    def expires(self):
        return self.earliest + LIFETIME


def selection(trial, base, identity, pin, rooms, now):
    """Both observers can derive this commitment without sharing local files."""
    require(2 <= len(rooms) <= 16)
    local, peer = endpoints(identity.address, pin.address)
    require({local[0], peer[0]} == {"link", "summit"})
    require(len(trial.excluded.union(local[1:], peer[1:])) == 12)
    order = (identity.address, pin.address) if trial.local == "A" else (pin.address, identity.address)
    agents = tuple(address(s)[1] for s in order)
    fingerprints = tuple(sha(s.encode("ascii")) for s in order)
    role = "requester" if address(order[0])[0] == "link" else "responder"
    seen, sessions, revisions = set(), [], []
    earliest = trial.reviewed
    introduction = None
    for room in rooms:
        records, view = choice.session_records(base, identity, pin, room)
        if introduction is None:
            introduction = records[0]
        require(records[0] == introduction and view.session not in seen)
        seen.add(view.session)
        folder = choice.relay_dir(base, view.slot)
        choice.available(folder)
        choice.require_final(folder)
        result = choice.parse(choice.open_private(identity, folder, choice.END_FILE))
        exact(result, "code history_code")
        # The Choice verifier matches the decrypted peer parcel, the local
        # conversation, both cuts, six relay signatures and the local offer.
        matched = choice.validate_comparison(identity, pin, records, view, folder, result)
        witness = document(folder, view.slot+".confirmed.json", 16000)
        check = check_relay(dumps(witness), expected_code=matched["comparison"])
        require(check["slot"] == view.slot and witness["query"]["p"]["src"] == identity.address)
        state = choice.parse(witness["receipt"]["p"]["body"].encode("ascii"))["state"]
        current = tuple(choice.checked_revisions(view, records[1], state))
        if revisions:
            require(all(n >= p+2 for p, n in zip(revisions[-1], current)))
        revisions.append(current)
        earliest = max(earliest, *(state[k]["p"]["at"] for k in ("linkMatch", "summitMatch")))
        sessions.append([view.session, view.slot, matched["history"], matched["comparison"], current])
    require(earliest <= now+30)
    history = commitment("closed-history", role, *fingerprints, sessions)
    return Selection(trial, agents, fingerprints, role, tuple(revisions), history,
                     commitment("private-only", trial.trial, history), earliest)


def fields(s, side, at, first):
    require(side in ("A", "B") and (first is None) == (side == "A"))
    i = 0 if side == "A" else 1
    return dict(at=at, side=side, binding=s.binding,
                prior="none" if first is None else sha(first.encode("ascii")),
                operator=s.trial.operators[i], peer=s.agents[1-i])


def check_line(s, line, first, now):
    require(type(line) is str and len(line) == 191)
    match = SINGLE.fullmatch(line)
    require(match is not None)
    side, seconds, agent_sig, operator_sig = match.groups()
    i = 0 if side == "A" else 1
    at = int(seconds)
    require(s.earliest <= at < s.expires and at <= now+30)
    if side == "B":
        start = check_line(s, first, None, now)
        require(start <= at < start+REPLY)
    data = fields(s, side, at, first)
    agent = s.agents[i]
    signed(dict(p=dict(data, key=agent, kind=AGENT), sig=agent_sig),
           agent, AGENT, "at side binding prior operator peer")
    operator = s.trial.operators[i]
    approval = dict(at=at, side=side, binding=s.binding, prior=data["prior"],
                    agent=agent, signature=agent_sig, peer=s.trial.operators[1-i])
    signed(dict(p=dict(approval, key=operator, kind=OPERATOR), sig=operator_sig),
           operator, OPERATOR, "at side binding prior agent signature peer")
    return at


def runtime(root):
    # Only a native binary on an absolute, user-configured PATH entry.
    # In particular, never let a working folder supply node.exe on Windows.
    name = "node.exe" if os.name == "nt" else "node"
    for entry in os.get_exec_path():
        parent = Path(entry)
        if not parent.is_absolute():
            continue
        candidate = parent / name
        if candidate.is_file() and os.access(candidate, os.X_OK):
            executable = candidate.resolve(strict=True)
            require(executable.parent != Path.cwd().resolve() and
                    not executable.is_relative_to(root.parent))
            return str(executable)
    require(False, "Install Node on the local PATH")


def countersign(root, s, code, agent_packet, first):
    """Only the fixed local Node helper opens the original PKCS#8 operator key."""
    node = runtime(root)
    require(SIGNER.is_file() and not SIGNER.is_symlink())
    data = dict(root=str(root), code=code, history=s.history, packet=agent_packet,
                first=first, decision="compare-history-once")
    env = {k: os.environ[k] for k in ("SystemRoot", "WINDIR") if k in os.environ}
    proc = subprocess.run([node, str(SIGNER)], cwd=SIGNER.parent, input=dumps(data), timeout=15,
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=env, check=True)
    signature = proc.stdout.decode("ascii")
    raw(signature, 64)
    return signature


def sign(root, s, code, identity, first, now):
    side = s.trial.local
    require(s.earliest <= now < s.expires)
    if side == "B":
        start = check_line(s, first, None, now)
        require(start <= now < start+REPLY)
    data = fields(s, side, now, first)
    packet = identity._sign(AGENT, **data)
    require(packet["p"]["key"] == s.agents[0 if side == "A" else 1])
    approval = countersign(root, s, code, packet, first)
    line = ".".join(("ALH1", side, str(now), packet["sig"], approval))
    check_line(s, line, first, now)
    return line
