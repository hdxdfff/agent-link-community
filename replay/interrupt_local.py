"""Only loopback. Lose the final HTTP response after the receiver's SQLite commit."""
import argparse
from http.client import HTTPConnection, RemoteDisconnected
import json
from multiprocessing import get_context
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import time
from wsgiref.simple_server import make_server

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

if __package__:
    from . import reverse as r
    from .reverse_local import Quiet
    from .verify_return import review
else:
    import reverse as r
    from reverse_local import Quiet
    from verify_return import review

HOST = "return.example.test"
ORIGIN = "https://" + HOST


def _test_receiver(pipe, tmp, fixture, sender, start):
    key = Ed25519PrivateKey.generate()
    scope = r.Window(ORIGIN, sender, r.public(key), start, start + 300)
    inbox = r.Journal(tmp/"receive.db", "receive", scope, create=True)
    app = r.Receiver(inbox, fixture, key)
    grant = app.approval()

    def lose_last(environ, start_response):
        def reply(status, headers):
            # Receiver.accept() has committed. No HTTP bytes have been written.
            if status == "200 OK" and inbox.read()["attempted"] == 4:
                os._exit(47)  # only this disposable listener process
            return start_response(status, headers)
        return app(environ, reply)

    with make_server("127.0.0.1", 0, lose_last, handler_class=Quiet) as server:
        server.timeout = 4
        with pipe:
            pipe.send((server.server_port, scope.receiver, grant))
        for _ in range(4):
            server.handle_request()


def exercise(fixture, output):
    r.objects(fixture)
    output.mkdir(mode=0o700)
    key = Ed25519PrivateKey.generate()
    context = get_context("spawn")
    start = int(time.time())
    statuses = []
    with TemporaryDirectory() as d:
        tmp = Path(d)
        read, write = context.Pipe(duplex=False)
        child = context.Process(target=_test_receiver, args=(write, tmp, fixture, r.public(key), start))
        child.start()
        write.close()
        try:
            with read:
                r.require(read.poll(12))
                port, receiver, signed = read.recv()
            scope = r.Window(ORIGIN, r.public(key), receiver, start, start+300)
            sender = r.Journal(tmp/"send.db", "send", scope, create=True)

            def post(body):
                client = HTTPConnection("127.0.0.1", port, timeout=5)
                try:
                    client.request("POST", r.PATH, body, {"Content-Type": "application/json", "Host": HOST})
                    response = client.getresponse()
                    statuses.append(response.status)
                    return response.read(12000)
                finally:
                    client.close()

            try:
                r.deliver(sender, fixture, key, signed, post)
            except (RemoteDisconnected, ConnectionResetError):
                statuses.append("disconnected")
        finally:
            child.join(timeout=20)
        r.require(child.exitcode == 47 and statuses == [200, 200, 200, "disconnected"])
        left = r.Journal(tmp/"send.db", "send", scope)
        right = r.Journal(tmp/"receive.db", "receive", scope)
        r.require(left.read()["pending"] and not right.read()["pending"])
        r.require(left.read()["attempted"] == right.read()["attempted"] == 4)
        # Reopen the sender journal with the original in-memory key and a zero-I/O probe.
        scope.active(int(time.time()))
        probes = []
        try:
            r.deliver(left, fixture, key, signed, lambda _: probes.append(1))
        except ValueError:
            pass
        else:
            raise RuntimeError("An uncertain attempt was accepted")
        r.require(not probes)
        r.export_receipts(output/"sender", left, fixture, signed)
        r.export_receipts(output/"receiver", right, fixture, signed)
        left.stop()
        right.stop()
    # Both databases have left scope. Reconcile exclusively from signed documents.
    compare = review(fixture, scope, output/"sender", output/"receiver")["comparison"]
    r.require(compare["common"] == 3 and compare["receiverOnly"] == 1 and compare["receiverComplete"])
    r.require(not compare["matchedComplete"] and not compare["deliveryRetryAuthorized"])
    result = dict(mode="loopback-only", independentOperator=False, modelCalls=0, statuses=statuses,
                  listenerExit=child.exitcode, pendingAtSender=True, furtherTransportCalls=len(probes),
                  sender=scope.sender, receiver=scope.receiver, origin=scope.origin, start=start, until=scope.until,
                  comparison=compare)
    with (output/"report.json").open("x", encoding="utf-8") as f:
        json.dump(result, f, indent=2)
        f.write("\n")
    return result


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("fixture", type=Path)
    p.add_argument("new_directory", type=Path)
    args = p.parse_args()
    with args.fixture.open("rb") as source:
        outcome = exercise(source.read(12000), args.new_directory)
    print(json.dumps(outcome["comparison"]))
