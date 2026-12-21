"""Offline verification and one explicitly requested two-home test."""
from __future__ import annotations

import argparse
from importlib.resources import files
import json
from pathlib import Path
import sqlite3
import sys
import time

from . import (Identity, LinkError, Messenger, Receipt, RelayError, __version__,
               read_receipt, verify_receipt)
from ._wire import dumps, identifier, require, sha
from .identity import _exclusive

_SAMPLE = "2a052124542ce120343cf26fd923794177cc0052bfba62c459c9447d560a9706"


_PHASES = {
    "begin": ("正在为两个临时身份申请授权", "Opening two temporary grants"),
    "granted": ("双方已授权摘要请求与结果", "Both checksum grants active"),
    "listening": ("两条实时连接已就绪，已检查离线收件箱", "Both streams ready and inboxes checked"),
    "request_sent": ("已提交请求，等待对方取件", "Request submitted, awaiting retrieval"),
    "request_read": ("对方已核对并签收请求", "Request checked and acknowledged"),
    "result_sent": ("已提交结果，等待发起方取件", "Result submitted, awaiting retrieval"),
    "result_read": ("发起方已核对摘要并签收", "Digest matched and result acknowledged"),
    "receipts": ("两份已读回执各 4 个签名均通过", "Both read receipts verified with four signatures each"),
    "closed": ("两份临时授权均已关闭", "Both temporary grants closed"),
    "observed": ("双方均已确认请求与回复的对应关系", "Both homes confirmed the request and result link"),
    "paired": ("两份凭证已保存，20 个签名全部通过", "Saved both records and verified all 20 signatures"),
}


class _Progress:
    """Local phase timings only. Never include a message, peer address or key."""

    def __init__(self, zh):
        self._start = time.monotonic_ns()
        self._zh = zh
        self.phases = []

    def __call__(self, phase):
        ms = (time.monotonic_ns() - self._start) // 1_000_000
        self.phases.append({"phase": phase, "elapsed_ms": ms})
        label = _PHASES[phase][0 if self._zh else 1]
        try:
            print(f"[{ms / 1000:6.2f}s] {label}", file=sys.stderr, flush=True)
        except (OSError, ValueError):
            pass  # A closed terminal must not interfere with grant cleanup.


def _silent(phase):
    pass


def _summary(r: Receipt):
    return dict(id=r.id, code=r.code, state=r.state, signatures=r.signatures,
                checked_at=r.checked_at, client_read=r.client_read,
                execution_confirmed=r.execution_confirmed)


def _claim(peer, mid):
    for backoff in (0, 2, 4, 8):
        if backoff:
            time.sleep(backoff)
        incoming = peer.receive()
        if incoming:
            require(len(incoming) == 1 and incoming[0].id == mid)
            return incoming[0]
    raise LinkError("Delivery was not confirmed in the test window. Nothing was resent")


def _arrived(channel, mid):
    received = channel.receive(timeout=18)
    require(len(received) == 1 and received[0].id == mid and channel.hints == 1,
            "A live notification was not confirmed")
    return received[0]


def _exchange(a, b, *, inbox_a=None, inbox_b=None, progress=_silent, checked=False):
    """A fresh, private pair only. Never service a stranger's requests."""
    nonce = identifier()
    req = a.request_checksum(nonce, key="self-check")
    require(req.state in ("queued", "delivered"))
    progress("request_sent")
    call = _claim(b, req.id) if inbox_b is None else _arrived(inbox_b, req.id)
    require(call.kind == "request" and call.value == {"service": "sha256", "nonce": nonce})
    (b.acknowledge_checksum if checked else b.acknowledge)(req.id)
    progress("request_read")
    result = b.reply_checksum(req.id)
    require(result.state in ("queued", "delivered"))
    progress("result_sent")
    answer = _claim(a, result.id) if inbox_a is None else _arrived(inbox_a, result.id)
    require(answer.kind == "result" and answer.parent == req.id)
    require(answer.value == {"digest": sha(nonce.encode("ascii"))})
    (a.acknowledge_checksum if checked else a.acknowledge)(answer.id)
    progress("result_read")
    left, right = a.status(req.id), b.status(answer.id)
    require(left.sender == right.recipient and right.sender == left.recipient)
    require(all(r.client_read and r.signatures == 4 for r in (left, right)))
    progress("receipts")
    return left, right


