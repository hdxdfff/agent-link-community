"""Single-turn owner console. Memory-only keys. One private, local folder per run.

Run this file directly with Python -IB. No listener, login, prompt supplied by
a peer, or model provider configuration. MCP clients never load this process.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import stat
import sys
import threading
import time
import unicodedata

from agentlink_messenger import (Handler, Identity, Messenger, fingerprint,
                                 verify_conversation, verify_requester, verify_revocation)
from agentlink_messenger.talk import _public

VERSION = "AgentLink/Choice/1"
HOMES = {"requester": "link", "responder": "summit"}
FOLDER = "AGENT_LINK_CHOICE_VIEW"
PIN = "AGENT_LINK_CHOICE_SCOPE"
LIMIT = 24000


class Halt(Exception):
    pass


def need(ok, reason="check"):
    if not ok:
        raise Halt(reason)


def exact(o, fields):
    need(type(o) is dict and set(o) == set(fields.split()), "fields")


def integer(n, lo, hi):
    return type(n) is int and lo <= n <= hi


def now():
    return int(time.time())


def encode(obj):
    return json.dumps(obj, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8")


def tag(obj):
    return hashlib.sha256(encode(obj)).hexdigest()


def parse(raw):
    def unique(pairs):
        need(len(dict(pairs)) == len(pairs), "duplicate-field")
        return dict(pairs)

    need(type(raw) is bytes and 0 < len(raw) <= LIMIT, "size")
    return json.loads(raw.decode("utf-8"), object_pairs_hook=unique,
                      parse_constant=lambda _: need(False, "non-number"))


def local(path, private=True, *, binary=False):
    meta = path.lstat()
    need(stat.S_ISREG(meta.st_mode) and 0 < meta.st_size <= LIMIT, "not-file")
    if private and os.name == "posix":
        need(meta.st_uid == os.getuid() and not meta.st_mode & 0o077, "permissions")
    fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0))
    with os.fdopen(fd, "rb") as f:
        opened = os.fstat(f.fileno())
        need(os.path.samestat(meta, opened) and stat.S_ISREG(opened.st_mode), "changed")
        raw = f.read(LIMIT + 1)
        need(0 < len(raw) == opened.st_size <= LIMIT, 'changed')
        return raw if binary else parse(raw)


def directory(path):
    meta = path.lstat()
    need(stat.S_ISDIR(meta.st_mode) and not path.is_symlink(), "directory")
    if os.name == "posix":
        need(meta.st_uid == os.getuid() and not meta.st_mode & 0o077, "permissions")
    return path.resolve(strict=True)


def deliver(path, data):
    # Publish a complete file without ever replacing a previous decision.
    parent = directory(path.parent)
    buf = data if type(data) is bytes else encode(data)
    temp = parent / ("pending-" + secrets.token_hex(16))
    with temp.open("xb") as f:
        if os.name == "posix":
            os.fchmod(f.fileno(), 0o600)
        f.write(buf)
        f.flush()
        os.fsync(f.fileno())
    try:
        os.link(temp, parent / path.name)
    finally:
        temp.unlink()
    if os.name == "posix":
        fd = os.open(parent, os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)


def label(text, limit):
    _public(text, limit)
    need(text.isprintable() and text == unicodedata.normalize("NFC", text), "plain-text")
    return text


def policy(raw):
    exact(raw, "name questions")
    items = raw["questions"]
    need(type(items) is list and 1 <= len(items) <= 6, "questions")
    result = {"name": label(raw["name"], 72), "questions": []}
    seen = set()
    for q in items:
        exact(q, "text answers")
        question = label(q["text"], 236)
        need(question not in seen, "duplicate-question")
        seen.add(question)
        answers = q["answers"]
        need(type(answers) is list and 2 <= len(answers) <= 6, "answers")
        choices = [label(v, 144) for v in answers]
        need(len(set(choices)) == len(choices), "duplicate-answer")
        result["questions"].append({"text": question, "answers": choices})
    return result


def question_text(menu, number):
    need(integer(number, 1, len(menu["questions"])), "choice")
    return f"{VERSION} Q {tag(menu)} {number} " + menu["questions"][number - 1]["text"]


def answer_text(menu, number, selection):
    question_text(menu, number)
    answers = menu["questions"][number - 1]["answers"]
    need(integer(selection, 1, len(answers)), "choice")
    return f"{VERSION} A {tag(menu)} {number} {selection} " + answers[selection - 1]


def identify(text, options):
    matches = [i for i, item in enumerate(options, 1) if text == item]
    need(len(matches) == 1, "not-approved")
    return matches[0]


def permitted(menu, requested):
    total = len(menu["questions"])
    if requested is None:
        return list(range(1, total+1))
    need(type(requested) is list and 1 <= len(requested) <= total, "question-scope")
    need(all(integer(v, 1, total) for v in requested) and len(set(requested)) == len(requested),
         "question-scope")
    return sorted(requested)


def room(root, side, menu, identity, requested=None):
    need(side in HOMES and identity.home == HOMES[side])
    allowed = permitted(menu, requested)
    root.mkdir(mode=0o700)
    view = directory(root) / "assistant"
    view.mkdir(mode=0o700)
    at = now()
    info = dict(version=VERSION, role=side, id=secrets.token_hex(16), owner=identity.fingerprint,
                policy=tag(menu), allowed=allowed, created=at, expires=at + 900)
    deliver(view / "scope.json", info)
    return view, info


def active(view, expected):
    need(directory(view) == view and not os.path.lexists(view / "stop.json"), "stopped")
    need(not os.path.lexists(view / "terminal.json"), "stopped")
    need(not os.path.lexists(view / "cut.json"), "stopped")
    info = local(view / "scope.json")
    need(tag(info) == expected, "scope-changed")
    need(info["created"] <= now() < info["expires"], "expired")
    return info


def validate_choice(record, challenge, maximum):
    exact(record, "scope ticket number")
    need(record["ticket"] == challenge["ticket"] and record["scope"] == challenge["scope"], "wrong-turn")
    n = record["number"]
    need(integer(n, 1, maximum), "not-on-list")
    return n


def choose(view, expected, question, end):
    info = active(view, expected)
    menu = policy(local(view / "menu.json"))
    need(tag(menu) == info["policy"], "menu-changed")
    need((question == 0) == (info["role"] == "requester"))
    allowed = permitted(menu, info["allowed"])
    need(not question or question in allowed, "question-not-approved")
    total = len(menu["questions"]) if not question else len(menu["questions"][question - 1]["answers"])
    deadline = min(end, info["expires"])
    issued = now()
    need(issued + 2 < deadline, "expired")
    ticket = dict(scope=expected, ticket=secrets.token_hex(6), question=question,
                  issued=issued, expires=deadline)
    limit = time.monotonic() + max(0, deadline - time.time())
    deliver(view / "turn.json", ticket)
    while True:
        active(view, expected)
        need(time.monotonic() < limit and issued <= now() < deadline, "timed-out")
        if os.path.lexists(view / "choice.json"):
            result = validate_choice(local(view / "choice.json"), ticket, total)
            need(question or result in allowed, "question-not-approved")
            active(view, expected)
            need(time.monotonic() < limit and issued <= now() < deadline, "timed-out")
            deliver(view / "accepted.json", dict(scope=expected, question=question, number=result))
            return result
        time.sleep(0.12)


def respond(q):
    """Imported by the Messenger SDK's bounded child, without a signing key."""
    view, expected = Path(os.environ[FOLDER]), os.environ[PIN]
    info = active(view, expected)
    need(q.number == 1 and not q.history and info["role"] == "responder", "wrong-turn")
    menu = policy(local(view / "menu.json"))
    need(tag(menu) == info["policy"], "menu-changed")
    number = identify(q.text, (question_text(menu, i) for i in range(1, len(menu["questions"])+1)))
    selection = choose(view, expected, number, q.deadline - 2)
    active(view, expected)
    return answer_text(menu, number, selection)


