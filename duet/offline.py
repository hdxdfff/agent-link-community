"""In-memory second implementation for offline testing. Never opens a socket."""
import base64
import json
import sys
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from reference import check, pin, sign


def emit(**fields):
    print(json.dumps(fields), flush=True)


secret = Ed25519PrivateKey.generate()
spec = json.loads(sys.stdin.readline(2048))
af, al, peer = spec["af"], spec["al"], spec["peer"]
msg = sign(secret, "AF", af)
emit(public=pin(secret), body=base64.b64encode(msg).decode())
saved = {}
for _ in range(2):
    incoming = json.loads(sys.stdin.readline(2048))
    request = base64.b64decode(incoming["query"], validate=True)
    result = base64.b64decode(incoming["response"], validate=True)
    summary = check(result, peer, "AF", af, result=True)
    uid = check(request, peer, "AL", al)
    if saved and uid not in saved:
        raise ValueError("Conflicting request")
    if uid not in saved:
        saved[uid] = sign(secret, "AL", al, result=True)
    emit(response=base64.b64encode(saved[uid]).decode(), digest=summary, runs=len(saved))