def _close(peer):
    """Only a fresh test grant can be closed, even after a lost allow reply."""
    try:
        # revoke already verifies the current signed grant and matches the
        # exact mask and revision. Only a fresh trial uses revision one.
        peer.revoke(revision=1)
    except LinkError:
        pass  # Check whether the operation arrived. Do not re-post.
    g = peer.grant()
    require(g.rev in (0, 2) and not g.mask and not g.until)
    return g.rev


def _realtime(a, b, *, progress=_silent, checked=False):
    """Subscribe first, drain the empty inbox, then require two signed hints."""
    with a.listen(seconds=300, reconnects=0, checks=2) as client, \
            b.listen(seconds=300, reconnects=0, checks=2) as service:
        require(not client.receive() and not service.receive())
        progress("listening")
        request, result = _exchange(a, b, inbox_a=client, inbox_b=service, progress=progress, checked=checked)
        require(all(channel.hints == 1 and channel.connections == 1 and channel.checks == 2
                    for channel in (client, service)))
        return request, result


def _run(peers, *, realtime=False, progress=_silent, capture=None):
    closed = []
    progress("begin")
    try:
        for p in peers:
            g = p.allow(seconds=600)
            require(g.rev == 1 and g.mask == 12)
        progress("granted")
        exchange = _realtime if realtime else _exchange
        receipts = exchange(*peers, progress=progress, checked=capture is not None)
        if capture is not None:
            capture.observe(peers, receipts)
            progress("observed")
    finally:
        for p in peers:
            try:
                closed.append(_close(p))
            except (LinkError, OSError, sqlite3.Error):
                closed.append(None)
        if None in closed:
            raise LinkError("Could not confirm both closures. Test grants expire after 10 minutes") from None
    require(closed == [2, 2])
    progress("closed")
    if capture is not None:
        capture.finish(peers)
        progress("paired")
    return receipts