def peer_card(card, info, expected_pin):
    need(type(card) is str and len(card) <= 216, "peer-card")
    parts = card.split(" ")
    need(len(parts) == 3 and parts[0] == "ALC1" and parts[2] == info["policy"], "wrong-menu")
    address = parts[1]
    pin = fingerprint(address)
    need(pin == expected_pin and pin != info["owner"], "fingerprint")
    remote = "summit" if info["role"] == "requester" else "link"
    need(address.startswith("al38:" + remote + ":"), "wrong-role")
    return address


def notify(step, **safe):
    print(json.dumps({"event": step, **safe}, ensure_ascii=True), flush=True)


def doctor(menu, requested):
    from importlib.metadata import version
    sdk = version("agentlink-messenger")
    need(sdk == "5.30.0b1", "check-sdk-version")
    approved = permitted(menu, requested)
    notify("ready", sdk=sdk, digest=tag(menu), questions=approved,
           answerCounts=[len(menu["questions"][i-1]["answers"]) for i in approved],
           network=False, identityCreated=False)


def export_receipts(root, output):
    """Verify an ended local record before exporting just two signed files."""
    parent = directory(root)
    view = directory(parent / "assistant")
    info = local(view / "scope.json")
    anchor = tag(info)
    terminal = local(view / "terminal.json")
    need(terminal == {"scope": anchor, "completed": True} and terminal["completed"] is True,
         "incomplete")
    grant = local(view / "granted.json")
    need(info["version"] == VERSION and grant["scope"] == anchor, "scope-changed")
    role = info["role"]
    need(role in HOMES, "role")
    proof = local(view / "proof.json", binary=True)
    close = local(view / "cut.json", binary=True)
    cut = verify_revocation(close)
    detail = {}
    if role == "requester":
        name = role
        result = verify_requester(proof)
        need(result.approved == len(result.reviews) == 1 and result.signatures == 7)
        origin, dest = result.requester, result.owner
        last = result.reviews[0].checked_at
    else:
        name = "owner"
        result = verify_conversation(proof)
        need(result.approved == result.confirmed == 1 and result.signatures == 10)
        origin, dest = result.owner, result.requester
        last = max(result.rounds[0].confirmed_at, parse(proof)["end"]["p"]["at"])
        detail["conversationCode"] = result.code
    need(info["owner"] == fingerprint(origin) == cut.address_fingerprint and
         grant["peer"] == fingerprint(dest) == cut.peer_fingerprint, "wrong-pair")
    need(cut.revision == 1 and cut.closed_revision == 2 and
         cut.signatures == 2 and cut.observed_at >= last, "withdrawal")
    outside = output.resolve()
    need(not outside.is_relative_to(parent), "choose-external-output")
    output.mkdir(mode=0o700)
    deliver(output / (name + ".json"), proof)
    deliver(output / (name + "-close.json"), close)
    notify("exported", files=2, role=role, signatures=result.signatures, cutSignatures=2,
           jointChecked=False, modelVerified=False, **detail)


