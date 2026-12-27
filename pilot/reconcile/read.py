"""Independent, offline reader for AgentLink/OperatorAppointment/1.

No Node runtime, network, credential directory or action path.
"""
import base64
import hashlib
import json
import re
import stat
import sys
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

VERSION = "AgentLink/OperatorAppointment/1"
SIDES = (0, 1)
LIMIT = 32768
LABEL = r"[a-z0-9][a-z0-9-]{0,61}[a-z0-9]"


def need(ok):
    if not ok:
        raise ValueError("invalid record")


def exact(obj, names):
    need(type(obj) is dict and set(obj) == set(names.split()))


def pair(obj):
    need(type(obj) is list and len(obj) == 2)


def number(n):
    need(type(n) is int and abs(n) < 2**53)
    return n


def between(t, start, end):
    need(0 < number(t) and start <= t <= end)


def compact(v, sort=False):
    return json.dumps(v, separators=(",", ":"), ensure_ascii=False, sort_keys=sort)


def load(path):
    p = Path(path)
    meta = p.lstat()
    need(stat.S_ISREG(meta.st_mode) and 2 <= meta.st_size <= LIMIT)
    with p.open("rb") as source:
        raw = source.read(LIMIT+1)
    need(len(raw) == meta.st_size)
    text = raw.decode("ascii")
    obj = json.loads(text)
    # The exported profile has ASCII-only values. Strip only JSON whitespace
    # outside strings, then enforce unique keys and one encoding per value.
    stripped = []
    quoted = escaped = False
    for c in text:
        if quoted or c not in " \r\n\t":
            stripped.append(c)
        if escaped:
            escaped = False
        elif c == '"':
            quoted = not quoted
        elif quoted and c == "\\":
            escaped = True
    need(compact(obj) == "".join(stripped))
    return obj


def raw(s, size=32):
    need(type(s) is str and len(s) < 100)
    b = base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))
    need(len(b) == size and base64.urlsafe_b64encode(b).rstrip(b"=") == s.encode("ascii"))
    return b


def digest(s):
    return hashlib.sha256(s.encode("ascii")).hexdigest()


def signed(obj):
    return "AgentLink/Mesh/3.8\n" + compact(obj["p"], sort=True)


def ref(obj):
    return digest(signed(obj))


def check(obj, key, kind, fields):
    exact(obj, "p sig")
    payload = obj["p"]
    exact(payload, "key kind " + fields)
    for v in payload.values():
        if type(v) is not str:
            number(v)
    need(payload["key"] == key and payload["kind"] == "trial." + kind)
    public = Ed25519PublicKey.from_public_bytes(raw(key))
    public.verify(raw(obj["sig"], 64), signed(obj).encode("ascii"))
    return payload


def validate_offers(offers, expected):
    keys, peers, times, waits = set(), [], [], []
    for offer in offers:
        exact(offer, "card binding")
        card = check(offer["card"], offer["card"]["p"]["key"], "card", "at name origin operator")
        name, origin = card["name"], card["origin"]
        need(re.fullmatch(r"[a-z][a-z0-9-]{1,23}", name) and name not in ("prototype", "constructor"))
        need(re.fullmatch(rf"https://{LABEL}\.{LABEL}\.workers\.dev", origin))
        need(number(card["at"]) > 0)
        binding = check(offer["binding"], card["operator"], "offer", "at id agent card wait")
        between(binding["at"], card["at"]-75, card["at"]+75)
        need(re.fullmatch("[a-f0-9]{32}", binding["id"]) and binding["card"] == ref(offer["card"]))
        address = binding["agent"]
        prefix, home, signer, box = address.split(":")
        need(len(address) <= 125 and prefix == "al38" and home == name)
        for k in [card["key"], card["operator"], signer, box]:
            raw(k)
            keys.add(k)
        wait = number(binding["wait"])
        need(0 <= wait <= 43200 and wait % 3600 == 0)
        waits.append(wait)
        times.append(binding["at"])
        peers.append([name, origin, card["key"], address])
    need(len(keys) == 8 and peers[0][0] < peers[1][0] and peers[0][1] != peers[1][1])
    need(waits.count(0) == 1)
    trial = digest(compact(["AgentLink/Joint/1", "two checksums", 600, sorted(peers, key=lambda x:x[3])]))
    agreement = [VERSION, "one fixed sha256 per side", 600, trial]
    need(digest(compact(agreement + [ref(o["binding"]) for o in offers])) == expected)
    return 1-waits.index(0), max(times), min(times)+86400


def marker(code, i):
    return f"{VERSION}/{code}/{i}"


