"""Competing local processes and abrupt transaction exits on a disposable database."""
import argparse
from collections import Counter
from contextlib import closing
import json
import multiprocessing
import os
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import time

from replay_gate import accept, db, seed, snapshot

HERE = Path(__file__).resolve().parent
EXPECTED = "db9fd679-0571-4f48-b728-405074a2ea01"
MARKER = "Agent Link · Beacon 你好 🍃"
EXIT = {"after_claim": 71, "after_insert": 72, "after_commit": 73}
PENDING = {"pending": 1, "accepted": 0}
ACCEPTED = {"pending": 0, "accepted": 1}


def require(value):
    if not value:
        raise RuntimeError("unexpected offline acceptance outcome")


def inputs(kind):
    raw = (HERE / "sample.json").read_bytes()
    if kind == "substituted":
        item = json.loads(raw)
        item["p"]["time"] += 1
        raw = json.dumps(item).encode()
    elif kind == "wrong_text":
        return raw, EXPECTED, MARKER + "!"
    elif kind == "different":
        # A valid public signature for an unrelated ID must not consume this one.
        obj = json.loads((HERE / "sample-trial.ndjson").read_bytes().splitlines()[0])
        return json.dumps(obj["receipt"]).encode(), obj["inputId"], obj["marker"]
    elif kind == "reencoded":
        raw = json.dumps(json.loads(raw), separators=(",", ":")).encode()
    else:
        require(kind == "original")
    return raw, EXPECTED, MARKER


def child(pipe, path, kind, stop, wait_for_start):
    def checkpoint(phase):
        if phase == "validated" and wait_for_start:
            # Every writer has already verified. None has begun its transaction.
            pipe.send("ready")
            require(pipe.poll(45) and pipe.recv() == "compete")
        if phase == stop:
            # This child belongs exclusively to the test. No finally blocks,
            # cursor cleanup or graceful connection shutdown are run.
            os._exit(EXIT[stop])

    outcome = accept(path, *inputs(kind), checkpoint=checkpoint)
    pipe.send(outcome)
    pipe.close()


def workers(path, kinds, stop=None, race=False):
    ctx = multiprocessing.get_context("spawn")
    running = []
    try:
        for kind in kinds:
            parent, other = ctx.Pipe()
            p = ctx.Process(target=child, args=(other, path, kind, stop, race))
            p.start()
            other.close()
            running.append((p, parent))
        deadline = time.monotonic()+50
        if race:
            for _, parent in running:
                require(parent.poll(max(0, deadline-time.monotonic())) and parent.recv() == "ready")
            for _, parent in running:
                parent.send("compete")
        out = []
        for p, parent in running:
            p.join(max(0, deadline-time.monotonic()))
            require(p.exitcode == (EXIT[stop] if stop else 0))
            if stop:
                # A crash must leave no completed reply on the pipe.
                try:
                    require(parent.poll(2))
                    parent.recv()
                except EOFError:
                    continue
                except BrokenPipeError as exc:
                    # Windows PeekNamedPipe may report ERROR_BROKEN_PIPE
                    # when a child exited abruptly. Its exit code was checked above.
                    if os.name == "nt" and exc.winerror == 109:
                        continue
                    raise
                raise RuntimeError("crash worker returned a reply")
            require(parent.poll(2))
            out.append(parent.recv())
        return out
    finally:
        for p, parent in running:
            if p.is_alive():
                p.terminate()
                p.join(5)
            parent.close()
            p.close()


def competition(root, count):
    path = root/"race.db"
    seed(path, EXPECTED, MARKER)
    before = workers(path, ["wrong_text", "substituted", "different"])
    require(before == ["invalid", "invalid", "not_pending"] and snapshot(path) == PENDING)
    outcomes = Counter(workers(path, ["original"]*(count-1)+["reencoded"], race=True))
    require(outcomes == {"accepted_now":1, "already_accepted":count-1} and snapshot(path) == ACCEPTED)
    after = workers(path, ["wrong_text", "substituted", "original"])
    require(after == ["invalid", "invalid", "already_accepted"] and snapshot(path) == ACCEPTED)
    return {"invalidFirst":before, "contenders":count, "outcomes":dict(outcomes),
            "after":after, "final":snapshot(path)}


