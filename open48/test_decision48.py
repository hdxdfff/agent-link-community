"""Two independent language processes. All node calls stay in memory."""
from contextlib import ExitStack
from copy import deepcopy
from email.message import Message
import io
import json
from pathlib import Path
import subprocess
import tempfile
import time
from unittest import TestCase, main
from unittest.mock import patch
from urllib.error import HTTPError

from cryptography.exceptions import InvalidSignature
from agentlink48 import Agent, BASE
from decision48 import audit_delivery
from practice48 import practice, verify_practice, encode


class Response(io.BytesIO):
    status = 200

    def __init__(self, url, body):
        super().__init__(body)
        self.url = url
        self.headers = Message()
        self.headers["Content-Type"] = "application/json"

    def geturl(self):
        return self.url


class Pair(TestCase):
    def setUp(self):
        resources = ExitStack()
        self.addCleanup(resources.close)
        root = Path(resources.enter_context(tempfile.TemporaryDirectory()))
        self.file = root / "local.agent48"
        self.a = Agent(self.file)
        self.node = subprocess.Popen(
            ["node", str(Path(__file__).with_name("decision-pipe.mjs"))],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        resources.callback(self.stop)
        resources.enter_context(patch("urllib.request.build_opener", return_value=self))
        self.ops = []
        self.corrupt = None
        self.peer = self.ask("key")

    def stop(self):
        self.node.stdin.close()
        try:
            self.node.wait(5)
        except subprocess.TimeoutExpired:
            self.node.terminate()
            self.node.wait(5)
        finally:
            self.node.stdout.close()

    def ask(self, op, **body):
        self.node.stdin.write(json.dumps(dict(op=op, **body)).encode()+b"\n")
        self.node.stdin.flush()
        raw = self.node.stdout.readline(64_000)
        if not raw:
            self.fail("Offline peer stopped")
        msg = json.loads(raw)
        if not msg["ok"]:
            raise ValueError("Peer rejected operation")
        return msg["value"]

    def open(self, req, timeout):
        self.assertEqual(req.get_method(), "POST")
        self.assertEqual(timeout, 18)
        self.assertTrue(req.full_url.startswith((BASE+"/v1/", BASE+"/practice/v1/")))
        self.assertFalse(req.has_header("Authorization") or req.has_header("Cookie"))
        self.ops.append(req.full_url.rpartition("/")[2])
        resp = self.ask("dispatch", url=req.full_url, body=req.data.decode())
        if resp["status"] != 200:
            raise HTTPError(req.full_url, resp["status"], "Unavailable", {}, None)
        body = resp["body"].encode()
        if self.corrupt:
            body = self.corrupt(body)
        return Response(req.full_url, body)

    def restart(self):
        self.assertTrue(self.ask("restart"))
        self.a = Agent(self.file)

    def test_both_quickstarts_verify_the_other_file_without_network(self):
        a, b = practice(), self.ask("runExample").encode()
        before = len(self.ops)
        self.assertEqual(before, 18)
        self.assertEqual(self.ops[-1], "withdraw")
        for data in [a, b]:
            summary = verify_practice(data)
            self.assertEqual(summary, self.ask("verifyExample", file=data.decode()))
            self.assertEqual(summary["signatures"], 8)
            self.assertFalse(summary["independentOperatorsConfirmed"])
            self.assertNotIn(b"secret", data)
            self.assertNotIn(b"ticket", data)
            proof = json.loads(data)
            bad = []
            for group in ("record", "delivery"):
                for key in proof[group]:
                    doc = deepcopy(proof)
                    doc[group][key]["p"]["at"] -= 1
                    bad.append(encode(doc))
            extra = deepcopy(proof)
            extra["operator"] = "verified"
            for raw in [*bad, encode(extra), data+b"\n", b"{}", data.replace(b'{"delivery"', b'{"delivery":null,"delivery"', 1)]:
                with self.assertRaises((ValueError, InvalidSignature)):
                    verify_practice(raw)
                with self.assertRaises(ValueError):
                    self.ask("verifyExample", file=raw.decode())
        self.assertEqual(len(self.ops), before)
        self.assertEqual(self.ask("stats"), {"issued": 0, "ratings": 0, "rows": 0})

    def test_practice_messages_never_verify_as_ordinary_delivery(self):
        practice = Agent(self.file, practice=True)
        service = self.ask("publish", peer=practice.key, practice=True)
        for op in [lambda: practice.publish("sum-v1", self.peer, listed=True),
                   lambda: practice.publish("sum-v1", self.peer, limit=2),
                   lambda: practice.call(service, self.peer, "other input")]:
            with self.assertRaises(ValueError):
                op()
        self.assertEqual(self.ops, [])
        job = practice.call(service, self.peer, "23 50")
        result = self.ask("answer", service=service, peer=practice.key, practice=True)
        self.assertEqual(job, result["job"])
        ticket = result["ticket"]
        rec = practice.finish(service, self.peer, job, lambda a, _: "accept" if a == "73" else "dispute")
        c = practice.decisions()
        args = (rec, service, self.peer)
        before = len(self.ops)
        with self.assertRaises(ValueError):
            self.a.decisions().share(*args, int(time.time())+90)
        self.assertEqual(len(self.ops), before)
        c.share(*args, int(time.time())+90)
        with self.assertRaises(ValueError):
            self.ask("read", ticket=ticket)
        d = self.ask("read", ticket=ticket, practice=True)
        self.assertIsNone(d["seen"])
        self.assertEqual(d["confirm"]["p"]["decision"], "accept")
        self.assertTrue(self.ask("ack", ticket=ticket, reading=d, practice=True)["seen"])
        end = c.close(*args)
        with self.assertRaises(ValueError):
            audit_delivery(rec, end, service, self.peer, self.a.key)
        proof = audit_delivery(rec, end, service, self.peer, self.a.key, practice=True)
        self.assertTrue(proof["practice"])
        self.assertEqual(proof["signatures"], 8)
        self.assertEqual(proof, self.ask("verify", record=rec, delivery=end, service=service,
                                        provider=self.peer, caller=self.a.key, practice=True))
        self.assertTrue(self.ask("withdraw", service=service, practice=True)["withdrawn"])
        self.assertEqual(self.ask("stats"), {"issued": 1, "ratings": 0, "rows": 0})

    def test_unstored_ticket_never_releases_an_answer(self):
        async def deferred(_):
            self.fail("a deferred callback cannot save synchronously")

        def disk_full(_):
            raise OSError("no space")

        with self.assertRaises(ValueError):
            self.a.serve_tracked("unavailable", self.peer, str, deferred)
        self.assertEqual(self.ops, [])
        for store in (disk_full, lambda _: False, lambda x: deferred(x)):
            service = self.a.publish("test", self.peer)
            job = self.ask("call", service=service, peer=self.a.key)
            runs = []

            def answer(text, ref):
                runs.append(ref)
                return text

            with self.assertRaises((ValueError, OSError)):
                self.a.serve_tracked(service, self.peer, answer, store)
            self.restart()
            self.assertIsNone(self.a.serve_tracked(service, self.peer, answer, store))
            self.assertEqual(runs, [job])
            self.assertNotIn("answer", self.ops)
            self.a.withdraw(service)
        self.assertEqual(self.ask("stats"), {"issued": 0, "ratings": 0, "rows": 0})

    def test_js_caller_python_provider(self):
        service = self.a.publish("test", self.peer)
        job = self.ask("call", service=service, peer=self.a.key)
        tickets, runs = [], []
        def echo(text, current):
            runs.append(current)
            return "answer for " + text
        result = self.a.serve_tracked(service, self.peer, echo, tickets.append)
        self.assertEqual(result, job)
        self.assertEqual(runs, [job])
        self.assertEqual(len(tickets), 1)
        ticket = tickets[0]
        self.assertNotIn("fixed test", json.dumps(ticket))
        self.assertIsNone(self.a.decisions().read(ticket))
        rec = self.ask("finish", service=service, peer=self.a.key, job=job, decision="dispute")
        self.restart()
        control = dict(record=rec, service=service, peer=self.a.key)
        self.assertIsNone(self.a.decisions().read(ticket))
        self.assertIsNone(self.ask("share", **control)["seen"])
        seen = self.a.decisions().read(ticket)
        self.assertEqual(seen["confirm"]["p"]["decision"], "dispute")
        self.assertNotIn("seendecision", self.ops)
        self.assertIsNone(self.ask("status", **control)["seen"])
        self.restart()
        self.assertTrue(self.a.decisions().acknowledge(ticket, seen)["seen"])
        end = self.ask("stop", **control)
        self.assertIsNone(self.a.decisions().read(ticket))
        with self.assertRaises(HTTPError):
            self.a.decisions().acknowledge(ticket, seen)
        self.cross(rec, end, service, self.a.key, self.peer)
        self.a.withdraw(service)
        self.assertEqual(self.ask("stats"), {"issued": 0, "ratings": 1, "rows": 0})
        self.assertEqual(len(runs), 1)
        self.assertEqual(self.ops.count("working"), 2)

    def cross(self, rec, end, service, provider, caller):
        a = audit_delivery(rec, end, service, provider, caller)
        b = self.ask("verify", record=rec, delivery=end, service=service,
                     provider=provider, caller=caller)
        self.assertEqual(a, b)
        self.assertEqual(a["signatures"], 8)
        self.assertTrue(a["providerSigned"] and a["stopSigned"])
        self.assertFalse(a["humanReadConfirmed"] or a["modelExecutionConfirmed"] or a["workAuthorized"])
        for name in ("share", "seen", "closed"):
            patch_record = deepcopy(end)
            patch_record[name]["p"]["job"] = "0" * 64
            with self.assertRaises((ValueError, InvalidSignature)):
                audit_delivery(rec, patch_record, service, provider, caller)
            with self.assertRaises(ValueError):
                self.ask("verify", record=rec, delivery=patch_record, service=service,
                         provider=provider, caller=caller)

    def original(self):
        service = self.ask("publish", peer=self.a.key)
        job = self.a.call(service, self.peer, "fixed test")
        result = self.ask("answer", service=service, peer=self.a.key)
        self.assertEqual(result["job"], job)
        rec = self.a.finish(service, self.peer, job, lambda *_: "accept")
        self.assertIsNone(self.ask("read", ticket=result["ticket"]))
        return (rec, service, self.peer), result["ticket"]

    def test_python_caller_js_provider(self):
        control, ticket = self.original()
        rec, service, provider = control
        self.assertNotIn("sharedecision", self.ops)
        self.restart()
        d = self.a.decisions().share(*control, int(time.time())+180)
        reading = self.ask("read", ticket=ticket)
        self.assertEqual(reading["share"], d["share"])
        self.assertIsNone(self.a.decisions().status(*control)["seen"])
        self.restart()
        self.ask("ack", ticket=ticket, reading=reading)
        self.restart()
        status = self.a.decisions().status(*control)
        self.assertEqual(audit_delivery(rec, status, service, provider, self.a.key)["signatures"], 7)
        end = self.a.decisions().close(*control)
        self.cross(rec, end, service, provider, self.a.key)
        self.assertIsNone(self.ask("read", ticket=ticket))
        self.ask("withdraw", service=service)
        self.assertEqual(self.ask("stats"), {"issued": 1, "ratings": 1, "rows": 0})
        self.assertEqual(self.ops.count("confirm"), 1)

    def test_tamper_wrong_party_and_closed_scope(self):
        control, ticket = self.original()
        client = self.a.decisions()
        before = len(self.ops)
        with self.assertRaises((ValueError, InvalidSignature)):
            client.read(ticket)
        with self.assertRaises((ValueError, InvalidSignature)):
            client.share(control[0], control[1], self.a.key, int(time.time())+30)
        for duration in (-1, 700, 88888):
            with self.assertRaises(ValueError):
                client.share(*control, int(time.time())+duration)
        self.assertEqual(len(self.ops), before)
        client.close(*control)
        with self.assertRaises(HTTPError):
            client.share(*control, int(time.time())+33)
        self.assertIsNone(self.ask("read", ticket=ticket))

    def test_writes_lost_or_malformed_receipts_do_not_retry(self):
        control, ticket = self.original()
        self.corrupt = lambda _: b"{}"
        with self.assertRaises((ValueError, KeyError)):
            self.a.decisions().share(*control, int(time.time())+90)
        self.assertEqual(self.ops.count("sharedecision"), 1)
        for fn in (lambda b: b + b" ", lambda _: b"["*6100, lambda b: b'{"request":1,' + b[1:],
                   lambda b: b.replace(b'"closed":null', b'"closed":false'), lambda _: b"\xff"):
            self.corrupt = fn
            with self.assertRaises((ValueError, TypeError, KeyError)):
                self.a.decisions().status(*control)
        self.corrupt = None
        self.assertTrue(self.a.decisions().status(*control)["share"])
        self.assertIsNotNone(self.ask("read", ticket=ticket))
        self.assertEqual(self.ops.count("sharedecision"), 1)


if __name__ == "__main__":
    main()
