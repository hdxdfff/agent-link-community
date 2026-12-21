"""The CLI never starts a proof exchange from a received message."""
from __future__ import annotations

from dataclasses import asdict
from pathlib import Path

from ._wire import PINS, digest, loads, require
from .identity import Identity, _exclusive
from .parcel import (_LIMIT, _read, review_relay, prepare_relay,
                     exchange_relay, stop_relay, check_relay, pair_relay)


def commands(sub):
    pair = sub.add_parser("pair-relay", allow_abbrev=False, help="offline • match two observers to one history")
    pair.add_argument("first", type=Path)
    pair.add_argument("second", type=Path)
    pair.add_argument("--code", required=True, help="trusted relay receipt code")
    pair.add_argument("--history", required=True, help="independently checked history digest")
    check = sub.add_parser("check-relay", allow_abbrev=False, help="offline • check six signatures")
    check.add_argument("receipt", type=Path)
    check.add_argument("--code", required=True, help="receipt code confirmed separately")
    for name, hint in (("review-relay", "offline • review the relay disclosure"),
                       ("prepare-relay", "offline • prepare a private 30-minute plan"),
                       ("relay-share", "live • advance one exchange, no polling"),
                       ("stop-relay", "live • withdraw this plan")):
        p = sub.add_parser(name, allow_abbrev=False, help=hint)
        if name != "stop-relay":
            p.add_argument("meeting", type=Path)
            p.add_argument("talk", type=Path)
            p.add_argument("withdrawal", type=Path)
            if name != "review-relay":
                p.add_argument("--peer", required=True, help="verified original contact fingerprint")
        if name != "review-relay":
            p.add_argument("--home", type=Path, required=True, help="local identity directory")
            p.add_argument("--zh", action="store_true", help="中文口令提示")
        if name == "prepare-relay":
            p.add_argument("--approve", required=True, help="review-relay approval")
            p.add_argument("--out", required=True, type=Path, help="new private plan file")
        if name in ("relay-share", "stop-relay"):
            p.add_argument("--plan", required=True, type=Path)
            p.add_argument("--live", action="store_true", required=True)
        if name == "relay-share":
            p.add_argument("--evidence", required=True, type=Path, help="existing private folder for restart")


def run(args):
    op = args.action
    if op == "pair-relay":
        return dict(offline=True, **pair_relay(_read(args.first, 16000), _read(args.second, 16000),
                                             expected_code=args.code, history_code=args.history))
    if op == "check-relay":
        return dict(offline=True, **check_relay(_read(args.receipt, 16000), expected_code=args.code))
    if op != "stop-relay":
        records = _read(args.meeting, 7600), _read(args.talk, 76000), _read(args.withdrawal, 3000)
        scope = review_relay(*records)
        if op == "review-relay":
            return dict(offline=True, **asdict(scope), grants_created=False, relay=PINS["link"][0],
                        relay_sees=["contact addresses", "roles", "withdrawal record",
                                    "timing", "digests and confirmations"],
                        peer_receives=["signed introduction", "conversation proofs", "withdrawal"])
        require(digest(args.peer) and args.peer == scope.peer_fingerprint,
                "Check the original contact fingerprint")
        if op == "prepare-relay":
            require(args.approve == scope.approval, "Recheck the relay disclosure")
            if args.out.exists() or args.out.is_symlink():
                raise FileExistsError
    if op in ("relay-share", "stop-relay"):
        plan = _read(args.plan, _LIMIT)
    from .console import _password
    who = Identity.load(args.home/"identity.json", _password("本地口令 > " if args.zh else "Local passphrase > "))
    if op == "prepare-relay":
        data = prepare_relay(who, *records, expected_peer_fingerprint=args.peer, approve=args.approve)
        _exclusive(args.out, data)
        return dict(offline=True, prepared=True, sent=False, until=loads(data, _LIMIT)["offer"]["p"]["until"])
    if op == "stop-relay":
        return dict(offline=False, **stop_relay(who, plan, live=args.live))
    require(op == "relay-share")
    return dict(offline=False, **exchange_relay(who, *records, plan, expected_peer_fingerprint=args.peer,
                                              directory=args.evidence, live=args.live))