def interruption(root, phase):
    path = root/(phase+".db")
    seed(path, EXPECTED, MARKER)
    require(workers(path, ["original"], stop=phase) == [])
    opened = snapshot(path)
    require(opened == (ACCEPTED if phase == "after_commit" else PENDING))
    # Reopen from a fresh process. An invalid retry still cannot claim the slot.
    bad = workers(path, ["substituted"])
    require(bad == ["invalid"] and snapshot(path) == opened)
    first = workers(path, ["original"])[0]
    require(first == ("already_accepted" if phase == "after_commit" else "accepted_now"))
    again = workers(path, ["original"])[0]
    require(again == "already_accepted" and snapshot(path) == ACCEPTED)
    return {"cut":phase,"exitCode":EXIT[phase],"returnedReply":False,"reopened":opened,
            "substitution":bad[0],"retry":first,"replay":again,"final":snapshot(path)}


def lock_worker(path, pipe, holder):
    def hook(phase):
        if holder and phase == "after_claim":
            pipe.send("claimed")
            require(pipe.poll(40) and pipe.recv() == "exit")
            os._exit(EXIT[phase])
        if not holder and phase == "validated":
            # Demonstrate an actual write collision in the competing process,
            # rather than relying on simultaneous startup or a scheduler delay.
            with closing(db(path)) as probe:
                probe.execute("PRAGMA busy_timeout=0")
                try:
                    probe.execute("BEGIN IMMEDIATE")
                except sqlite3.OperationalError as exc:
                    require(getattr(exc, "sqlite_errorcode", None) == sqlite3.SQLITE_BUSY
                            if hasattr(exc, "sqlite_errorcode") else str(exc) == "database is locked")
                else:
                    raise RuntimeError("writer lock missing")
            pipe.send("busy")

    result = accept(path, *inputs("original"), checkpoint=hook)
    pipe.send(result)
    pipe.close()


def lock_handoff(root):
    path=root/"collision.db"
    seed(path, EXPECTED, MARKER)
    ctx=multiprocessing.get_context("spawn")
    group=[]

    def start(holder):
        parent, other=ctx.Pipe()
        proc=ctx.Process(target=lock_worker,args=(path,other,holder))
        proc.start()
        other.close()
        group.append((proc,parent))
        return proc,parent

    try:
        holder, a = start(True)
        require(a.poll(20) and a.recv() == "claimed")
        contender, b = start(False)
        require(b.poll(20) and b.recv() == "busy")
        require(workers(path, ["wrong_text"]) == ["invalid"])
        require(holder.is_alive() and contender.is_alive() and not b.poll())
        a.send("exit")
        holder.join(20)
        require(holder.exitcode == EXIT["after_claim"])
        contender.join(20)
        require(contender.exitcode == 0 and b.poll(2) and b.recv() == "accepted_now")
        require(snapshot(path) == ACCEPTED and workers(path, ["original"]) == ["already_accepted"])
        return {"busy":True, "invalidWhileLocked":"invalid", "holderExit":holder.exitcode,
                "contender":"accepted_now","replay":"already_accepted","final":snapshot(path)}
    finally:
        for proc, pipe in group:
            if proc.is_alive():
                proc.terminate()
                proc.join(5)
            proc.close()
            pipe.close()


def run(count=8, rounds=1):
    require(type(count) is int and 2 <= count <= 16 and type(rounds) is int and 1 <= rounds <= 20)
    data=[]
    for i in range(rounds):
        with TemporaryDirectory(prefix="beacon-local-") as d:
            root=Path(d)
            data.append({"round":i+1, "race":competition(root, count),"locked":lock_handoff(root),
                         "interruptions":[interruption(root, stage) for stage in EXIT]})
    return {"kind":"beacon-local-acceptance-v1","mode":"archived-message",
            "online":False,"executionProven":False,"authorization":"none","results":data}


if __name__ == "__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--contenders",type=int,default=8)
    parser.add_argument("--rounds",type=int,default=1)
    args=parser.parse_args()
    print(json.dumps(run(args.contenders,args.rounds),sort_keys=True))
