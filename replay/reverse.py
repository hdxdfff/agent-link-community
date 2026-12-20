"""One approved MARC return pass. No HTTP client, DNS lookup, key files or model."""
import base64
import hashlib
import os
import re
import sqlite3
import time
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

if __package__:
    from .verify_signed import FIXTURE, ORDER, canonical, check_prefix, parse, raw, require
else:
    from verify_signed import FIXTURE, ORDER, canonical, check_prefix, parse, raw, require

PATH = "/v1/deliver"
PREFIX = b"AgentLink/Mesh/3.8\n"
NAME = "late-retrieval-replay"


def b64(data):
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def public(key):
    return b64(key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw))


def sha(data):
    return hashlib.sha256(data).hexdigest()


def packet(key, fields):
    return canonical({"p": fields, "sig": b64(key.sign(PREFIX + canonical(fields)))})


def step_bytes(run, i, obj):
    return f"AgentLink/MARC/v1\n{run}\n{i}\n{sha(canonical(obj))}".encode()


@dataclass(frozen=True)
class Window:
    """Construct independently from the agreement. Never take routing from received data."""
    origin: str
    sender: str
    receiver: str
    start: int
    until: int

    def __post_init__(self):
        require(type(self.origin) is str and len(self.origin) <= 261 and self.origin.startswith("https://"))
        labels = self.origin[8:].split(".")
        require(len(labels) >= 2 and re.fullmatch("[a-z]{2,63}", labels[-1]))
        require(all(re.fullmatch("[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", x) for x in labels))
        require(type(self.start) is int and type(self.until) is int)
        require(0 < self.start < self.until < 2**53 and self.until - self.start <= 3600)
        require(raw(self.sender) != raw(self.receiver))

    def terms(self):
        return dict(kind="replay.window", test=NAME, fixture=FIXTURE, key=self.receiver,
                    sender=self.sender, origin=self.origin, method="POST", path=PATH,
                    start=self.start, until=self.until, count=4, retries=0)

    @property
    def run(self):
        return sha(b"AgentLink/MARC/window/1\n" + canonical(self.terms()))[:32]

    def verify(self, signed):
        require(type(signed) is bytes and len(signed) <= 2048)
        grant = parse(signed.decode())
        require(type(grant) is dict and set(grant) == {"p", "sig"} and canonical(grant) == signed)
        require(canonical(grant["p"]) == canonical({**self.terms(), "run": self.run}))
        Ed25519PublicKey.from_public_bytes(raw(self.receiver)).verify(
            raw(grant["sig"], 64), PREFIX + canonical(grant["p"]))

    def active(self, at):
        require(type(at) is int and self.start <= at < self.until)


def objects(fixture):
    require(type(fixture) is bytes and sha(fixture) == FIXTURE)
    doc = parse(fixture.decode())
    require(doc["task"]["marc_disclosure"] is None)
    return doc["objects"]


def verify_history(window, fixture, receipts):
    """One receiver signature for every prefix. A lone final signature is a different claim."""
    require(1 <= len(receipts) <= 4)
    prior = []
    for i, receipt in enumerate(receipts, 1):
        result = check_prefix(receipt, fixture, window.run, window.sender,
                              receiver=window.receiver, step=i)
        message = parse(receipt.decode())
        require(canonical(message) == receipt)
        for field in ("summary", "records"):
            text = message["p"][field]
            require(canonical(parse(text)).decode() == text)
        rows = parse(message["p"]["records"])
        require(canonical(rows[:-1]) == canonical(prior))
        window.active(rows[-1]["at"])
        prior = rows
    return {**result, "complete": len(prior) == 4, "receiverSignatures": len(prior)}


