"""Verify Agent Link's original 168-hour study without Node, a login or a checkout.

Python 3.10+ and cryptography or PyNaCl. Files are historical. Only --live reads the
public report. This reader cannot start, retry or repair an observation.
"""
from __future__ import annotations

import argparse
import base64
from datetime import datetime, timezone
import hashlib
from http.client import HTTPException
import json
from pathlib import Path
import re
import sys
import time
import urllib.error
import urllib.request

try:
    from cryptography.exceptions import InvalidSignature
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
    BACKEND = "cryptography"
except ModuleNotFoundError as exc:
    if exc.name != "cryptography":
        raise
    try:
        from nacl.exceptions import BadSignatureError as InvalidSignature
        from nacl.signing import VerifyKey
    except ModuleNotFoundError:
        raise SystemExit("Use an environment with cryptography or PyNaCl.") from None
    BACKEND = "PyNaCl"


URL = "https://agent-link-42-week.agentlink-lab.workers.dev/v1/study"
RUN = "7d25af01169c2f78efbd725a904012f5"
START = 1798271220006
HOUR = 3600000
LAST = 168
LIMIT = 512 * 1024
BEACON = "-utx0ol3ApDmz1QCVzwvqcHar5pyFxpdjA0PHa1pB0c"
LINK = "1e69dded773d5b16318d43dbd1a34463"
RELAYS = {
    "east": ("dr060K2KJnl_bKyI0o6PgmKZp8kZs5-TxJF_L8kCdtA",
             "KAqHr1owQD8_ZKtCwX3MCiP9BP_HXIghkzZOhcOpWuo"),
    "west": ("9-WX-xjmIzf8TP0XJXbbZct9xQu-2i-WrxmfNM1fs6A",
             "JTYvG8wlfM2dHDVBrLFc_dRZNYbhG0EERq7brnMPsG8"),
}
# SHA-256 over sorted, whitespace-free JSON of the first N rows. Elapsed
# times come from the monitor, not the three Ed25519 signers.
PREFIX = {
    1:  "73874c62e6b6664c2f4084017b86a3d58df345f1ac3396a8ed939f7353e059fb",
    21: "a4f2866a38e2fa3e54b21859be304b08fc4eb4f39bb885ea90ad65321889fe11",
    61: "8c518aa9d677f768c88ba03828429c238fac7694809668aa86ff041334be50fb",
}


class Rejected(ValueError):
    """No valid conclusion can be drawn from this document."""


def require(ok, why):
    if not ok:
        raise Rejected(why)


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("ascii")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def fields(obj, names):
    require(type(obj) is dict and set(obj) == set(names.split()), "unexpected fields")


def unique(pairs):
    out = {}
    for name, value in pairs:
        require(name not in out, "duplicate JSON member")
        out[name] = value
    return out


def integer(v):
    require(type(v) is int and 0 <= v < 2**53, "invalid integer")
    return v


def no_fraction(_):
    raise Rejected("non-integer number")


def parse(data):
    require(type(data) is bytes and 0 < len(data) <= LIMIT, "report size")
    return json.loads(data.decode("utf-8"), object_pairs_hook=unique,
                      parse_constant=no_fraction, parse_float=no_fraction)


def raw(s, size):
    require(type(s) is str and len(s) == (size * 8 + 5) // 6 and
            re.fullmatch(r"[-_A-Za-z0-9]+", s), "invalid encoding")
    b = base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))
    require(len(b) == size and base64.urlsafe_b64encode(b).rstrip(b"=") == s.encode("ascii"),
            "noncanonical encoding")
    return b


def verify(key, signature, prefix, payload):
    public, sig = raw(key, 32), raw(signature, 64)
    message = prefix + canonical(payload)
    try:
        if BACKEND == "cryptography":
            Ed25519PublicKey.from_public_bytes(public).verify(sig, message)
        else:
            VerifyKey(public).verify(message, sig)
    except InvalidSignature:
        raise Rejected("invalid signature") from None


def check_row(row, index, at):
    fields(row, "i at receipt east west state elapsed")
    require(integer(row["elapsed"]) <= 30000, "observation took too long")
    receipt = row["receipt"]
    fields(receipt, "p key signature")
    p = receipt["p"]
    fields(p, "op id digest time")
    expected = digest(f"agent-link/42/week/{RUN}/{index}".encode("ascii"))
    require(receipt["key"] == BEACON and p["op"] == "checksum" and
            p["id"] == expected[:32] and p["digest"] == expected, "wrong receipt")
    require(abs(1000 * integer(p["time"]) - at) <= 30000, "receipt time")
    verify(BEACON, receipt["signature"], b"agent-link-connect/2.2\n", p)

    for side, other in (("east", "west"), ("west", "east")):
        card = row[side]
        fields(card, "p sig")
        c = card["p"]
        fields(c, "node at peer link active until kind key")
        relay, node = RELAYS[side]
        require(c["key"] == relay and c["kind"] == "card" and c["node"] == node and
                c["peer"] == RELAYS[other][0] and c["link"] == LINK and
                integer(c["active"]) == 1, f"{side} binding")
        require(abs(1000 * integer(c["at"]) - at) <= 30000 and
                integer(c["until"]) > c["at"], f"{side} time")
        verify(relay, card["sig"], b"AgentLink/Federation/3.7\n", c)


