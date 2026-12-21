"""Three possible outcomes after the same first-read signal. Isolated relays only."""
from __future__ import annotations

from contextlib import closing
import json
import sqlite3
from pathlib import Path
import subprocess
import sys
import tempfile

from agentlink_messenger import Identity, Messenger, RelayError


def check(condition):
    if not condition:
        raise RuntimeError("Unexpected ordering in the isolated trial")


class LocalCounter:
    """A toy actuator. The effect is one local SQL row, inside the fence transaction."""

    def __init__(self, path):
        self.path = path
        with self._open() as db, db:
            db.executescript("""
                CREATE TABLE gate(epoch INTEGER NOT NULL);
                INSERT INTO gate VALUES(1);
                CREATE TABLE approvals(task TEXT PRIMARY KEY, epoch INTEGER NOT NULL);
                CREATE TABLE effects(task TEXT PRIMARY KEY);
                CREATE TABLE attempts(task TEXT, epoch INTEGER, applied INTEGER);
            """)
            db.executemany("INSERT INTO approvals VALUES(?, 1)", [(c,) for c in "ABC"])

    def _open(self):
        return closing(sqlite3.connect(self.path, timeout=5))

    def close_gate(self):
        with self._open() as db, db:
            check(db.execute("UPDATE gate SET epoch=2 WHERE epoch=1").rowcount == 1)

    def try_commit(self, task):
        # All reads affecting this write happen under the same SQLite writer
        # lock as the effect. We don't accept any caller-supplied permission.
        with self._open() as db, db:
            db.execute("BEGIN IMMEDIATE")
            epoch, = db.execute("SELECT epoch FROM gate").fetchone()
            applied = db.execute("""
                INSERT INTO effects(task)
                SELECT task FROM approvals CROSS JOIN gate
                WHERE task=? AND approvals.epoch=gate.epoch
                ON CONFLICT(task) DO NOTHING
            """, (task,)).rowcount
            db.execute("INSERT INTO attempts VALUES(?,?,?)", (task, epoch, applied))
        return epoch, bool(applied)

    def attempts_since_close(self):
        with self._open() as db:
            return db.execute("""
                SELECT COUNT(*), COALESCE(SUM(applied),0) FROM attempts WHERE epoch >= 2
            """).fetchone()

    def effects(self):
        with self._open() as db:
            return [row[0] for row in db.execute("SELECT task FROM effects ORDER BY task")]


def examine():
    # Only use fresh, local fixture pins passed by the parent. Do not use
    # arbitrary pin lists for real-world checks.
    from agentlink_messenger.acceptance import _handoff
    bundle = json.load(sys.stdin)
    pins = {k: tuple(v) for k, v in bundle["pins"].items()}
    result = []
    for out, incoming, reference in bundle["held"]:
        match = _handoff(out.encode(), incoming.encode(), reference, pins)
        result.append([match.id, match.signatures, match.execution_confirmed])
    print(json.dumps({"mode": "injected fixture pins only", "pairs": result}))


def example():
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tests"))
    from test_interop import Fixture
    lab = Fixture()
    log = []

    def record(event, **fields):
        log.append(dict(seq=len(log) + 1, event=event, **fields))

    try:
        with tempfile.TemporaryDirectory() as tmp:
            keys = [Identity(name, _pins=lab.pins) for name in ("cedar", "pine")]

            def side(i):
                return Messenger(keys[i], journal=Path(tmp) / (str(i) + ".sqlite"), _test=(lab.pins, lab))

            with side(0) as left, side(1) as right:
                receive = left.contact(right.address, expected_fingerprint=right.fingerprint)
                send = right.contact(left.address, expected_fingerprint=left.fingerprint)
                target = receive.allow(seconds=600)
                origin = send.allow(seconds=600)
                inbox = receive.mailbox(expected_grant=target)
                record("message_grants", sender=origin.rev, recipient=target.rev)

                actuator = LocalCounter(Path(tmp) / "local-counter.sqlite")
                record("local_approval", tasks="ABC", epoch=1)

                def commit(label):
                    epoch, applied = actuator.try_commit(label)
                    record("counter_increment" if applied else "commit_refused", task=label, epoch=epoch)
                    return applied

                ids = [send.send("probe " + k, key="case-" + k, expected_grant=origin).id for k in "ABC"]
                record("dispatch", tasks="ABC", epoch=1)
                items = inbox.sync(store_and_ack=True)
                check(len(items) == 3 and {x.id for x in items} == set(ids))
                check(all(x.client_read and x.state == "ready" for x in items))
                held = []
                for mid in ids:
                    status, receipt = send.status(mid), inbox.acceptance(mid)
                    check(status.state == "read")
                    held.append([status.to_bytes().decode(), receipt.to_bytes().decode(), status.code])
                record("first_read_records_buffered", tasks="ABC", count=len(held))
                a, b = [inbox.take(mid) for mid in ids[:2]]
                check(a.message.value == "probe A" and b.message.value == "probe B")
                record("delivered_to_application", tasks="AB")
                check(commit("A"))
                a.finish()
                actuator.close_gate()
                record("local_fence_closed", epoch=2)
                send.revoke(revision=origin.rev)
                closed = send.grant()
                check(closed.rev == origin.rev + 1 and closed.mask == closed.until == 0)
                record("sender_revocation_observed", revision=closed.rev)

                before = lab.actions.copy()
                result = subprocess.run(
                    [sys.executable, *(["-I"] if sys.flags.isolated else []), "-B",
                     str(Path(__file__).resolve()), "--check-held"],
                    input=json.dumps({"pins":lab.pins, "held":held}), capture_output=True,
                    check=True, timeout=12, text=True, encoding="utf-8")
                check(json.loads(result.stdout)["pairs"] == [[mid, 8, False] for mid in ids])
                check(before == lab.actions)
                record("late_evidence_verified", tasks="ABC", signatures_per_pair=8,
                       independent_process=True, execution_proved=False)
                check(b.message.value == "probe B")
                record("released_value_still_in_memory", task="B")
                check(not commit("B"))
                b.finish()
                check(before == lab.actions)
                record("lease_closed_locally", task="B", counter=len(actuator.effects()))

                def blocked(phase):
                    try:
                        inbox.take(ids[2])
                    except RelayError as exc:
                        check(exc.status == 403)
                        record("release_refused", task="C", phase=phase, status=403)
                    else:
                        raise RuntimeError("Old record became usable")

                blocked("revoked")
                newer = send.allow(seconds=600, expected_grant=closed)
                check(newer.rev > closed.rev and newer.mask == origin.mask)
                record("distinct_message_grant", revision=newer.rev)
                blocked("regranted")
                check(not commit("A") and not commit("B") and not commit("C"))
                effects = actuator.effects()
                check(effects == ["A"] and lab.actions.count("read") == lab.actions.count("send") == 3)
                send.revoke(revision=newer.rev)
                receive.revoke(revision=target.rev)
                attempts, applied = actuator.attempts_since_close()
                check((attempts, applied) == (4, 0))
                record("closed", effects=effects, signals=len(held), attempts_after_fence=attempts,
                       after_fence=applied)
        return dict(mode="offline fixture", a2a_transport=False, real_actuator=False,
                    synthetic_counter=True, events=log)
    finally:
        lab.close()


if __name__ == "__main__":
    if sys.argv[1:] == ["--check-held"]:
        examine()
    elif not sys.argv[1:]:
        print(json.dumps(example(), indent=2))
    else:
        raise SystemExit("Usage: python try_late_receipt.py")