class Journal:
    """One fresh local SQLite file per role and agreement. Never stores a private key."""
    def __init__(self, path, role, window, *, create=False):
        require(role in ("send", "receive") and isinstance(window, Window))
        self.path, self.window, self.role = Path(path).absolute(), window, role
        if create:
            os.close(os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600))
        require(not self.path.is_symlink() and self.path.is_file())
        with self.transaction(create=create):
            pass

    @contextmanager
    def transaction(self, *, create=False):
        db = sqlite3.connect(self.path.as_uri() + "?mode=rw", timeout=3, uri=True, isolation_level=None)
        try:
            db.execute("PRAGMA synchronous=FULL")
            db.execute("BEGIN IMMEDIATE")
            if create:
                db.execute("CREATE TABLE scope(role TEXT,run TEXT,stopped INTEGER,enabled INTEGER)")
                db.execute("INSERT INTO scope VALUES (?,?,0,0)", (self.role, self.window.run))
                db.execute("CREATE TABLE log(step INTEGER PRIMARY KEY,receipt BLOB)")
                db.execute("CREATE TABLE associations(id TEXT PRIMARY KEY,digest TEXT)")
            role, run, stopped = db.execute("SELECT role,run,stopped FROM scope").fetchone()
            require(role == self.role and run == self.window.run)
            yield db, bool(stopped)
            db.commit()
        finally:
            db.close()  # uncommitted writes roll back on exception

    def stop(self):
        with self.transaction() as (db, _):
            db.execute("UPDATE scope SET stopped=1")

    def read(self):
        with self.transaction() as (db, stopped):
            rows = db.execute("SELECT receipt FROM log ORDER BY step").fetchall()
            return dict(stopped=stopped, attempted=len(rows), pending=any(x[0] is None for x in rows),
                        receipts=[bytes(x[0]) for x in rows if x[0] is not None])


class Receiver:
    def __init__(self, journal, fixture, key):
        self.window, self.log = journal.window, journal
        require(journal.role == "receive" and public(key) == self.window.receiver)
        self.key, self.fixture, self.objects = key, fixture, objects(fixture)
        self.witness = Ed25519PublicKey.from_public_bytes(raw(self.window.sender))

    def approval(self):
        with self.log.transaction() as (db, stopped):
            require(not stopped and int(time.time()) < self.window.until)
            require(db.execute("SELECT count(*) FROM log").fetchone()[0] == 0)
            db.execute("UPDATE scope SET enabled=1")
            return packet(self.key, {**self.window.terms(), "run": self.window.run})

    def accept(self, body):
        require(type(body) is bytes and 0 < len(body) <= 2048)
        v = parse(body.decode("utf-8"))
        require(type(v) is dict and set(v) == {"run", "step", "object", "sender", "signature"})
        require(v["sender"] == self.window.sender and v["run"] == self.window.run)
        i = v["step"]
        require(type(i) is int and 1 <= i <= 4)
        obj = self.objects[ORDER[i-1]]
        require(canonical(v["object"]) == canonical(obj))
        self.witness.verify(raw(v["signature"], 64), step_bytes(self.window.run, i, obj))
        with self.log.transaction() as (db, stopped):
            require(not stopped and db.execute("SELECT enabled FROM scope").fetchone()[0] == 1)
            now = int(time.time())
            self.window.active(now)
            past = [bytes(x[0]) for x in db.execute("SELECT receipt FROM log ORDER BY step")]
            require(len(past) + 1 == i)
            rows = parse(parse(past[-1].decode())["p"]["records"]) if past else []
            dig = sha(canonical(obj))
            inserted = db.execute("INSERT OR IGNORE INTO associations VALUES (?,?)", (obj["id"], dig)).rowcount
            state = dict(db.execute("SELECT id,digest FROM associations"))
            require(state[obj["id"]] == dig)
            rows.append(dict(step=i, id=obj["id"], digest=dig, at=now, signature=v["signature"],
                             result="inserted" if inserted else "duplicate"))
            summary = dict(logical=len(state), deliveries=len(rows), taskDisclosure=None,
                           retrieve=int(self.objects[1]["id"] in state),
                           answerUnchanged=i >= 3 and state.get(self.objects[2]["id"]) == rows[2]["digest"])
            p = dict(kind="replay", key=self.window.receiver, run=self.window.run, sender=self.window.sender,
                     fixture=FIXTURE, test=NAME, step=i, at=now, records=canonical(rows).decode(),
                     summary=canonical(summary).decode())
            receipt = packet(self.key, p)
            verify_history(self.window, self.fixture, [*past, receipt])
            db.execute("INSERT INTO log VALUES (?,?)", (i, receipt))
            return receipt

    def __call__(self, environ, start_response):
        """WSGI endpoint for a dedicated HTTPS deployment. No GET, discovery or proof URL."""
        try:
            require(environ["HTTP_HOST"] == self.window.origin[8:])
            require(environ["REQUEST_METHOD"] == "POST" and environ["PATH_INFO"] == PATH)
            require(not environ.get("QUERY_STRING") and not environ.get("HTTP_TRANSFER_ENCODING"))
            require(not any(environ.get(k) for k in ("HTTP_AUTHORIZATION", "HTTP_COOKIE", "HTTP_CONTENT_ENCODING")))
            require(type(environ["CONTENT_TYPE"]) is str and environ["CONTENT_TYPE"].lower() == "application/json")
            require(re.fullmatch("[1-9][0-9]{0,3}", environ["CONTENT_LENGTH"]))
            n = int(environ["CONTENT_LENGTH"])
            require(n <= 2048)
            body = environ["wsgi.input"].read(n)
            require(len(body) == n)
            answer, status = self.accept(body), "200 OK"
        except (ValueError, OverflowError, TypeError, KeyError, RecursionError, InvalidSignature):
            answer, status = b'{"error":"refused"}', "400 Bad Request"
        except (OSError, sqlite3.Error):
            answer, status = b'{"error":"unavailable"}', "503 Service Unavailable"
        start_response(status, [("Content-Type", "application/json"), ("Content-Length", str(len(answer))),
                                ("Cache-Control", "no-store"), ("X-Content-Type-Options", "nosniff")])
        return [answer]