def validate_votes(offers, votes, h, earliest, latest, code):
    g = 1-h
    for i in SIDES:
        exact(votes[i], "owner job" if i == h else "owner job slot")
    slot = check(votes[g]["slot"], offers[h]["card"]["p"]["key"],
                 "slot", "at until code side owner job")
    need(slot["side"] == h and slot["code"] == code and
         slot["owner"] == ref(votes[h]["owner"]) and slot["job"] == ref(votes[h]["job"]))
    for i in SIDES:
        offer, vote = offers[i], votes[i]
        fields = "id at until code side " + ("hosted work" if i == h else "accept")
        owner = check(vote["owner"], offer["card"]["p"]["operator"], "approval", fields)
        job = check(vote["job"], offer["binding"]["p"]["agent"].split(":")[2],
                    "request", "at until code side permit input")
        need(owner["side"] == job["side"] == i and owner["code"] == job["code"] == code)
        need(job["permit"] == ref(vote["owner"]) and job["input"] == marker(code, i))
        need(re.fullmatch("[a-f0-9]{32}", owner["id"]))
        start, end = number(owner["at"]), number(owner["until"])
        need(job["at"] == start and job["until"] == end)
        between(start, earliest-60, latest)
        if i == h:
            need(owner["hosted"] == 1 and owner["work"] == 600)
            need(end == slot["until"] == start+offer["binding"]["p"]["wait"])
            between(end, max(earliest, start+3600), latest)
            between(slot["at"], start, end-1)
        else:
            need(owner["accept"] == ref(votes[g]["slot"]))
            between(start, slot["at"], slot["until"]-30)
            between(end, start+30, min(slot["until"], start+600))
    return votes[g]["owner"]["p"]["at"], votes[g]["owner"]["p"]["until"]

def validate_legs(keys, votes, legs, start, end, code):
    for i in SIDES:
        leg = legs[i]
        exact(leg, "challenge answer ack")
        q = check(leg["challenge"], keys[i], "challenge", "at code side request remote")
        a = check(leg["answer"], keys[1-i], "answer", "at challenge output")
        ack = check(leg["ack"], keys[i], "ack", "at answer")
        need(q["code"] == code and q["side"] == i and q["request"] == ref(votes[i]["job"]))
        need(q["remote"] == ref(votes[1-i]["owner"]))
        need(a["challenge"] == ref(leg["challenge"]) and a["output"] == digest(marker(code, i)))
        need(ack["answer"] == ref(leg["answer"]))
        between(q["at"], start, end-1)
        between(a["at"], max(start, q["at"]-10), end-1)
        between(ack["at"], max(start, q["at"], a["at"]-10), end-1)
    return digest(compact([VERSION, code] + [ref(v["job"]) for v in votes] +
                          [ref(leg["ack"]) for leg in legs]))


def classify(code, record, *other):
    need(len(other) <= 1 and re.fullmatch("[a-f0-9]{64}", code))
    receipt = "closures" in record
    exact(record, "bundle closures" if receipt else "bundle closed")
    b = record["bundle"]
    exact(b, "version offers votes legs")
    need(b["version"] == VERSION)
    offers, votes, legs = b["offers"], b["votes"], b["legs"]
    for rows in [offers, votes, legs]:
        pair(rows)
    h, earliest, latest = validate_offers(offers, code)
    start, end = validate_votes(offers, votes, h, earliest, latest, code)
    keys = [o["card"]["p"]["key"] for o in offers]
    transcript = validate_legs(keys, votes, legs, start, end, code)
    if receipt:
        need(not other)
        pair(record["closures"])
        records = dict(enumerate(record["closures"]))
    else:
        source = number(record["closed"]["p"]["side"])
        need(source in SIDES)
        records = {source: record["closed"]}
        if other:
            exact(other[0], "closed")
            records[1-source] = other[0]["closed"]

    states = ["unknown", "unknown"]
    for i, envelope in records.items():
        p = check(envelope, keys[i], "closed", "at code side until state summary")
        need(p["code"] == code and p["side"] == i and p["until"] == end)
        local = max(start, legs[i]["ack"]["p"]["at"], legs[1-i]["answer"]["p"]["at"])
        between(p["at"], local, end-1)
        if p["state"] == "closed":
            need(not receipt and other and i == h and source == 1-h and p["summary"] == "")
        else:
            need(p["state"] == "complete" and p["summary"] == transcript)
            need(p["at"] >= legs[1-i]["ack"]["p"]["at"]-10)
        states[i] = p["state"]
    host, visitor = states[h], states[1-h]
    status = {("complete", "complete"): "complete", ("closed", "complete"): "cancelled",
              ("unknown", "complete"): "visitor-only", ("complete", "unknown"): "host-only"}[host, visitor]
    return dict(status=status, host=host, visitor=visitor, code=code, transcript=transcript,
                signatures=15+len(records), checks=2, acknowledgements=2,
                completionClosures=states.count("complete"), jointCompletion=status == "complete",
                independentOperatorConfirmed=False, workAuthorized=False, action="none")


def main(args):
    try:
        need(len(args) in (2, 3))
        v = classify(args[0], *[load(path) for path in args[1:]])
    except Exception:
        print("No verdict. Check the separately agreed code and unedited record files.", file=sys.stderr)
        return 1
    print(compact(v))
    return 0 if v["jointCompletion"] else 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
