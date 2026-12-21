"""Local-only review, write-once disclosure and comparison. Never starts a client."""
from __future__ import annotations

from dataclasses import asdict
from pathlib import Path

from ._wire import digest, require
from .identity import Identity, _exclusive
from .meeting_console import _read
from .proof_share import MAX_SHARE_BYTES, match_share, review_share, seal_share


def commands(sub):
    for name, hint in (("review-share", "review three originals without a key"),
                       ("seal-share", "approve and seal for one original contact"),
                       ("match-share", "compare one sealed disclosure to your own originals")):
        p = sub.add_parser(name, allow_abbrev=False, help="offline • "+hint)
        p.add_argument("meeting", type=Path)
        p.add_argument("talk", type=Path)
        p.add_argument("withdrawal", type=Path)
        if name != "review-share":
            p.add_argument("--home", type=Path, required=True, help="original local identity directory")
            p.add_argument("--peer", required=True, help="full fingerprint confirmed separately")
            p.add_argument("--zh", action="store_true", help="中文口令提示")
        if name == "seal-share":
            p.add_argument("--approve", required=True, help="review-share approval for these exact files")
            p.add_argument("--out", type=Path, required=True, help="new sealed file")
        if name == "match-share":
            p.add_argument("--in", dest="incoming", type=Path, required=True, help="received sealed file")


def run(args):
    original = (_read(args.meeting, 7600), _read(args.talk, 76000), _read(args.withdrawal, 3000))
    review = review_share(*original)
    result = dict(offline=True, historical=True, grants_created=False, current_grants_checked=False,
                  model_verified=False, independent_operators_verified=False)
    if args.action == "review-share":
        return {**result, "discloses": ["signed introduction", "conversation proofs", "withdrawal",
                "both public addresses", "timings and message references"], **asdict(review)}
    require(digest(args.peer) and review.peer_fingerprint == args.peer,
            "Check the independently verified contact fingerprint")
    if args.action == "seal-share":
        require(review.approval == args.approve, "Recheck the local disclosure")
        if args.out.exists() or args.out.is_symlink():
            raise FileExistsError
    else:
        incoming = _read(args.incoming, MAX_SHARE_BYTES)
    from .console import _password
    who = Identity.load(args.home/"identity.json", _password("本地口令 > " if args.zh else "Local passphrase > "))
    if args.action == "seal-share":
        data = seal_share(who, *original, expected_peer_fingerprint=args.peer, approve=args.approve)
        _exclusive(args.out, data)
        return {**result, "sealed": True, "sent": False, "bytes": len(data)}
    checked = match_share(who, *original, incoming, expected_peer_fingerprint=args.peer)
    return {**result, "matched": True, **asdict(checked)}
