"""Exercise the return path on 127.0.0.1. Only the test listener is contacted."""
import argparse
import json
import time
from http.client import HTTPConnection
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from wsgiref.simple_server import make_server, WSGIRequestHandler

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

if __package__:
    from . import reverse as r
else:
    import reverse as r


class Quiet(WSGIRequestHandler):
    def log_message(self, *args):
        pass


def exercise(fixture, output):
    r.objects(fixture)
    output.mkdir(mode=0o700)
    a, b = Ed25519PrivateKey.generate(), Ed25519PrivateKey.generate()
    host = "return.example.test"
    t = int(time.time())
    scope = r.Window("https://" + host, r.public(a), r.public(b), t, t + 300)
    with TemporaryDirectory() as tmp:
        db = Path(tmp)
        sender = r.Journal(db/"sender.db", "send", scope, create=True)
        receiver = r.Journal(db/"receiver.db", "receive", scope, create=True)
        app = r.Receiver(receiver, fixture, b)
        approval = app.approval()
        requests = []
        with make_server("127.0.0.1", 0, app, handler_class=Quiet) as httpd:
            thread = Thread(target=httpd.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
            thread.start()

            def local_post(body):
                conn = HTTPConnection("127.0.0.1", httpd.server_port, timeout=5)
                try:
                    conn.request("POST", r.PATH, body, {"Content-Type": "application/json", "Host": host})
                    res = conn.getresponse()
                    requests.append(res.status)
                    r.require(res.status == 200 and res.getheader("Content-Type") == "application/json")
                    return res.read(12000)
                finally:
                    conn.close()

            try:
                result = r.deliver(sender, fixture, a, approval, local_post)
            finally:
                httpd.shutdown()
                thread.join(timeout=5)
        r.require(len(requests) == 4 and result["complete"])
        repeated = r.Journal(db/"receiver.db", "receive", scope)
        r.require(sender.read() == repeated.read())
        r.export_receipts(output/"proof", repeated, fixture, approval)
        sender.stop()
        repeated.stop()
        r.require(sender.read()["stopped"] and repeated.read()["stopped"])
    data = dict(mode="loopback-only", independentOperator=False, modelCalls=0, httpStatus=requests,
                sender=scope.sender, receiver=scope.receiver, origin=scope.origin,
                start=scope.start, until=scope.until, journalMatch=True, **result)
    with (output/"report.json").open("x", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")
    return data


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("fixture", type=Path)
    p.add_argument("new_directory", type=Path)
    args = p.parse_args()
    with args.fixture.open("rb") as source:
        report = exercise(source.read(12000), args.new_directory)
    print("Loopback only. Four HTTP 200 responses, three objects, one duplicate, two matching journals.")
    print("Public verification parameters and synthetic evidence are in the new directory.")
