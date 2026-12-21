"""Foreground client for one independently approved receipt exchange."""
from __future__ import annotations

import os
from dataclasses import asdict
from pathlib import Path
import stat
import time

from ._wire import PINS, clock, digest, integer, require
from .client import Messenger
from .folio import LIMIT, review_folio, verify_folio, verify_folio_pair, match_folio_pairs
from .folio_session import FolioSession
from .folio_collect import collect_folio
from .identity import Identity, _exclusive


def commands(sub):
    p = sub.add_parser("folio", allow_abbrev=False,
                       help="compare and exchange browser or SDK receipts without reopening chat")
    modes = p.add_subparsers(dest="folio_command", required=True)
    descriptions = {
        "collect": "live • export your already signed reads for a text grant before withdrawal",
        "review": "offline • verify only your local selection",
        "compare": "offline • check both sets of original receipts",
        "verify": "offline • check a joint download, or two views with --expect",
        "prepare": "offline • save a 30-minute sealed exchange in the existing journal",
        "status": "offline • inspect your local checkpoint",
        "advance": "live • exchange approved records and attest a match",
        "stop": "live • request withdrawal of the selected exchange",
        "reconcile": "live • query after a stop raced with a confirmation",
        "export": "offline • save the verified joint receipt unencrypted",
        "clear": "offline • forget one finished, stopped or expired checkpoint",
    }
    for name, text in descriptions.items():
        cmd = modes.add_parser(name, allow_abbrev=False, help=text, description=text)
        if name in ("review", "verify", "compare", "prepare"):
            cmd.add_argument("files", nargs="+", type=Path, help="original unedited JSON files")
        if name in ("verify", "compare"):
            cmd.add_argument("--expect", help="independently obtained complete verification code")
        if name in ("verify", "compare", "review"):
            continue
        cmd.add_argument("--home", required=True, type=Path, help="your existing identity and journal")
        cmd.add_argument("--zh", action="store_true", help="中文口令提示")
        if name == "collect":
            cmd.add_argument("--with", dest="contact", required=True, help="original saved contact")
            cmd.add_argument("--meeting", type=Path, required=True, help="your own saved introduction receipt")
            cmd.add_argument("--revision", type=int, required=True, help="active local text grant revision")
            cmd.add_argument("--out", type=Path, required=True, help="new private directory for unencrypted receipts")
            selection = cmd.add_mutually_exclusive_group(required=True)
            selection.add_argument("--id", action="append", help="repeat for 2–8 specific full message IDs")
            selection.add_argument("--all", action="store_true", help="all 2–8 messages in this local grant window")
            cmd.add_argument("--live", action="store_true", required=True)
        elif name == "prepare":
            cmd.add_argument("--with", dest="contact", required=True, help="the original local contact label")
            cmd.add_argument("--peer", required=True, help="independently verified contact fingerprint")
            cmd.add_argument("--approve", required=True, help="approval from your own offline review")
        else:
            cmd.add_argument("--slot", required=True, help="the full original local exchange ID")
        if name in ("advance", "stop", "reconcile"):
            cmd.add_argument("--live", action="store_true", required=True)
        if name == "advance":
            cmd.add_argument("--wait", type=int, default=0, help="foreground seconds, 0–300, at most ten visits")
        if name == "clear":
            cmd.add_argument("--forget-local-copy", action="store_true", required=True)
        if name == "export":
            cmd.add_argument("--out", required=True, type=Path, help="new private .folio-pair.json")


def _read(path: Path, size: int) -> bytes:
    """Bound reads and refuse redirected inputs before touching a vault."""
    info = path.lstat()
    require(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= size)
    fd = os.open(path, os.O_RDONLY | getattr(os, "O_BINARY", 0) |
                 getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0))
    with os.fdopen(fd, "rb") as stream:
        actual = os.fstat(fd)
        require(stat.S_ISREG(actual.st_mode) and os.path.samestat(info, actual) and info.st_size == actual.st_size)
        result = stream.read(size + 1)
        require(len(result) == info.st_size)
        return result