def settle(stop, grant):
    # session.answers() and job.run() both re-read a peer-bound signed review.
    # Revoking on either side at the first local success can race that read.
    # No new turns, grant extension or retries here. A stop skips the wait.
    stop.wait(max(0, min(22, grant.until - now() - 1)))


def ask_one(peer, grant, view, expected, menu, stop, realtime):
    inv = peer.wait_invitation(expected_grant=grant, seconds=120, checks=16, realtime=realtime, stop=stop)
    need(inv and inv.turns == 1 and inv.turn == 1, "no-single-invitation")
    active(view, expected)
    number = choose(view, expected, 0, min(grant.until, inv.until-72, now()+145))
    need(number in active(view, expected)["allowed"], "question-not-approved")
    text = question_text(menu, number)
    session = peer.request_session(inv.session)
    active(view, expected)
    need(not stop.is_set() and peer.grant() == grant, "withdrawn")
    approved = session.authorize(inv, questions=(text,), expected_grant=grant,
                                 confirm_booking=inv.booking, until=min(grant.until, inv.until))
    active(view, expected)
    result = session.run(confirm_code=approved.code, realtime=realtime, checks=32, stop=stop)
    need(result.phase == "complete" and result.confirmed == 1, "unconfirmed")
    proof = session.export()
    parsed = verify_requester(proof)
    need(parsed.session == inv.session and parsed.approved == 1 and parsed.signatures == 7)
    deliver(view / "proof.json", proof)
    try:
        active(view, expected)
        values = session.answers(confirm_code=approved.code)
        active(view, expected)
        need(len(values) == 1)
        choices = menu["questions"][number - 1]["answers"]
        selected = identify(values[0], (answer_text(menu, number, i) for i in range(1, len(choices)+1)))
    finally:
        session.forget_text(confirm_code=approved.code)
    need(session.export() == proof)
    return number, selected