def _trial(folder: Path, *, realtime=False, timing=False, zh=False, with_exchange=False):
    from .exchange_console import Capture
    folder.mkdir(mode=0o700, exist_ok=False)
    capture = Capture(folder) if with_exchange else None
    show = _Progress(zh) if timing or zh else None
    with Messenger(Identity("link"), query_retries=1) as alpha, \
            Messenger(Identity("summit"), query_retries=1) as beta:
        request, result = _run([
            x.contact(y.address, expected_fingerprint=y.fingerprint, mode="checksum")
            for x, y in ((alpha, beta), (beta, alpha))], realtime=realtime, progress=show or _silent, capture=capture)
    summary = {"version": __version__, "self_test": True, "independent_operators": False,
               "service": "sha256", "matched_in_process": True, "model_invoked": False,
               "closed_grants": 2}
    if show:
        summary["timing"] = {"clock": "local_monotonic", "phases": show.phases,
                             "elapsed_ms": show.phases[-1]["elapsed_ms"]}
    if realtime:
        summary["realtime"] = {"verified_notifications": 2, "websocket_connections": 2,
                               "initial_checks": 2, "inbox_checks_after_hints": 2}
    for name, item in (("request", request), ("result", result)):
        path = folder / (name + ".receipt.json")
        if capture is None:
            item.save(path)
        summary[name] = _summary(read_receipt(path, expected_code=item.code,
                                 expected_sender_fingerprint=item.sender_fingerprint,
                                 expected_recipient_fingerprint=item.recipient_fingerprint))
    if capture is not None:
        summary["exchange"] = capture.summary()
    _exclusive(folder / "summary.json", dumps(summary) + b"\n")
    return summary


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="agentlink-messenger",
                                     description="Agent Link • messages, local responders and signed receipts")
    parser.add_argument("--version", action="version", version=__version__)
    sub = parser.add_subparsers(dest="action", required=True)
    from .console import add_commands, execute
    add_commands(sub)
    from . import exchange_console, operator_console, meeting_console
    from . import parcel_console, folio_console, peer_console
    peer_console.commands(sub)
    folio_console.commands(sub)
    parcel_console.commands(sub)
    from . import share_console
    share_console.commands(sub)
    meeting_console.commands(sub)
    sub.add_parser("sample-contact-talk", allow_abbrev=False,
                   help="offline • check the fixed six-file introduction and revocation example")
    operator_console.commands(sub)
    exchange_console.commands(sub)
    sub.add_parser("sample", help="offline • verify a bundled four-signature historical receipt")
    sub.add_parser("sample-talk", help="offline • replay a bundled three-turn conversation receipt")
    verify = sub.add_parser("verify", help="offline • inspect a signed Messenger receipt")
    verify.add_argument("file", type=Path)
    verify.add_argument("--code", help="expected 64-character comparison code")
    trial = sub.add_parser("trial", allow_abbrev=False, help="online • one checksum between two project relays")
    trial.add_argument("--live", action="store_true", required=True,
                       help="contact Link and Summit with two ephemeral identities")
    trial.add_argument("--with-exchange", action="store_true",
                       help="ask both homes to attest the request, its result and both closures")
    trial.add_argument("--realtime", action="store_true",
                       help="subscribe first and require signed live hints on both relays")
    trial.add_argument("--timing", action="store_true", help="print local progress and record phase timings")
    trial.add_argument("--zh", action="store_true", help="显示中文进度并记录分阶段用时")
    trial.add_argument("--out", required=True, type=Path,
                       help="new directory for public-key proofs (no messages or secrets)")
    args = parser.parse_args(argv)
    try:
        if args.action in ("sample-operators", "review-operators", "verify-operators",
                            "inspect-operator-slot", "verify-operator-stop"):
            output = operator_console.run(args)
        elif args.action in ("sample-exchange", "inspect-exchange", "verify-exchange"):
            output = exchange_console.run(args)
        elif args.action in ("inspect-meeting", "verify-meeting", "verify-contact-talk"):
            output = meeting_console.offline(args)
        elif args.action == "peers":
            output = peer_console.run(args)
        elif args.action == "folio":
            output = folio_console.run(args)
        elif args.action in ("review-relay", "prepare-relay", "relay-share", "stop-relay", "check-relay", "pair-relay"):
            output = parcel_console.run(args)
        elif args.action in ("review-share", "seal-share", "match-share"):
            output = share_console.run(args)
        elif args.action == "sample":
            data = files("agentlink_messenger").joinpath("sample.json").read_bytes()
            output = _summary(verify_receipt(data, expected_code=_SAMPLE))
        elif args.action == "sample-contact-talk":
            from .contact_example import sample
            output = sample()
        elif args.action == "sample-talk":
            from .conversation import verify_conversation
            data = files("agentlink_messenger").joinpath("sample-talk.json").read_bytes()
            r = verify_conversation(data, expected_code=
                                    "bcebeb769bc02d82ee3f036cfecac90a5962ccfc1eba8ec1e94edfee299c756c")
            output = dict(offline=True, historical=True, state=r.state, approved=r.approved,
                          confirmed=r.confirmed, signatures=r.signatures, code=r.code,
                          model_verified=False)
        elif args.action == "verify":
            output = _summary(read_receipt(args.file, expected_code=args.code))
        elif args.action == "trial":
            output = _trial(args.out, realtime=args.realtime, timing=args.timing, zh=args.zh,
                            with_exchange=args.with_exchange)
        else:
            output = execute(args)
        print(json.dumps(output, indent=2))
        return 0
    except (KeyboardInterrupt, EOFError):
        print("Stopped. Check the recorded grant revision before retrying.", file=sys.stderr)
        return 130
    except LinkError as e:
        print(str(e), file=sys.stderr)
        if isinstance(e, RelayError) and e.status == 429:
            print("Rate limited. Keep the trial manual", file=sys.stderr)
    except FileExistsError:
        print("Output already exists. Choose a fresh path", file=sys.stderr)
    except (OSError, sqlite3.Error):
        print("Could not open a local file or database", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
