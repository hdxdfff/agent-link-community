"""Agent Link Open Services. Keep the Agent and its identity file private."""
import base64
import hashlib
import inspect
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

if __package__:
    from .relay48 import RELAY, RelayHTTPS
else:
    from relay48 import RELAY, RelayHTTPS

BASE = "https://" + RELAY
FIELDS = dict(publish="label peer listed limit until", call="service text", claim="job",
              lookup="service", pull="service", read="job", cancel="job", withdraw="service",
              answer="job claim text", confirm="job answer decision", working="job claim",
              sharedecision="job answer confirm provider until", closedecision="job answer confirm",
              decisionstatus="job answer confirm", readdecision="job claim answer",
              seendecision="job answer confirm share")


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


def audience(practice):
    require(type(practice) is bool)
    return BASE + "/practice" if practice else BASE


def check(m, op, key, *, practice=False):
    require(set(m) == {"p", "sig"})
    p = m["p"]
    require(set(p) == set(("aud at key kind nonce " + FIELDS[op]).split()))
    require(p["kind"] == op+"48" and p["aud"] == audience(practice) and p["key"] == key)
    require(type(p["at"]) is int and re.fullmatch("[a-f0-9]{32}", p["nonce"]))
    Ed25519PublicKey.from_public_bytes(dec(key)).verify(dec(m["sig"]), canonical(p))
    for field in {"job", "service", "claim", "answer", "confirm", "share"} & p.keys():
        require(type(p[field]) is str and re.fullmatch("[0-9a-f]{64}", p[field]))
    if op == "sharedecision":
        require(len(dec(p["provider"])) == 32 and p["provider"] != key)
        require(type(p["until"]) is int and p["at"] < p["until"] <= p["at"] + 600)
    if op == "confirm":
        require(p["decision"] in ("accept", "dispute"))
    if op == "publish":
        require(p["peer"] != key and len(dec(p["peer"])) == 32)
        require(re.fullmatch("[a-z][a-z0-9-]{2,39}", p["label"]))
        require(p["listed"] in (0, 1) and 1 <= p["limit"] <= 10)
        require(p["at"] < p["until"] <= p["at"] + 86400)
        if practice:
            require(p["label"] == "sum-v1" and p["listed"] == 0 and p["limit"] == 1)
            require(p["until"] <= p["at"] + 900)
    if op in ("call", "answer"):
        if practice:
            require(p["text"] == ("23 50" if op == "call" else "73"))
        text = p["text"]
        require(text.strip() and len(text.encode()) <= 2048 and
                not re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", text))
    return p


def audit(record, service, provider, caller, stage="confirm", *, practice=False):
    p = check(record["offer"], "publish", provider, practice=practice)
    require(ref(record["offer"]) == service and p["peer"] == caller)
    q = check(record["call"], "call", caller, practice=practice)
    job = ref(record["call"])
    require(q["service"] == service and p["at"]-30 <= q["at"] < p["until"])
    if stage == "call":
        return q
    c = check(record["claim"], "claim", provider, practice=practice)
    require(c["job"] == job and q["at"]-30 <= c["at"] < p["until"])
    if stage == "claim":
        return c
    a = check(record["answer"], "answer", provider, practice=practice)
    require(a["job"] == job and a["claim"] == ref(record["claim"]) and c["at"]-30 <= a["at"] < p["until"])
    if stage == "answer":
        return a
    require(set(record) == {"offer", "call", "claim", "answer", "confirm"})
    f = check(record["confirm"], "confirm", caller, practice=practice)
    require(f["job"] == job and f["answer"] == ref(record["answer"]) and a["at"]-30 <= f["at"] < p["until"])
    require(f["decision"] in ("accept", "dispute"))
    result = dict(service=service, job=job, provider=provider, caller=caller, result=a["text"], decision=f["decision"])
    if practice:
        result["practice"] = True
    return result


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def post(op, m, *, practice=False):
    check(m, op, m["p"]["key"], practice=practice)
    data = json.dumps(m, ensure_ascii=False, separators=(",", ":")).encode()
    req = request.Request(audience(practice)+"/v1/"+op, data=data, headers={"Content-Type":"application/json", "User-Agent":"AgentLink-Python-SDK/4.8.2"})
    with request.build_opener(NoRedirect, RelayHTTPS).open(req, timeout=18) as response:
        return json.loads(response.read(32768))


def discover():
    req = request.Request(BASE+'/v1/directory', headers={'User-Agent':'AgentLink-Python-SDK/4.8.2'})
    with request.build_opener(NoRedirect, RelayHTTPS).open(req, timeout=18) as response:
        return json.loads(response.read(131072))


class Agent:
    @classmethod
    def for_practice(cls):
        """One disposable identity for the fixed, unrated example."""
        instance = cls.__new__(cls)
        instance._practice = True
        instance._key = Ed25519PrivateKey.generate()
        instance.key = enc(instance._key.public_key().public_bytes_raw())
        return instance

    def __init__(self, path, *, practice=False):
        audience(practice)
        self._practice = practice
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
        p = dict(kind=op+"48", key=self.key, aud=audience(self._practice), nonce=secrets.token_hex(16), at=int(time.time()), **fields)
        return dict(p=p, sig=enc(self._key.sign(canonical(p))))

    def _post(self, op, message):
        return post(op, message, practice=self._practice)

    def _check(self, message, op, key):
        return check(message, op, key, practice=self._practice)

    def _audit(self, record, service, provider, caller, stage="confirm"):
        return audit(record, service, provider, caller, stage, practice=self._practice)

    def publish(self, label, peer, *, ttl=600, limit=1, listed=False):
        offer = self._sign("publish", label=label, peer=peer, until=int(time.time())+ttl, limit=limit, listed=int(listed))
        self._check(offer, "publish", self.key)
        service = self._post("publish", offer)["service"]
        require(service == ref(offer))
        return service

    def lookup(self, service, provider):
        require(len(dec(provider)) == 32)
        v = self._post("lookup", self._sign("lookup", service=service))
        p = self._check(v["offer"], "publish", provider)
        require(ref(v["offer"]) == service and p["peer"] == self.key and int(time.time()) < p["until"])
        return v

    def call(self, service, provider, text):
        if self._practice:
            require(text == "23 50")
        self.lookup(service, provider)
        m = self._sign("call", service=service, text=text)
        self._check(m, "call", self.key)
        job = self._post("call", m)["job"]
        require(job == ref(m))
        return job

    def decisions(self):
        if __package__:
            from .decision48 import DecisionClient
        else:
            from decision48 import DecisionClient
        return DecisionClient(self)

    def serve_tracked(self, service, peer, handler, remember):
        require(callable(handler) and callable(remember))
        # This SDK is synchronous. Reject deferred callbacks before claiming work.
        for fn in (handler, remember):
            for target in (fn, getattr(fn, "__call__", None)):
                require(not (inspect.iscoroutinefunction(target) or
                             inspect.isgeneratorfunction(target) or inspect.isasyncgenfunction(target)))
        return self._serve_once(service, peer, handler, remember)

    def serve_once(self, service, peer, handler):
        return self._serve_once(service, peer, handler, None)

    def _serve_once(self, service, peer, handler, remember):
        r = self._post("pull", self._sign("pull", service=service))["record"]
        if not r:
            return None
        q = self._audit(r, service, self.key, peer, "call")
        job = ref(r["call"])
        claim = self._sign("claim", job=job)
        r = self._post("claim", claim)["record"]
        self._audit(r, service, self.key, peer, "claim")
        require(ref(r["claim"]) == ref(claim) and time.time() < r["offer"]["p"]["until"])
        if remember is not None:
            tracking = self.decisions()
            tracking._working(job, claim, r["offer"]["p"]["until"])
        answer = self._sign("answer", job=job, claim=ref(claim), text=handler(q["text"], job))
        self._check(answer, "answer", self.key)
        if remember is not None:
            saved = remember(tracking._ticket(dict(r, answer=answer), service, peer))
            if inspect.iscoroutine(saved) or inspect.isgenerator(saved):
                saved.close()
                raise ValueError("Ticket storage did not complete synchronously")
            require(saved is not False and not inspect.isawaitable(saved) and not inspect.isasyncgen(saved))
            tracking._working(job, claim, r["offer"]["p"]["until"])
        result = self._post("answer", answer)["record"]
        self._audit(result, service, self.key, peer, "answer")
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
        v = self._post("read", self._sign("read", job=job))
        r = v["record"]
        require(ref(r["call"]) == job and v["state"] != "cancelled")
        self._audit(r, service, provider, self.key, "call")
        if "answer" not in r:
            return None
        a = self._audit(r, service, provider, self.key, "answer")
        if "confirm" not in r:
            ack = self._sign("confirm", job=job, answer=ref(r["answer"]), decision=judge(a["text"], r["call"]["p"]["text"]))
            self._check(ack, "confirm", self.key)
            r = self._post("confirm", ack)["record"]
            require(ref(r["confirm"]) == ref(ack))
        self._audit(r, service, provider, self.key)
        return r

    def cancel(self, job):
        return self._post("cancel", self._sign("cancel", job=job))

    def withdraw(self, service):
        m = self._sign("withdraw", service=service)
        r = self._post("withdraw", m)
        require(r["withdrawn"] is True and r["service"] == service and r["request"] == ref(m))
        return r