def answer_one(peer, grant, view, expected, menu, stop, realtime):
    job = peer.responder(key="choice-" + expected[:24])
    os.environ[FOLDER], os.environ[PIN] = str(view), expected
    try:
        state = job.run(Handler(respond, "agent-link-choice-v1", timeout=95),
                        expected_grant=grant, turns=1, seconds=300, realtime=realtime, stop=stop)
    finally:
        os.environ.pop(FOLDER, None)
        os.environ.pop(PIN, None)
    proof = job.export()
    need(state.confirmed == 1 and state.approved == 1 and verify_conversation(proof) == state)
    deliver(view / "proof.json", proof)
    notify("conversation", code=state.code)
    selected = local(view / "accepted.json")
    need(selected["scope"] == expected)
    answer_text(menu, selected["question"], selected["number"])
    return selected["question"], selected["number"]


def exchange(identity, address, pin, view, info, menu, *, realtime):
    expected = tag(info)
    stop = threading.Event()
    # No blocked stdin thread while Messenger spawns its Windows responder.
    end = time.monotonic() + max(0, info["expires"] - time.time())

    def monitor():
        while not stop.wait(0.15):
            try:
                active(view, expected)
                need(time.monotonic() < end)
            except Exception:
                stop.set()

    active(view, expected)
    need(tag(menu) == info["policy"] and identity.fingerprint == info["owner"])
    need(info["expires"] - now() >= 540, "pairing-timeout")
    deliver(view / "menu.json", menu)
    watcher = threading.Thread(target=monitor, daemon=True)
    watcher.start()
    try:
        with Messenger(identity, journal=view.parent / "journal.sqlite", timeout=18, query_retries=1) as api:
            peer = api.contact(address, expected_fingerprint=pin)
            before = peer.grant()
            need(before.rev == 0 and before.mask == 0, "not-new")
            active(view, expected)
            need(not stop.is_set())
            duration = min(510, info["expires"] - now() - 10)
            deliver(view / "opening.json", {"scope": expected, "until": now()+duration})
            grant = peer.allow(seconds=duration, expected_grant=before)
            try:
                need(grant.mask == 1 and grant.rev == 1)
                deliver(view / "granted.json", {"scope": expected, "peer": pin, "until": grant.until})
                notify("granted", until=grant.until)
                run = ask_one if info["role"] == "requester" else answer_one
                number, selected = run(peer, grant, view, expected, menu, stop, realtime)
                active(view, expected)
                need(not stop.is_set(), "stopped")
                deliver(view / "result.json", {"scope": expected, "question": number, "answer": selected})
                notify("confirmed", question=number, answer=selected)
                settle(stop, grant)
            finally:
                cut = peer.revoke_with_receipt(expected_grant=grant)
                proof = cut.to_bytes()
                checked = verify_revocation(proof)
                need(checked.address_fingerprint == identity.fingerprint and checked.peer_fingerprint == pin
                     and checked.revision == grant.rev and checked.closed_revision == grant.rev+1)
                deliver(view / "cut.json", proof)
                need(peer.grant().mask == 0)
                notify("revoked", revision=checked.closed_revision, signatures=checked.signatures)
    finally:
        stop.set()
        watcher.join(1)


