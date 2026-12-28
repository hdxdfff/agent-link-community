"""Compare an already reviewed appointment with a selected closed Choice history.

Run with the verified Choice 1.4.1 Python environment and -IB. All inputs at
the prompts are private. No network, work request, directory lookup or grant.
"""
from __future__ import annotations

from contextlib import contextmanager
from dataclasses import dataclass
import getpass
import hmac
import os
from pathlib import Path
import sqlite3
import sys
import time
import warnings

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path[:0] = [str(HERE), str(ROOT / "first52" / "choice"), str(ROOT / "pilot" / "check")]
try:
    import agent_link_pair as choice
    import evidence as e
    from agentlink_messenger._wire import digest, dumps, require
except ImportError:
    raise SystemExit("Use the verified Choice 1.4.1 environment with the complete comparison kit.") from None


@contextmanager
def trial_lock(folder):
    """Use the existing meeting mutex. Never initialize, replace or repair a trial."""
    root = choice.directory(folder)
    choice.directory(root.parent)
    lock = root / ".lock.sqlite"
    stat = choice.protected(lock)
    conn = sqlite3.connect(lock.as_uri()+"?mode=rw", uri=True, isolation_level=None, timeout=0)
    try:
        conn.execute("PRAGMA trusted_schema=OFF")
        conn.execute("BEGIN EXCLUSIVE")
        require(os.path.samestat(stat, choice.protected(lock)))
        yield root
    finally:
        conn.close()


@dataclass(frozen=True, repr=False)
class Progress:
    first: str | None
    reply: str | None
    until: int
    stopped: bool

    @property
    def signatures(self):
        return 4 if self.reply else 2 if self.first else 0


def progress(root, s, now):
    def read(name):
        if not os.path.lexists(root / name):
            return None
        value = e.document(root, name, 1024)
        require(type(value) is dict)
        return value
    start, both, stop = read(e.FIRST), read(e.PAIR), read(e.STOP)
    first = reply = None
    until = s.expires
    if start is not None:
        e.exact(start, "format first")
        require(s.trial.local == "A" and start["format"] == e.FORMAT)
        first = start["first"]
        until = min(until, e.check_line(s, first, None, now) + e.REPLY)
    if both is not None:
        e.exact(both, "format first reply")
        require(both["format"] == e.FORMAT and (s.trial.local == "B" or first == both["first"]))
        first, reply = both["first"], both["reply"]
        until = min(until, e.check_line(s, first, None, now) + e.REPLY)
        e.check_line(s, reply, first, now)
    if stop is not None:
        require(both is None and stop == dict(format=e.FORMAT, trial=s.trial.trial, stopped=True)
                and stop["stopped"] is True)
    return Progress(first, reply, until, stop is not None)


def summary(s, state, now):
    phase = ("both-signed" if state.reply else "stopped" if state.stopped else
             "window-closed" if now >= state.until else "started" if state.first else "ready")
    r = s.revisions
    return dict(phase=phase, side=s.trial.local, hostRole=s.host_role, sessions=len(r),
                sameContactKeys=True, adjacentGrants=all(
                    all(q == p+2 for p, q in zip(a, b)) for a, b in zip(r, r[1:])),
                sameNamespace=s.trial.same_namespace, trialSignatures=17, operatorReviews=2,
                comparisonSignatures=state.signatures, historical=True,
                workAuthorized=False, publicationAuthorized=False, directoryEnrollment=False,
                independentOperatorsVerified=False, humanReviewVerified=False, modelVerified=False,
                currentGrantChecked=False, modelCalls=0, networkRequests=0)


def hidden(label):
    require(sys.stdin.isatty() and sys.stderr.isatty())
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        return getpass.getpass(label + " (hidden) ")


def private_line(value):
    require(sys.stdout.isatty() and sys.stderr.isatty())
    print(value, flush=True)


def confirm(action, s):
    if action == "stop":
        text = "STOP HERE"
        print("Stop on this computer only. Tell your partner separately. Sent lines cannot be recalled.")
    else:
        other = hidden("Comparison from the other operator, 64 lowercase hex")
        require(digest(other) and hmac.compare_digest(other, s.binding))
        text = "SIGN HISTORY"
        print("Comparison matches. Check the two operators and saved Agent fingerprints in order.")
        for name, fingerprint in zip(s.trial.names, s.fingerprints):
            private_line(name + "  " + fingerprint)
        if s.trial.same_namespace:
            print("Same Workers namespace. Project test only.")
        print("Sign this private historical comparison with this Agent and this operator.")
        print("The partner can retain the link. No publication, permission or inference follows.")
    return input("Type " + text + " to confirm, or press Enter to decline. ") == text


