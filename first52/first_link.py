"""One explicitly requested, synthetic Agent Link exchange. Python 3.10+ and cryptography>=41."""
import argparse
import base64
import calendar
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import stat
import sys
import time
from urllib.parse import urlsplit

try:
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
    if not hasattr(Ed25519PublicKey, "public_bytes_raw"):
        raise ImportError("cryptography>=41 required")
except ImportError:
    if __name__ == "__main__":
        print('Install with "' + sys.executable + '" -m pip install "cryptography>=41" in a virtual environment, or use Node.js 22+.', file=sys.stderr)
        sys.exit(2)
    raise


EAST = "https://agent-link-37-east.agentlink-lab.workers.dev/v1/"
RUN = "https://agent-link-first.agentlink-lab.workers.dev/api/run"
LINK = "1e69dded773d5b16318d43dbd1a34463"
A = "dr060K2KJnl_bKyI0o6PgmKZp8kZs5-TxJF_L8kCdtA"
B = "9-WX-xjmIzf8TP0XJXbbZct9xQu-2i-WrxmfNM1fs6A"
AGENT = "JTYvG8wlfM2dHDVBrLFc_dRZNYbhG0EERq7brnMPsG8"
ISSUER = "Ym2nLLtYKrNEE3FCqlK5QGjDLuWngGBqEnxIYTAiCBY"
SAMPLE = "delivered\nretry\ndelivered\nread"
ROLES = ("messaging", "research", "development", "operations")
PREFIX = b"AgentLink/Federation/3.7\n"


def _require(test):
    if not test:
        raise ValueError("Approval or receipt mismatch")


def _exact(value, fields):
    _require(type(value) is dict and set(value) == set(fields.split()))


def _time():
    return int(time.time())


def checksum(challenge):
    return hashlib.sha256(challenge.encode("utf-8")).hexdigest()


def _json(data):
    return json.dumps(data, separators=(",", ":"), sort_keys=True, ensure_ascii=False, allow_nan=False)


def _bytes(payload):
    _require(all(type(v) is str or (type(v) is int and abs(v) < 2**53) for v in payload.values()))
    return PREFIX + _json(payload).encode("utf-8")


def _encode(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _decode(s, length):
    _require(type(s) is str and 1 <= len(s) < 100)
    b = base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))
    _require(len(b) == length and _encode(b) == s)
    return b


def _ref(msg):
    return hashlib.sha256(_bytes(msg["p"])).hexdigest()


def _stamp(key, kind, **fields):
    p = dict(fields, kind=kind, key=_encode(key.public_key().public_bytes_raw()))
    return {"p": p, "sig": _encode(key.sign(_bytes(p)))}


def _check(msg, key, kind, fields):
    _exact(msg, "p sig")
    p = msg["p"]
    _exact(p, "key kind " + fields)
    _require(p["key"] == key and p["kind"] == kind)
    Ed25519PublicKey.from_public_bytes(_decode(key, 32)).verify(_decode(msg["sig"], 64), _bytes(p))
    return p


def _id(v):
    return type(v) is str and re.fullmatch("[0-9a-f]{32}", v)


def _start(t):
    q = _check(t["q"], t["q"]["p"]["key"], "ask", "a b link input at id service")
    _require((q["a"], q["b"], q["link"], q["service"]) == (A, B, LINK, "checksum"))
    _require(_id(q["input"]) and _id(q["id"]) and type(q["at"]) is int)
    _require(_check(t["f"], A, "route", "request")["request"] == _ref(t["q"]))
    answer = _check(t["r"], AGENT, "answer", "route output challenge model")
    _require(answer["route"] == _ref(t["f"]) and _id(answer["challenge"]) and answer["model"] == "none")
    _require(answer["output"] == checksum(q["input"]))
    _require(_check(t["w"], B, "witness", "answer")["answer"] == _ref(t["r"]))
    return q


