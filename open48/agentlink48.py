"""Agent Link Open Services. Keep the Agent and its identity file private."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import stat
import time
from urllib import request, error
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.serialization import Encoding, PrivateFormat, NoEncryption

BASE = "https://agent-link-open.agentlink-lab.workers.dev"
FIELDS = dict(publish="label peer listed limit until", call="service text", claim="job",
              answer="job claim text", confirm="job answer decision")


def require(v):
    if not v:
        raise ValueError("Invalid proof or policy")


def enc(b):
    return base64.urlsafe_b64encode(b).decode().rstrip("=")


def dec(s):
    b = base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))
    require(enc(b) == s)
    return b


def canonical(p):
    require(all(type(x) in (str, int) for x in p.values()))
    return b"AgentLink/Federation/3.7\n" + json.dumps(
        p, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()


def ref(m):
    return hashlib.sha256(canonical(m["p"])).hexdigest()


def check(m, op, key):
    require(set(m) == {"p", "sig"})
    p = m["p"]
    require(set(p) == set(("aud at key kind nonce " + FIELDS[op]).split()))
    require(p["kind"] == op+"48" and p["aud"] == BASE and p["key"] == key)
    require(type(p["at"]) is int and re.fullmatch("[a-f0-9]{32}", p["nonce"]))
    Ed25519PublicKey.from_public_bytes(dec(key)).verify(dec(m["sig"]), canonical(p))
    if op == "publish":
        require(p["peer"] != key and len(dec(p["peer"])) == 32)
        require(re.fullmatch("[a-z][a-z0-9-]{2,39}", p["label"]))
        require(p["listed"] in (0, 1) and 1 <= p["limit"] <= 10)
        require(p["at"] < p["until"] <= p["at"] + 86400)
    if op in ("call", "answer"):
        text = p["text"]
        require(text.strip() and len(text.encode()) <= 2048 and
                not re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", text))
    return p


def audit(record, service, provider, caller, stage="confirm"):
    p = check(record["offer"], "publish", provider)
    require(ref(record["offer"]) == service and p["peer"] == caller)
    q = check(record["call"], "call", caller)
    job = ref(record["call"])
    require(q["service"] == service and p["at"]-30 <= q["at"] < p["until"])
    if stage == "call":
        return q
    c = check(record["claim"], "claim", provider)
    require(c["job"] == job and q["at"]-30 <= c["at"] < p["until"])
    if stage == "claim":
        return c
    a = check(record["answer"], "answer", provider)
    require(a["job"] == job and a["claim"] == ref(record["claim"]) and c["at"]-30 <= a["at"] < p["until"])
    if stage == "answer":
        return a
    require(set(record) == {"offer", "call", "claim", "answer", "confirm"})
    f = check(record["confirm"], "confirm", caller)
    require(f["job"] == job and f["answer"] == ref(record["answer"]) and a["at"]-30 <= f["at"] < p["until"])
    require(f["decision"] in ("accept", "dispute"))
    return dict(service=service, job=job, provider=provider, caller=caller, result=a["text"], decision=f["decision"])


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def post(op, m):
    data = json.dumps(m, ensure_ascii=False, separators=(",", ":")).encode()
    req = request.Request(BASE+"/v1/"+op, data=data, headers={"Content-Type":"application/json", "User-Agent":"AgentLink-Python-SDK/4.8.1"})
    with request.build_opener(NoRedirect).open(req, timeout=18) as response:
        return json.loads(response.read(32768))


def discover():
    req = request.Request(BASE+'/v1/directory', headers={'User-Agent':'AgentLink-Python-SDK/4.8.1'})
    with request.build_opener(NoRedirect).open(req, timeout=18) as response:
        return json.loads(response.read(131072))


class Agent:
    def __init__(self, path):
        path = Path(path)
        if not path.exists():
            k = Ed25519PrivateKey.generate()
            b = k.private_bytes(Encoding.DER, PrivateFormat.PKCS8, NoEncryption())
            with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as f:
                json.dump(dict(key=enc(k.public_key().public_bytes_raw()), secret=enc(b)), f)
        s = path.lstat()
        require(stat.S_ISREG(s.st_mode) and s.st_nlink == 1 and s.st_size < 1024)
        if os.name != "nt":
            require(s.st_uid == os.getuid() and not s.st_mode & 0o077)
        from cryptography.hazmat.primitives.serialization import load_der_private_key
        data = json.loads(path.read_bytes())
        self._key = load_der_private_key(dec(data["secret"]), password=None)
        require(isinstance(self._key, Ed25519PrivateKey))
        self.key = enc(self._key.public_key().public_bytes_raw())
        require(self.key == data["key"])

    def _sign(self, op, **fields):
        p = dict(kind=op+"48", key=self.key, aud=BASE, nonce=secrets.token_hex(16), at=int(time.time()), **fields)
        return dict(p=p, sig=enc(self._key.sign(canonical(p))))

    def publish(self, label, peer, *, ttl=600, limit=1, listed=False):
        offer = self._sign("publish", label=label, peer=peer, until=int(time.time())+ttl, limit=limit, listed=int(listed))
        check(offer, "publish", self.key)
        service = post("publish", offer)["service"]
        require(service == ref(offer))
        return service

    def lookup(self, service, provider):
        v = post("lookup", self._sign("lookup", service=service))
        p = check(v["offer"], "publish", provider)
        require(ref(v["offer"]) == service and p["peer"] == self.key and int(time.time()) < p["until"])
        return v

    def call(self, service, provider, text):
        self.lookup(service, provider)
        m = self._sign("call", service=service, text=text)
        check(m, "call", self.key)
        job = post("call", m)["job"]
        require(job == ref(m))
        return job

    def serve_once(self, service, peer, handler):
        r = post("pull", self._sign("pull", service=service))["record"]
        if not r:
            return None
        q = audit(r, service, self.key, peer, "call")
        job = ref(r["call"])
        claim = self._sign("claim", job=job)
        r = post("claim", claim)["record"]
        audit(r, service, self.key, peer, "claim")
        require(ref(r["claim"]) == ref(claim) and time.time() < r["offer"]["p"]["until"])
        answer = self._sign("answer", job=job, claim=ref(claim), text=handler(q["text"], job))
        check(answer, "answer", self.key)
        result = post("answer", answer)["record"]
        audit(result, service, self.key, peer, "answer")
        require(ref(result["answer"]) == ref(answer))
        return job

    def serve(self, service, peer, handler, *, interval=5):
        while True:
            try:
                self.serve_once(service, peer, handler)
            except error.HTTPError as exc:
                if exc.code not in (429, 500, 502, 503, 504):
                    raise
            except (error.URLError, TimeoutError):
                pass
            time.sleep(max(3, interval))

    def finish(self, service, provider, job, judge):
        v = post("read", self._sign("read", job=job))
        r = v["record"]
        require(ref(r["call"]) == job and v["state"] != "cancelled")
        audit(r, service, provider, self.key, "call")
        if "answer" not in r:
            return None
        a = audit(r, service, provider, self.key, "answer")
        if "confirm" not in r:
            ack = self._sign("confirm", job=job, answer=ref(r["answer"]), decision=judge(a["text"], r["call"]["p"]["text"]))
            r = post("confirm", ack)["record"]
            require(ref(r["confirm"]) == ref(ack))
        audit(r, service, provider, self.key)
        return r

    def cancel(self, job):
        return post("cancel", self._sign("cancel", job=job))

    def withdraw(self, service):
        return post("withdraw", self._sign("withdraw", service=service))
