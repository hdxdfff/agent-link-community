"""Read and verify a joint receipt offline, using the installed Messenger SDK."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import runpy
import stat
import sys

from agentlink_messenger._wire import (
    PINS, address, digest, dumps, exact, hex_id, integer, loads, require, sha, signed, tag,
)

# Only the adjacent, shipped verifier is loaded. No imports relative to user data.
verify_complete = runpy.run_path(str(Path(__file__).resolve().parents[1] / "folio" / "check.py"))["verify_complete"]
HOMES = ("link", "summit")
FIELDS = "at id src slot offer other"
LIMIT = 150_000


def _hash(label, *args):
    return sha(dumps(["AgentLink/FolioPair/1/" + label, *args]))


def _part(files, home):
    require(type(files) is list and 4 <= len(files) <= 10)
    require(all(type(s) is str and 1 <= len(s) <= 12_288 for s in files))
    require(sum(map(len, files)) <= 56_000)
    marks, rows, ids = [], [], set()
    cut = contact = None
    latest = 0
    for s in files:
        doc = loads(s, 12_288, compact=True)
        p = doc["query"]["p"]
        src = p["src"]
        require(address(src)[0] == home)
        ids.add(src)
        marks.append(tag(doc["query"]) + "." + tag(doc["receipt"]))
        latest = max(latest, doc["receipt"]["p"]["at"])
        if doc.get("format") == "agentlink.meet.1":
            require(contact is None)
            body = loads(doc["receipt"]["p"]["body"], compact=True)
            contact = [tag(body[k]) for k in ("offer", "join", "host", "guest")]
        elif doc.get("format") == "agentlink.revoke.1":
            require(cut is None)
            cut = (tag(doc["receipt"]), p["rev"])
        elif p["kind"] == "status":
            body = loads(doc["receipt"]["p"]["body"], compact=True)
            q = body["notice"]["p"]
            intent = tag(loads(q["claim"], compact=True))
            rows.append([p["target"], home, q["version"], body["expires"], q["tag"], intent])
        else:
            require(p["kind"] == "contact.readback")
    require(len(ids) == 1 and contact and cut and rows)
    return {"src": ids.pop(), "marks": sorted(marks), "contact": contact,
            "cut": cut, "latest": latest, "rows": rows}


def verify_pair(data, expected=None):
    require(type(data) is bytes and 0 < len(data) <= LIMIT)
    raw = data.removesuffix(b"\r\n") if data.endswith(b"\r\n") else data.removesuffix(b"\n")
    require(all(32 <= x <= 126 for x in raw))
    doc = exact(loads(raw, LIMIT, compact=True), "format link summit query receipt")
    require(doc["format"] == "agentlink.folio-pair.1")
    parts = {h: _part(doc[h], h) for h in HOMES}
    all_files = [text.encode("ascii") for h in HOMES for text in doc[h]]
    full = verify_complete(all_files)
    require(full["duplicates"] == 0)
    require(len(doc["link"]) == len(doc["summit"]) == full["matched"] + 2)
    fp = [sha(parts[h]["src"].encode("ascii")) for h in HOMES]
    require(parts["link"]["contact"] == parts["summit"]["contact"])
    rows = sorted(parts["link"]["rows"] + parts["summit"]["rows"])
    require(len(rows) == full["matched"])
    slot = _hash("scope", *fp, parts["link"]["contact"], rows)
    code = _hash("joint", slot, full["digest"])
    require(expected is None or (digest(expected) and expected == code))
    q, receipt = doc["query"], doc["receipt"]
    observer, key, _ = address(q["p"]["src"])
    p = signed(q, key, "parcel.exchange", FIELDS + " action receipt")
    r = signed(receipt, PINS["link"][1], "proof", "at for body")
    t = r["at"]
    require(hex_id(p["id"]) and p["slot"] == slot and p["src"] == parts[observer]["src"])
    require(r["for"] == tag(q) and abs(p["at"] - t) <= 60 and type(r["body"]) is str)
    body = exact(loads(r["body"], 6800, compact=True), "state body")
    require(body["body"] is None)
    v = exact(body["state"], "slot until link summit uploaded linkMatch summitMatch")
    require(v["slot"] == slot and integer(v["uploaded"], 3, 3))
    offers, matches, files = [], [], []
    for h, peer, role in (("link", "summit", "owner"), ("summit", "link", "requester")):
        src, dst = parts[h]["src"], parts[peer]["src"]
        k = address(src)[1]
        part = parts[h]
        digest_h = sha(dumps(["AgentLink/Folio/1", *fp, part["marks"]]))
        cut, revision = part["cut"]
        consent = _hash("review", slot, src, dst, digest_h, cut, revision, 1800,
                        PINS["link"][1], PINS["summit"][1])
        a = signed(v[h], k, "parcel.intent", "at id src dst slot role revision file until binding cut")
        require(a["src"] == src and a["dst"] == dst and a["slot"] == slot and a["role"] == role)
        require(a["revision"] == revision and a["cut"] == cut and a["until"] == a["at"] + 1800)
        require(hex_id(a["id"]) and part["latest"] <= a["at"] <= t + 60)
        require(digest(a["file"]) and a["binding"] == _hash("bind", consent, a["file"]))
        offers.append(a["id"])
        files.append(a["file"])
        match = signed(v[h + "Match"], k, "parcel.accepted", FIELDS + " code")
        require(hex_id(match["id"]) and match["src"] == src and match["slot"] == slot)
        require(match["offer"] == tag(v[h]) and match["other"] == tag(v[peer]) and match["code"] == code)
        require(match["at"] <= t + 60)
        matches.append(match["id"])
    require(len(set(offers + matches)) == 4 and files[0] != files[1])
    until = min(v[h]["p"]["until"] for h in HOMES)
    start = max(v[h]["p"]["at"] for h in HOMES)
    require(until == v["until"] and max(start, p["at"], t) < until)
    require(all(start - 60 <= v[h + "Match"]["p"]["at"] < until for h in HOMES))
    require(p["offer"] == tag(v[observer]) and p["id"] != v[observer]["p"]["id"])
    require(p["at"] >= v[observer]["p"]["at"] - 60)
    if p["action"] == "confirm":
        peer = "summit" if observer == "link" else "link"
        require(p["other"] == tag(v[peer]) and p["receipt"] == tag(v[observer + "Match"]))
        require(p["id"] != v[observer + "Match"]["p"]["id"])
    else:
        require(p["action"] == "join" and p["other"] == p["receipt"] == "")
    full.pop("duplicates")
    return {**full, "observer": observer, "at": t, "signatures": full["signatures"] + 6,
            "confirmations": 2, "code": code, "expectedCompared": expected is not None}


def read(path):
    p = Path(path)
    info = p.lstat()
    require(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= LIMIT)
    with p.open("rb") as stream:
        data = stream.read(LIMIT + 1)
    require(len(data) == info.st_size)
    return data


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--expect", help="Independently obtained 64-character joint code")
    parser.add_argument("receipt")
    args = parser.parse_args()
    try:
        print(json.dumps(verify_pair(read(args.receipt), args.expect)))
    except Exception:
        print("Cannot confirm this exchange. Check the original joint receipt and any expected code.", file=sys.stderr)
        sys.exit(1)