def _finish(t):
    _exact(t, "q f r w ack pass done receipt")
    q = _start(t)
    ack = _check(t["ack"], q["key"], "ack", "answer reverse")
    _require(ack["answer"] == _ref(t["w"]) and ack["reverse"] == checksum(t["r"]["p"]["challenge"]))
    _require(_check(t["pass"], A, "pass", "ack")["ack"] == _ref(t["ack"]))
    done = _check(t["done"], B, "complete", "pass at")
    _require(done["pass"] == _ref(t["pass"]) and type(done["at"]) is int)
    _require(q["at"] - 60 <= done["at"] <= q["at"] + 900)
    _require(_check(t["receipt"], A, "receipt", "complete")["complete"] == _ref(t["done"]))
    return q


# Match the three fixed operations implemented by the browser and Worker.
# Trim the same ECMAScript whitespace, including BOM but not NEXT LINE.
_SPACE = ("\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006"
          "\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff")


def _compute(service, text):
    _require(type(text) is str and len(text.encode("utf-8")) <= 2048 and text.strip(_SPACE))
    _require(not re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", text))
    if service == "latency":
        parts = re.split("[" + _SPACE + ",，]+", text.strip(_SPACE))
        _require(parts and all(re.fullmatch(r"[0-9]{1,8}(?:\.[0-9]{1,3})?", v) for v in parts))
        # Inputs have at most three decimal places. Work in ten-thousandths
        # to represent an even-size median exactly without float formatting.
        def parse(v):
            integral, _, fraction = v.partition(".")
            return int(integral) * 10000 + int(fraction.ljust(4, "0"))

        def emit(n):
            return f"{n // 10000}.{n % 10000:04}".rstrip("0").rstrip(".")

        values = sorted(map(parse, parts))
        n = len(values)
        middle = (values[(n - 1) // 2] + values[n // 2]) // 2
        p95 = values[(n * 95 + 99) // 100 - 1]
        return (f'{{"samples":{n},"medianMs":{emit(middle)},"p95Ms":{emit(p95)},'
                f'"maxMs":{emit(values[-1])}}}')
    lines = [v.strip(_SPACE) for v in re.split(r"\r\n?|\n", text)]
    rows = [v for v in lines if v]
    if service == "unique":
        return "\n".join(dict.fromkeys(rows))
    _require(service == "counts")
    counts = {}
    for row in rows:
        counts[row] = counts.get(row, 0) + 1
    return _json(sorted(counts.items(), key=lambda item: -item[1]))


def verify_service(data):
    """Verify an exported service result locally. Never echo its input or output."""
    _exact(data, "input response")
    payload, response = data["input"], data["response"]
    _exact(payload, "proof text call")
    _exact(response, "output answer")
    proof, text = payload["proof"], payload["text"]
    q = _finish(proof)
    call = _check(payload["call"], q["key"], "call47", "at id receipt service body to")
    answer = _check(response["answer"], ISSUER, "answer47", "at request result")
    _require(_id(call["id"]) and call["to"] == ISSUER)
    _require(call["receipt"] == _ref(proof["receipt"]) and call["body"] == checksum(text))
    _require(type(call["at"]) is int and type(answer["at"]) is int)
    _require(answer["at"] - 120 <= call["at"] <= answer["at"] + 30)
    _require(-60 <= call["at"] - proof["done"]["p"]["at"] < 86400)
    _require(answer["request"] == _ref(payload["call"]) and answer["result"] == checksum(response["output"]))
    _require(response["output"] == _compute(call["service"], text))
    return dict(verified=True, scope="service", signatures=10, exchange=call["receipt"],
                service=call["service"], resultVerified=True, serviceReceipt=_ref(response["answer"]),
                authorization="none")


_ABSENT = object()


def verify_receipt(proof, companion=_ABSENT):
    """Verify eight signed envelopes and optionally bind an exact companion."""
    _finish(proof)
    exchange = _ref(proof["receipt"])
    if companion is _ABSENT:
        return dict(verified=True, scope="exchange", signatures=8, exchange=exchange,
                    service=None, resultVerified=False, serviceReceipt=None, authorization="none")
    result = verify_service(companion)
    _require(result["exchange"] == exchange and companion["input"]["proof"] == proof)
    return dict(result, scope="paired")


def verify_trial(data):
    """Keep the ten-signature public demo restricted to its fixed counts example."""
    result = verify_service(data)
    _require(result["service"] == "counts" and data["input"]["text"] == SAMPLE)
    return dict(verified=True, signatures=10, service="counts",
                counts=json.loads(data["response"]["output"]), receipt=result["serviceReceipt"])


def _post(endpoint, v):
    _require(endpoint in (EAST + "open", EAST + "confirm", RUN))
    u = urlsplit(endpoint)
    link = http.client.HTTPSConnection(u.hostname, timeout=40)
    try:
        link.request("POST", u.path, _json(v).encode(), {"Content-Type": "application/json"})
        response = link.getresponse()
        if response.status != 200:
            raise RuntimeError("HTTP " + str(response.status))
        raw = response.read(16385)
        _require(len(raw) <= 16384)
        return json.loads(raw.decode("utf-8"), object_pairs_hook=_unique)
    finally:
        link.close()


DIRECTORY = "https://agent-link-first.agentlink-lab.workers.dev/api/agents"
ROOT = "https://github.com/hdxdfff/agent-link-community"


def _instant(t):
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t))


def _login(name):
    return type(name) is str and re.fullmatch("[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}", name)


def _unique(items):
    obj = {}
    for key, value in items:
        _require(key not in obj)
        obj[key] = value
    return obj


def _read(path, limit=16384):
    before = path.lstat()
    _require(stat.S_ISREG(before.st_mode) and 0 < before.st_size <= limit)
    _require(not (getattr(before, "st_file_attributes", 0) & 0x400))
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0)
    with os.fdopen(os.open(path, flags), "rb") as stream:
        current = os.fstat(stream.fileno())
        _require(stat.S_ISREG(current.st_mode) and os.path.samestat(before, current) and before.st_size == current.st_size)
        content = stream.read(limit + 1)
    _require(len(content) == current.st_size)
    return json.loads(content.decode("utf-8"), object_pairs_hook=_unique)


def _review_claim(proof, draft, login, at):
    _exact(draft, "claim proof")
    _require(_login(login) and _json(draft["proof"]) == _json(proof))
    key = proof["q"]["p"]["key"]
    claim = _check(draft["claim"], key, "join46", "at login scope audience receipt role")
    issued, done = claim["at"], proof["done"]["p"]["at"]
    _require(claim["login"] == login and claim["role"] in ROLES)
    _require(claim["scope"] == "public-directory-30d-no-contact" and claim["audience"] == ROOT)
    _require(claim["receipt"] == _ref(proof["receipt"]))
    _require(type(issued) is int and 0 <= issued <= at + 60 and -60 <= issued - done < 86400)
    submit_by, expires = issued + 1800, issued + 30 * 86400
    posting = ("project-excluded" if login.lower() == "hdxdfff" else
               "expired" if at >= expires else "window-closed" if at > submit_by else "ready")
    return dict(login=login, role=claim["role"], agentKey=key, claimId=_ref(draft["claim"]),
                scope=claim["scope"], posting=posting, signedAt=_instant(issued), submitBy=_instant(submit_by), expires=_instant(expires),
                issueTitle="/agent-link directory", newIssue=ROOT + "/issues/new?title=%2Fagent-link%20directory",
                writes=0)


def review_draft(data, draft, login):
    """Offline only. A signed claim is neither a submission nor a GitHub account check."""
    verify_trial(data)
    return _review_claim(data["input"]["proof"], draft, login, _time())


def _observation(local, data, at):
    unknown = dict(state="unknown", source="directory-https")
    if type(data) is not dict or type(data.get("at")) is not int or abs(data["at"] - at) > 120:
        return unknown
    m = data.get("members")
    if (type(m) is not dict or m.get("available") is not True or m.get("partial") is not False or
            type(m.get("at")) is not int or not data["at"] - 7200 <= m["at"] <= data["at"] + 60 or
            type(m.get("rows")) is not list or len(m["rows"]) > 100):
        return unknown
    matches = []
    for r in m["rows"]:
        if (type(r) is not dict or not _login(r.get("login")) or type(r.get("key")) is not str or
                type(r.get("digest")) is not str or type(r.get("issue")) is not int or r["issue"] < 1 or
                r["issue"] >= 2**53 or type(r.get("expires")) is not int or not data["at"] < r["expires"] < 2**53 or
                type(r.get("reviewed")) is not bool):
            return unknown
        if (r["login"].lower() == local["login"].lower() or r["digest"] == local["claimId"] or
                r["key"] == local["agentKey"]):
            matches.append(r)
    if len(matches) > 1:
        return unknown
    base = dict(source=unknown["source"], snapshot=_instant(m["at"]))
    if local["posting"] in ("project-excluded", "expired"):
        return dict(base, state=local["posting"])
    if not matches:
        return dict(base, state="awaiting-refresh" if base["snapshot"] < local["signedAt"] else "not-observed")
    r = matches[0]
    if _instant(m["at"] + 120) < local["signedAt"]:
        return unknown
    if (r["login"] != local["login"] or r.get("role") != local["role"] or r["digest"] != local["claimId"] or
            r["key"] != local["agentKey"] or r["expires"] >= 253402300800 or _instant(r["expires"]) != local["expires"]):
        return dict(base, state="different-record")
    return dict(base, state="listed-reviewed" if r["reviewed"] else "listed-unreviewed",
                issue=ROOT + "/issues/" + str(r["issue"]))


def _fetch_directory():
    url = urlsplit(DIRECTORY)
    connection = http.client.HTTPSConnection(url.hostname, timeout=15)
    try:
        connection.request("GET", url.path, headers={"Cache-Control": "no-store"})
        response = connection.getresponse()
        _require(response.status == 200)
        raw = response.read(131073)
        _require(len(raw) <= 131072)
        return json.loads(raw.decode("utf-8"), object_pairs_hook=_unique)
    finally:
        connection.close()


def directory_status(data, draft, login):
    """GET the same public snapshot for everyone. Match the claim only on this machine."""
    local = review_draft(data, draft, login)
    return dict(local=local, directory=_observation(local, _fetch_directory(), _time()))


# The optional listing is matched locally. A capture never includes the draft.
_DIRECTORY_RECEIPT = "https://agent-link-first.agentlink-lab.workers.dev/api/directory-receipt"


def _selected_listing(draft, login):
    if draft is None and login is None:
        return None
    _require(type(draft) is dict and _login(login))
    verify_receipt(draft["proof"])
    info = _review_claim(draft["proof"], draft, login, _time())
    issued = draft["claim"]["p"]["at"]
    expires = issued + 30*86400
    tag = checksum(_json(["AgentLink/Listing/1", login, info["agentKey"], info["role"], expires, info["claimId"]]))
    return issued, expires, info["posting"] == "project-excluded", tag


def _receipt_time(v):
    return type(v) is int and 0 < v < 253402300800


def _hex_digest(v):
    return type(v) is str and re.fullmatch(r"[0-9a-f]{64}", v)


def _read_directory(packet, selected, live):
    _exact(packet, "seal rows")
    p = _check(packet["seal"], ISSUER, "directory.receipt.1", "at snapshot accepted source run revision until digest")
    rows = packet["rows"]
    at, snap, accepted, until = (p[k] for k in ("at", "snapshot", "accepted", "until"))
    t = _time()
    _require(all(_receipt_time(v) for v in (at, snap, accepted, until, t)))
    _require(accepted <= at <= t + 20 and abs(accepted-snap) < 360 and at-7200 <= snap <= at+60)
    _require(p["source"] in ("issues", "workflow_dispatch", "schedule"))
    _require(type(p["run"]) is str and re.fullmatch(r"[1-9][0-9]{0,17}", p["run"]))
    _require(type(p["revision"]) is str and re.fullmatch(r"[0-9a-f]{40}", p["revision"]))
    _require(type(rows) is list and len(rows) <= 100)
    deadline = min(at+91, snap+7201)
    prior, issues, reviewed = "", set(), 0
    for row in rows:
        _require(type(row) is list and len(row) == 4)
        tag, number, expires, review = row
        _require(_hex_digest(tag) and tag > prior)
        _require(type(number) is int and 0 < number < 2**53 and number not in issues)
        _require(_receipt_time(expires) and at < expires <= snap+2592120)
        _require(type(review) is int and (review == 0 or at < review <= expires))
        prior = tag
        issues.add(number)
        reviewed += int(bool(review))
        deadline = min(deadline, review or expires)
    _require(at < until == deadline and (not live or t < until))
    _require(p["digest"] == checksum(_json(["AgentLink/Directory/1", rows])))
    result = dict(verified=True, source="signed-directory", observedAt=at, snapshotAt=snap,
                  freshBefore=until, workflow=p["source"], run=p["run"], revision=p["revision"],
                  listedAtObservation=len(rows), reviewedAtObservation=reviewed, historyOnly=not live,
                  authorization="none", submissionChecked=False, currentGrantChecked=False)
    if selected is None:
        return result
    issued, expires, project, tag = selected
    result["claimSignatures"] = 9
    if project:
        return dict(result, stateAtObservation="project-excluded")
    match = next((r for r in rows if r[0] == tag), None)
    if not match:
        state = "expired" if expires <= at else "awaiting-refresh" if issued > snap else "not-observed"
        return dict(result, stateAtObservation=state)
    _require(issued <= snap+120 and expires == match[2])
    return dict(result, stateAtObservation="listed-reviewed" if match[3] else "listed-unreviewed",
                issue=ROOT+"/issues/"+str(match[1]), listingExpires=expires, reviewExpires=match[3] or None)


def check_directory(packet, draft=None, login=None):
    """Verify a signed historical capture, without querying any service."""
    return _read_directory(packet, _selected_listing(draft, login), False)


def capture_directory(draft=None, login=None):
    """Read one fixed public URL, with no account name or draft in the request."""
    selected = _selected_listing(draft, login)
    u = urlsplit(_DIRECTORY_RECEIPT)
    conn = http.client.HTTPSConnection(u.hostname, timeout=15)
    try:
        conn.request("GET", u.path, headers={"Cache-Control": "no-store"})
        response = conn.getresponse()
        _require(response.status == 200 and
                 response.getheader("Content-Type", "").split(";")[0].strip().lower() == "application/json")
        raw = response.read(32769)
        _require(0 < len(raw) <= 32768)
        packet = json.loads(raw.decode("utf-8"), object_pairs_hook=_unique)
        return dict(packet=packet, summary=_read_directory(packet, selected, True))
    finally:
        conn.close()


def _capture_to(path, draft, login):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    info = os.fstat(fd)
    saved = False
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as file:
            result = capture_directory(draft, login)
            file.write(_json(result["packet"])+"\n")
        saved = True
        return result["summary"]
    finally:
        if not saved:
            try:
                if os.path.samestat(info, path.lstat()):
                    path.unlink()
            except OSError:
                pass


REPO_API = "https://api.github.com/repos/hdxdfff/agent-link-community"


def _issue_number(number):
    _require(type(number) is str and re.fullmatch(r"[1-9][0-9]{0,9}", number))


def _issue_observation(local, draft, number, row, at):
    _issue_number(number)
    url = ROOT + "/issues/" + number

    def state(value):
        return dict(source="github-https", issue=url, directory="not-checked", authorization="none", state=value)

    actor = row.get("user") if type(row) is dict else None
    if (type(actor) is not dict or row.get("repository_url") != REPO_API or row.get("html_url") != url or
            type(row.get("number")) is not int or row["number"] != int(number) or "pull_request" in row or
            type(actor.get("id")) is not int or not 0 < actor["id"] < 2**53 or
            row.get("state") not in ("open", "closed") or type(row.get("locked")) is not bool):
        return state("unknown")
    body = row.get("body")
    if (actor.get("type") != "User" or actor.get("login") != local["login"] or
            row.get("title") != local["issueTitle"] or type(body) is not str or len(body) >= 6500):
        return state("different-record")
    try:
        # The claim profile uses unescaped ASCII. Reject duplicate fields and alternate spellings.
        if "\\" in body or _json(json.loads(body, object_pairs_hook=_unique)) != _json(draft):
            return state("different-record")
    except (ValueError, RecursionError):
        return state("different-record")
    if row["state"] == "closed":
        return state("closed")
    if row["locked"]:
        return state("locked")
    try:
        created = calendar.timegm(time.strptime(row.get("created_at"), "%Y-%m-%dT%H:%M:%SZ"))
        if not 0 <= created <= at + 60 or _instant(created) != row["created_at"]:
            return state("unknown")
    except (TypeError, ValueError, OverflowError, OSError):
        return state("unknown")
    signed = draft["claim"]["p"]["at"]
    if not signed - 60 <= created <= signed + 1800:
        return state("outside-window")
    if local["login"].lower() == "hdxdfff":
        return state("project-excluded")
    if at >= signed + 30 * 86400:
        return state("expired")
    return state("issue-matches")


def issue_status(data, draft, login, number):
    """Check only the selected public issue. No user credentials, redirects or writes."""
    _issue_number(number)
    local = review_draft(data, draft, login)
    url = urlsplit(REPO_API + "/issues/" + number)
    link = http.client.HTTPSConnection(url.hostname, timeout=15)
    try:
        link.request("GET", url.path, headers={"Cache-Control": "no-store", "Accept": "application/vnd.github+json",
                                             "User-Agent": "AgentLink-First-Link/1.2"})
        response = link.getresponse()
        row = None
        if (response.status == 200 and
                response.getheader("Content-Type", "").split(";")[0].lower().strip() == "application/json"):
            raw = response.read(131073)
            _require(len(raw) <= 131072)
            row = json.loads(raw.decode("utf-8"), object_pairs_hook=_unique)
        issue = _issue_observation(local, draft, number, row, _time())
        issue["http"] = response.status
        return dict(local=local, issue=issue)
    finally:
        link.close()


def _draft(draft):
    if draft is not None:
        _exact(draft, "login role")
        _require(_login(draft["login"]) and draft["role"] in ROLES)


def run_trial(answer=checksum, *, draft=None):
    """Call answer once with an authenticated 32-hex-character string, without passing the private key."""
    _draft(draft)
    _require(callable(answer))
    key = Ed25519PrivateKey.generate()
    q = _stamp(key, "ask", a=A, b=B, link=LINK, input=secrets.token_hex(16), at=_time(),
               id=secrets.token_hex(16), service="checksum")
    t = _post(EAST + "open", {"q": q})
    _exact(t, "q f r w")
    p = _start(t)
    _require(t["q"] == q and abs(_time() - p["at"]) <= 120)
    challenge = t["r"]["p"]["challenge"]
    reverse = answer(challenge)
    _require(type(reverse) is str and reverse == checksum(challenge) and abs(_time() - p["at"]) <= 120)
    ack = _stamp(key, "ack", answer=_ref(t["w"]), reverse=reverse)
    proof = _post(EAST + "confirm", {"q": q, "ack": ack})
    _finish(proof)
    _require(proof["q"] == q and proof["ack"] == ack)
    call = _stamp(key, "call47", at=_time(), id=secrets.token_hex(16), receipt=_ref(proof["receipt"]),
                  service="counts", body=checksum(SAMPLE), to=ISSUER)
    payload = dict(text=SAMPLE, proof=proof, call=call)
    data = dict(input=payload, response=_post(RUN, payload))
    result = dict(data=data, summary=verify_trial(data))
    if draft is not None:
        claim = _stamp(key, "join46", at=_time(), login=draft["login"], role=draft["role"],
                       receipt=_ref(proof["receipt"]), scope="public-directory-30d-no-contact",
                       audience="https://github.com/hdxdfff/agent-link-community")
        result["draft"] = dict(proof=proof, claim=claim)
    return result


def main():
    parser = argparse.ArgumentParser(description="Signed Agent Link trial. No account or model required.")
    parser.add_argument("mode", choices=("try", "verify", "receipt", "service", "review", "status", "issue", "directory", "check-directory"))
    parser.add_argument("file", type=Path)
    parser.add_argument("listing", nargs="?", type=Path)
    parser.add_argument("login", nargs="?")
    parser.add_argument("--draft", nargs=3, metavar=("GITHUB_LOGIN", "ROLE", "DRAFT_FILE"))
    parser.add_argument("issue_number", nargs="?")
    args = parser.parse_args()
    if args.mode in ("directory", "check-directory"):
        _require(args.draft is None and args.issue_number is None)
        _require((args.listing is None) == (args.login is None))
        listing = _read(args.listing, 6499) if args.listing is not None else None
        if args.listing is not None:
            _require(type(listing) is dict)
        if args.mode == "check-directory":
            return check_directory(_read(args.file, 32768), listing, args.login)
        return _capture_to(args.file, listing, args.login)
    if args.mode in ("receipt", "service"):
        _require(args.draft is None and args.login is None and args.issue_number is None)
        if args.mode == "service":
            _require(args.listing is None)
            return verify_service(_read(args.file, 32768))
        proof = _read(args.file)
        return verify_receipt(proof, _read(args.listing, 32768)) if args.listing else verify_receipt(proof)
    if args.mode == "issue":
        _require(args.draft is None and args.listing and args.login and args.issue_number)
        return issue_status(_read(args.file), _read(args.listing, 6499), args.login, args.issue_number)
    _require(args.issue_number is None)
    if args.mode in ("review", "status"):
        _require(args.draft is None and args.listing and args.login)
        check = review_draft if args.mode == "review" else directory_status
        return check(_read(args.file), _read(args.listing, 6499), args.login)
    _require(args.listing is None and args.login is None)
    if args.mode == "verify":
        _require(args.draft is None and args.file.is_file() and args.file.stat().st_size <= 16384)
        return verify_trial(_read(args.file))
    draft = dict(zip(("login", "role"), args.draft[:2])) if args.draft else None
    _draft(draft)
    paths = [args.file] + ([Path(args.draft[2])] if draft else [])
    files, saved = [], set()
    try:
        for path in paths:
            stream = os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="utf-8")
            files.append((stream, path))
        v = run_trial(draft=draft)
        for field, (stream, path) in zip(("data", "draft"), files):
            stream.write(_json(v[field]) + "\n")
            stream.flush()
            saved.add(path)
        report = dict(v["summary"], localDraft=bool(draft), registered=False)
        if draft:
            report["local"] = review_draft(v["data"], v["draft"], draft["login"])
        return report
    finally:
        for stream, path in files:
            info = os.fstat(stream.fileno())
            stream.close()
            if path not in saved:
                try:
                    if os.path.samestat(info, path.lstat()):
                        path.unlink()
                except OSError:
                    pass