def iso(ms):
    if ms is None:
        return None
    return datetime.fromtimestamp(ms / 1000, timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def inspect(report, clock=None):
    fields(report, "run start cursor rows next")
    require(report["run"] == RUN and integer(report["start"]) == START, "unexpected study")
    rows = report["rows"]
    require(type(rows) is list and 1 <= len(rows) <= LAST + 1 and
            integer(report["cursor"]) == len(rows), "invalid cursor")
    n = len(rows)
    live = clock is not None
    if live:
        integer(clock)
        require(n >= max(PREFIX), "live report older than the saved checkpoint")
    matched = 0
    for i, row in enumerate(rows):
        require(type(row) is dict and integer(row.get("i")) == i, "missing or reordered slot")
        at = integer(row.get("at"))
        due = START + i * HOUR
        require(at >= due and (not live or at <= clock + 5000), f"slot {i}: invalid start")
        state = row.get("state")
        if state in ("missed", "failed", "interrupted"):
            # An in-flight reservation can be observed before its result commits.
            # Never bless it as a checkpoint; never start another probe.
            raise Rejected(f"slot {i}: {state}")
        require(state == "ok", f"slot {i}: unknown state")
        require(at - due <= 120000, f"slot {i}: late")
        try:
            check_row(row, i, at)
        except Rejected as exc:
            raise Rejected(f"slot {i}: {exc}") from None
        if i + 1 in PREFIX:
            require(digest(canonical(rows[:i + 1])) == PREFIX[i + 1], f"changed prefix at {i + 1}")
            matched = i + 1

    if n == LAST + 1:
        require(report["next"] is None, "alarm still armed")
    else:
        due = START + n * HOUR
        require(integer(report["next"]) == due, "next alarm not on original clock")
        require(not live or clock <= due + 120000, "missing live observation")
    finish = START + LAST * HOUR
    complete = n == LAST + 1 and (not live or clock >= finish)
    elapsed = sorted(r["elapsed"] for r in rows)
    return {
        "run": RUN, "start": iso(START), "finish": iso(finish), "backend": BACKEND,
        "status": "passed" if complete else "running", "snapshotOnly": not live,
        "samples": n, "valid": n, "signatures": 3 * n, "hours": n - 1,
        "next": iso(report["next"]), "last": iso(rows[-1]["at"]), "matched": matched,
        "p50Ms": elapsed[(n - 1) // 2], "p95Ms": elapsed[(95 * n - 1) // 100],
        "maxMs": elapsed[-1],
        "maxDeviationMs": max(r["at"] - START - i * HOUR for i, r in enumerate(rows)),
        "rowDigest": digest(canonical(rows)),
    }


def compare(data, previous=None, clock=None):
    current = parse(data)
    result = inspect(current, clock)
    if previous is not None:
        prior = parse(previous)
        old = inspect(prior)
        n = old["samples"]
        require(n <= result["samples"], "rollback")
        require(canonical(current["rows"][:n]) == canonical(prior["rows"]), "changed prior observation")
        result["matched"] = max(result["matched"], n)
    result["fileDigest"] = digest(data)
    return result


def load(path):
    require(path.is_file() and path.stat().st_size <= LIMIT, "expected a bounded file")
    with path.open("rb") as f:
        return f.read(LIMIT + 1)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if fp is not None:
            fp.close()
        raise Rejected("unexpected redirect")


def live_report():
    req = urllib.request.Request(URL, headers={"Accept": "application/json", "Cache-Control": "no-cache",
                                               "User-Agent": "AgentLink-Study/4.2 (Python verifier)"})
    with urllib.request.build_opener(NoRedirect()).open(req, timeout=15) as response:
        require(response.status == 200 and response.geturl() == URL and
                response.headers.get_content_type() == "application/json", "unexpected public response")
        return response.read(LIMIT + 1)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--live", action="store_true", help="one public GET, check the current clock")
    mode.add_argument("--file", type=Path, help="one historical report, offline only")
    parser.add_argument("--since", type=Path, help="require all rows from this earlier report")
    parser.add_argument("--save", type=Path, help="only with --live, new local file only")
    args = parser.parse_args(argv)
    if args.save and not args.live:
        parser.error("--save requires --live")
    try:
        if args.save:
            require(not args.save.exists() and not args.save.is_symlink(), "destination exists")
        previous = load(args.since) if args.since else None
        if previous is not None:
            inspect(parse(previous))
        data = live_report() if args.live else load(args.file)
        result = compare(data, previous, time.time_ns() // 1_000_000 if args.live else None)
        if args.save:
            with args.save.open("xb") as f:
                f.write(data)
        print(json.dumps(result, sort_keys=True))
        return 0
    except Rejected as e:
        print(json.dumps({"status": "rejected", "reason": str(e)}), file=sys.stderr)
    except urllib.error.HTTPError as e:
        e.close()
        print(json.dumps({"status": "unavailable", "httpStatus": e.code}), file=sys.stderr)
    except (ValueError, OSError, HTTPException, RecursionError, OverflowError):
        print(json.dumps({"status": "unavailable", "reason": "file, transport or JSON"}), file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