def present(s, state):
    private_line("A (host) " + s.trial.names[0] + "  " + s.host_role)
    private_line("B (visitor) " + s.trial.names[1] + "  " +
                 ("responder" if s.host_role == "requester" else "requester"))
    private_line("Check the saved Agent fingerprints for A and B in order.")
    for value in s.fingerprints:
        private_line(value)
    private_line("Grants " + str(s.revisions) + "  (responder, requester)")
    if s.trial.same_namespace:
        private_line("Same Workers namespace. Project test only.")
    private_line("Private comparison. Verify all 64 characters on a separate trusted channel.")
    private_line(s.binding)
    private_line("Signing and sharing deadline (UTC) " +
                 time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime(state.until)))


def run(action, root, code, identity, selected, *, read=hidden, consent=confirm, show=private_line,
        clock=lambda: int(time.time())):
    s = selected()
    state = progress(root, s, clock())
    a = s.trial.local == "A"
    if action == "status":
        return summary(s, state, clock())
    require(not state.stopped)
    if action == "inspect":
        present(s, state)
        return summary(s, state, clock())
    if action == "show":
        line = state.first if a else state.reply
        require(line is not None and clock() < state.until)
        show(line)
        return summary(s, state, clock())
    require(action in ("start", "reply", "finish", "stop"))
    if action == "finish":
        require(a and state.first)
        incoming = read("Line B from the visitor")
        e.check_line(s, incoming, state.first, clock())
        if state.reply:
            require(incoming == state.reply)
            return summary(s, state, clock())
    else:
        require(not state.reply)
        if action != "stop":
            require(not state.first and a == (action == "start"))
            require(s.earliest <= clock() < state.until)
            if not a:
                incoming = read("Line A from the host")
                at = e.check_line(s, incoming, None, clock())
                require(at <= clock() < at + e.REPLY)
            print("Host A is the " + s.host_role + ". Selected sessions " + str(len(s.revisions)) + ".")
        if not consent(action, s):
            return dict(summary(s, state, clock()), declined=True)

    def fresh():
        require(s == selected() and progress(root, s, clock()) == state)
    fresh()
    if action == "stop":
        choice.deliver(root / e.STOP, dict(format=e.FORMAT, trial=s.trial.trial, stopped=True))
    else:
        if action in ("start", "reply"):
            own = e.sign(root, s, code, identity, None if a else incoming, clock())
            fresh()
            require(clock() < state.until)
        if action == "start":
            choice.deliver(root / e.FIRST, dict(format=e.FORMAT, first=own))
        else:
            first, reply = (state.first, incoming) if a else (incoming, own)
            e.check_line(s, reply, first, clock())
            choice.deliver(root / e.PAIR, dict(format=e.FORMAT, first=first, reply=reply))
    result = progress(root, s, clock())
    if action == "stop":
        require(result.stopped)
    elif action == "start":
        require(result.first == own and not result.stopped)
    else:
        require((result.first, result.reply) == (first, reply))
    return summary(s, result, clock())


USAGE = """Compare a signed appointment with two or more closed sessions with the same partner.
python -IB pilot/continuity/check.py ACTION OPERATOR/ROUND PROFILE ROOM1 ROOM2 [ROOM3 ...]
  inspect    Compare the roles, fingerprints and private code in a trusted terminal.
  status     Return counts only. No operator signing key is opened.
  start      Host A decides whether to sign. Use show to retrieve the saved line.
  reply      Visitor B checks A and decides. Use show to retrieve the reply.
  show       Print only your saved line before expiry. Keep the terminal private.
  finish     A checks B and records both lines. No signature is created.
  stop       Decline further comparison on this machine before completion.
Read the guide before signing. Never supply a code, key, line or password as an argument."""


def main(argv):
    if not argv or argv == ["--help"]:
        print(USAGE)
        return
    if not (5 <= len(argv) <= 19 and argv[0] in ("inspect", "status", "show", "start", "reply", "finish", "stop")
            and all(v and not v.startswith("-") for v in argv[1:])):
        raise SystemExit("Check the command with --help. Use only the local folder names.")
    action, trial, profile, *rooms = argv
    require(sys.stdin.isatty() and sys.stdout.isatty() and sys.stderr.isatty())
    choice.require_version()
    code = hidden("Original 64-character operator appointment code")
    with trial_lock(Path(trial)) as root:
        e.appointment(root, code, int(time.time()))
        with choice.profile_lock(Path(profile)) as base:
            identity = choice.unlock(base, choice.passphrase())

            def selected():
                trial = e.appointment(root, code, int(time.time()))
                return e.selection(trial, base, identity, choice.partner(base, identity),
                                   [Path(name) for name in rooms], int(time.time()))
            out = run(action, root, code, identity, selected)
    if action != "show":
        print(dumps(out).decode("utf-8"))


if __name__ == "__main__":
    try:
        require(sys.flags.isolated and sys.dont_write_bytecode)
        main(sys.argv[1:])
    except (KeyboardInterrupt, Exception):
        sys.exit("Unconfirmed. Check the local folders, scope, input, clock and saved status. No automatic retry.")