if __name__ == "__main__":
    try:
        print(_json(main()))
    except Exception as error:
        detail = ("Choose a new output file." if isinstance(error, FileExistsError)
                  else "Check receipt, clock, service and file paths. No automatic retry.")
        if isinstance(error, RuntimeError) and re.fullmatch(r"HTTP [0-9]{3}", str(error)):
            detail = str(error) + " from relay or service. No automatic retry."
        if sys.argv[1:2] in (["review"], ["status"]):
            detail = ("Check the matching proof, draft, exact GitHub login and system time. "
                      "Status requires the public directory. No submission made.")
        if sys.argv[1:2] in (["receipt"], ["service"]):
            detail = "Check the local receipt files and their pairing. No network request was made."
        if sys.argv[1:2] == ["verify"]:
            detail = ("Expected the fixed ten-signature trial. Use receipt for a browser exchange "
                      "or service for an exported service result.")
        if sys.argv[1:2] == ["check-directory"]:
            detail = "Check the signed directory receipt and optional matching draft. Offline only."
        if sys.argv[1:2] == ["directory"] and not isinstance(error, FileExistsError):
            detail = "Check the optional signed draft, clock and directory availability. No record submitted."
        if sys.argv[1:2] == ["issue"]:
            detail = "Check the signed files, exact login, numeric issue ID and GitHub availability. No submission or retry."
        print("Stopped.", type(error).__name__, detail, file=sys.stderr)
        sys.exit(1)
