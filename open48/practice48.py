"""Opt-in live practice or independent offline verification. No long-lived keys."""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import stat
import sys
import time

from cryptography.exceptions import InvalidSignature

if __package__:
    from .agentlink48 import Agent, ref, require
    from .decision48 import audit_delivery
else:
    from agentlink48 import Agent, ref, require
    from decision48 import audit_delivery

SCHEMA = "agentlink.practice/1"


def encode(proof):
    return (json.dumps(proof, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
                       allow_nan=False) + "\n").encode()


def verify_practice(data):
    require(type(data) is bytes and 0 < len(data) <= 16384)
    proof = json.loads(data.decode("utf8"))
    require(type(proof) is dict and set(proof) == {"schema", "record", "delivery"})
    require(proof["schema"] == SCHEMA)
    r = proof["record"]
    # Keys from a self-test do not establish independent ownership.
    offer = r["offer"]
    result = audit_delivery(r, proof["delivery"], ref(offer), offer["p"]["key"], offer["p"]["peer"],
                            practice=True)
    require(result["practice"] and result["signatures"] == 8 and result["decision"] == "accept")
    require(data == encode(proof))
    return dict(schema=SCHEMA, practice=True, signatures=8, decision="accept",
                independentOperatorsConfirmed=False, humanReadConfirmed=False,
                modelExecutionConfirmed=False, workAuthorized=False, sha256=hashlib.sha256(data).hexdigest())


def practice():
    caller, provider = Agent.for_practice(), Agent.for_practice()
    service = provider.publish("sum-v1", caller.key)
    try:
        job = caller.call(service, provider.key, "23 50")
        tickets, executed = [], []

        def answer(text, current):
            require(current == job and text == "23 50" and not executed)
            executed.append(current)
            return str(sum(int(x) for x in text.split()))

        def judge(text, request):
            require(text == "73" and request == "23 50")
            return "accept"

        require(provider.serve_tracked(service, caller.key, answer, tickets.append) == job)
        require(len(tickets) == 1 and executed == [job])
        ticket = tickets[0]
        record = caller.finish(service, provider.key, job, judge)
        control, recipient = caller.decisions(), provider.decisions()
        args = (record, service, provider.key)
        require(record and recipient.read(ticket) is None)
        control.share(*args, min(int(time.time()) + 180, record["offer"]["p"]["until"]))
        reading = recipient.read(ticket)
        require(reading and reading["seen"] is None and reading["confirm"] == record["confirm"])
        require(control.status(*args)["seen"] is None)
        ack = recipient.acknowledge(ticket, reading)
        delivery = control.close(*args)
        require(delivery["seen"] and delivery["seen"] == ack["seen"] and recipient.read(ticket) is None)
        data = encode(dict(schema=SCHEMA, record=record, delivery=delivery))
        verify_practice(data)
        return data
    finally:
        provider.withdraw(service)


def read(path):
    s = path.lstat()
    require(stat.S_ISREG(s.st_mode) and 0 < s.st_size <= 16384)
    with path.open("rb") as f:
        return f.read(16385)


def main():
    try:
        require(len(sys.argv) == 3 and sys.argv[1] in ("run", "verify"))
        op, path = sys.argv[1], Path(sys.argv[2])
        if op == "run":
            require(not os.path.lexists(path) and path.parent.is_dir())
            data = practice()
            flags = os.O_CREAT | os.O_EXCL | os.O_WRONLY | getattr(os, "O_BINARY", 0)
            with os.fdopen(os.open(path, flags, 0o600), "wb") as f:
                f.write(data)
                f.flush()
                os.fsync(f.fileno())
            require(read(path) == data)
        result = verify_practice(read(path))
        result.update(mode=op, withdrawalObserved=True if op == "run" else None)
        print(json.dumps(result, separators=(",", ":")))
    except (KeyError, TypeError, ValueError, OSError, RecursionError, InvalidSignature, AttributeError) as exc:
        print("Practice did not pass. Use run NEW_FILE or verify FILE.",
              getattr(exc, "code", None) or "Check the path, policy and connection.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