def launch(root, role, menu, realtime, requested=None):
    identity = Identity(HOMES[role])
    view, info = room(root, role, menu, identity, requested)
    completed = False
    try:
        card_line = "ALC1 " + identity.address + " " + info["policy"]
        if sys.stdin.isatty() and sys.stdout.isatty():
            print("Send this public card to your peer. Do not share this folder.", flush=True)
            print(card_line, flush=True)
            print("Confirm your fingerprint in a separate trusted channel.", flush=True)
            print(identity.fingerprint, flush=True)
        else:
            notify("card", card=card_line, fingerprint=identity.fingerprint, expires=info["expires"])
        print("LOCAL MENU  " + json.dumps(menu["name"], ensure_ascii=False), flush=True)
        for n in info["allowed"]:
            item = menu["questions"][n-1]
            print(f"Q{n}  " + json.dumps(item, ensure_ascii=False), flush=True)
        print("Only the numbered questions above and their listed answers are approved.", flush=True)
        print("Paste the peer's public ALC1 card on one line.", flush=True)
        card = input().strip()
        print("Enter their full fingerprint from a separate trusted channel.", flush=True)
        pin = input().strip()
        address = peer_card(card, info, pin)
        print("Approve one text grant for this peer, one question and one listed reply. "
              "Your assistant may process the agreed menu. Type APPROVE ONCE to begin.", flush=True)
        need(input() == "APPROVE ONCE", "not-approved")
        exchange(identity, address, pin, view, info, menu, realtime=realtime)
        completed = True
    finally:
        deliver(view / "terminal.json", {"scope": tag(info), "completed": completed})
        notify("ended", completed=completed, withdrawalFile=os.path.lexists(view / "cut.json"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    start = sub.add_parser("open", help="Open a new one-turn foreground session")
    start.add_argument("role", choices=tuple(HOMES))
    start.add_argument("room", type=Path)
    start.add_argument("policy", type=Path)
    start.add_argument("--question", action="append", type=int, dest="allowed",
                       help="Allow this original question number. Repeat for a subset. Default: all.")
    start.add_argument("--poll", action="store_true", help="Use HTTPS checks instead of WebSocket hints")
    stop = sub.add_parser("stop", help="Request a stop in a foreground owner console")
    stop.add_argument("room", type=Path)
    test = sub.add_parser("doctor", help="Check the installed SDK and the local menu offline")
    test.add_argument("policy", type=Path)
    test.add_argument("--question", action="append", type=int, dest="allowed")
    save = sub.add_parser("export", help="Write a proof and a withdrawal to a new folder after success")
    save.add_argument("room", type=Path)
    save.add_argument("output", type=Path)
    args = parser.parse_args()
    if args.action == "doctor":
        return doctor(policy(local(args.policy, private=False)), args.allowed)
    if args.action == "export":
        return export_receipts(args.room, args.output)
    if args.action == "stop":
        view = directory(directory(args.room) / "assistant")
        info = local(view / "scope.json")
        if not os.path.lexists(view / "stop.json"):
            deliver(view / "stop.json", {"scope": tag(info)})
        notify("stop-requested", withdrawalFile=os.path.lexists(view / "cut.json"))
        return
    launch(args.room, args.role, policy(local(args.policy, private=False)), not args.poll, args.allowed)


if __name__ == "__main__":
    if os.name == "posix":
        os.umask(0o077)
    try:
        main()
    except (Exception, KeyboardInterrupt) as exc:
        reason = str(exc) if type(exc) is Halt else type(exc).__name__
        code = getattr(exc, "status", None)
        notify("stopped", reason=reason, **({"http": code} if integer(code, 100, 599) else {}))
        raise SystemExit(1) from None