def deliver(journal, fixture, key, signed_approval, post_once):
    """Call the operator's already approved transport once per step. No retries or resume."""
    window = journal.window
    require(journal.role == "send" and public(key) == window.sender)
    window.verify(signed_approval)
    fixture_objects = objects(fixture)
    replies = []
    for i, index in enumerate(ORDER, 1):
        obj = fixture_objects[index]
        with journal.transaction() as (db, stopped):
            require(not stopped)
            window.active(int(time.time()))
            require(db.execute("SELECT count(*) FROM log").fetchone()[0] == i - 1)
            v = dict(run=window.run, sender=window.sender, step=i, object=obj,
                     signature=b64(key.sign(step_bytes(window.run, i, obj))))
            body = canonical(v)
            require(len(body) <= 2048)
            db.execute("INSERT INTO log VALUES (?,NULL)", (i,))
        # The durable reservation precedes I/O. A lost reply leaves this step uncertain.
        reply = post_once(body)
        require(type(reply) is bytes and len(reply) < 12000)
        report = verify_history(window, fixture, [*replies, reply])
        with journal.transaction() as (db, _):
            db.execute("UPDATE log SET receipt=? WHERE step=? AND receipt IS NULL", (reply, i))
        replies.append(reply)
    return report


def export_receipts(folder, journal, fixture, signed_approval):
    """Export a consistent, non-empty public prefix. No transport or signing key is used."""
    w = journal.window
    w.verify(signed_approval)
    state = journal.read()
    receipts = state["receipts"]
    result = verify_history(w, fixture, receipts)
    folder = Path(folder)
    folder.mkdir(mode=0o700)
    for name, data in [("window", signed_approval), *[(f"step-{i}", r) for i, r in enumerate(receipts, 1)]]:
        with (folder / (name + ".json")).open("xb") as f:
            f.write(data)
    return {**result, "uncertain": state["pending"], "stopped": state["stopped"]}


def compare_receipts(window, fixture, local, remote):
    """Compare independently supplied prefixes. Does not modify or complete either journal."""
    require(len(local) <= len(remote) <= len(local) + 1)
    if local:
        verify_history(window, fixture, local)
    verified = verify_history(window, fixture, remote)
    require(list(local) == list(remote[:len(local)]))
    return dict(common=len(local), receiverOnly=len(remote)-len(local), receiverComplete=verified["complete"],
                matchedComplete=len(local) == 4, deliveryRetryAuthorized=False)