def _advance(session, seconds, live):
    """A network error returns control to the owner, with the checkpoint intact."""
    require(integer(seconds, 0, 300))
    end = time.monotonic()+seconds
    for visit in range(10):
        out = session.advance(live=live)
        if out["phase"] not in ("waiting", "uploaded", "accepted") or visit == 9:
            return out
        if out["until"]-clock() < 17 or end-time.monotonic() < 15:
            return out
        time.sleep(15)
        if time.monotonic() >= end:
            return out
    raise AssertionError


def run(args):
    op = args.folio_command
    if op == "verify":
        require(1 <= len(args.files) <= 2, "Select one or two joint downloads")
        if len(args.files) == 1:
            return verify_folio_pair(_read(args.files[0], LIMIT), expected_code=args.expect)
        require(digest(args.expect), "Obtain the full joint code separately for a two-sided comparison")
        return match_folio_pairs(*[_read(p, LIMIT) for p in args.files], expected_code=args.expect)
    if op == "compare":
        require(8 <= len(args.files) <= 52)
        return verify_folio([_read(p, 12_288) for p in args.files], expected=args.expect)
    if op == "collect":
        if args.out.exists() or args.out.is_symlink():
            raise FileExistsError
        meeting = _read(args.meeting, 7600)
    elif op in ("review", "prepare"):
        paths = args.files
        if len(paths) == 1 and not paths[0].is_symlink() and paths[0].is_dir():
            folder = paths[0]
            paths = []
            for entry in folder.iterdir():
                require(entry.name.endswith(".json") and len(paths) < 10,
                        "Use a separate directory containing only your original receipt files")
                paths.append(entry)
        require(4 <= len(paths) <= 10, "Select four to ten of your own original receipts")
        files = [_read(p, 12_288) for p in paths]
        scope = review_folio(files)
        if op == "review":
            return dict(offline=True, **asdict(scope), grants_created=False, relay=PINS["link"][0],
                        relay_sees=["public addresses", "signed withdrawal", "timing", "digests", "confirmations"],
                        peer_receives=["signed introduction", "message receipts", "withdrawal"],
                        archive_encrypted=False)
        require(args.peer == scope.peer_fingerprint and args.approve == scope.approval,
                "Compare the full original fingerprint and approve your exact local selection")
    else:
        require(digest(args.slot), "Use the full local slot from review")
    if op == "advance":
        require(integer(args.wait, 0, 300), "Use 0 to 300 seconds")
    if op == "export" and (args.out.exists() or args.out.is_symlink()):
        raise FileExistsError
    from .console import _password
    journal = args.home/"journal.sqlite"
    require(not args.home.is_symlink() and journal.is_file() and not journal.is_symlink(),
            "Choose the existing home that saved this contact")
    who = Identity.load(args.home/"identity.json", _password("本地口令 > " if args.zh else "Local passphrase > "))
    with Messenger(who, journal=journal) as api:
        if op == "collect":
            data = collect_folio(api, args.contact, meeting, revision=args.revision, message_ids=args.id or (),
                                 all_messages=args.all, live=args.live)
            args.out.mkdir(mode=0o700)
            for name, content in data.items():
                _exclusive(args.out/name, content)
            return dict(saved=len(data), messages=len(data)-1, encrypted=False, grant_changed=False,
                        next="Both parties should collect before either revokes. Save your withdrawal in this folder.")
        if op == "prepare":
            s = FolioSession.prepare(api, args.contact, files, expected_peer_fingerprint=args.peer, approve=args.approve)
            return dict(offline=True, **s.status())
        s = FolioSession(api, args.slot)
        if op == "status":
            return dict(offline=True, **s.status())
        if op == "advance":
            return _advance(s, args.wait, args.live)
        if op == "stop":
            return s.stop(live=args.live)
        if op == "reconcile":
            return s.reconcile(live=args.live)
        if op == "clear":
            require(args.forget_local_copy is True)
            s.clear(confirm_slot=args.slot)
            return dict(offline=True, cleared=True, remote_recall=False)
        require(op == "export")
        doc = s.export()
        result = verify_folio_pair(doc)
        _exclusive(args.out, doc)
        return dict(**result, saved=True, encrypted=False)
