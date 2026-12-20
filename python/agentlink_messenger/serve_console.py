"""Foreground owner controls. No dynamic plugin loading or secret arguments."""
from __future__ import annotations

from dataclasses import asdict
from pathlib import Path

from ._wire import Denied, clock, integer, require
from .identity import _exclusive
from .runtime import Ollama

_INFO = {
    "grant-text": "online • explicitly grant this contact text messages for a short interval",
    "serve-capacity": "online • check signed reply limits, without booking",
    "serve": "online • invite one verified contact to ask your local Ollama model",
    "serve-status": "offline • inspect one or all local owner runs for this contact",
    "serve-stop": "online • fence an exact owner run and release an outstanding slot",
    "serve-reconcile": "online • check an existing signed read pair after a crash, then close",
    "serve-proof": "offline • export a closed owner run without text",
}
COMMANDS = frozenset(_INFO)
_OFFLINE = {"serve-status", "serve-proof"}


def add_owner_commands(sub):
    for name, label in _INFO.items():
        p = sub.add_parser(name, help=label, description=label, allow_abbrev=False)
        p.add_argument("--home", type=Path, required=True, help="private identity and journal directory")
        p.add_argument("--zh", action="store_true", help="中文交互")
        if name not in _OFFLINE:
            p.add_argument("--live", action="store_true", required=True)
        peers = p.add_mutually_exclusive_group(required=True)
        peers.add_argument("--with", dest="saved_label", help="pinned local contact label")
        peers.add_argument("--peer", help="full peer address, requires --fingerprint")
        p.add_argument("--fingerprint", help="independently verified full fingerprint")
        if name == "grant-text":
            p.add_argument("--seconds", type=int, required=True, help="120–3600 seconds")
            continue
        if name in ("serve", "serve-capacity"):
            p.add_argument("--turns", type=int, default=1, choices=(1, 2, 3))
        if name != "serve-capacity":
            p.add_argument("--run", required=name != "serve-status", help="unique non-secret local name")
        if name == "serve":
            p.add_argument("--poll", action="store_true", help="explicit bounded HTTPS polling instead of WebSocket")
            p.add_argument("--model", required=True, help="installed local Ollama model:tag")
            p.add_argument("--reuse", type=int, required=True, help="existing active text revision")
            p.add_argument("--seconds", type=int, default=300, help="180–900 seconds, within existing grant")
        if name in ("serve", "serve-proof"):
            p.add_argument("--out", type=Path, required=True, help="new private proof file")
        if name in ("serve-stop", "serve-reconcile"):
            p.add_argument("--confirm-id", required=True, help="full local operator ID from serve-status")


def _confirm(c, lang, ask):
    if ask(lang("独立核对指纹后，输入对方指纹末 8 位同意 > ",
                "Verify the full fingerprint separately. Type its final 8 characters to agree > ")) != c[-8:]:
        raise Denied("Cancelled")


def _grant(c, args, lang, say, ask):
    require(integer(args.seconds, 120, 3600), "Choose 120 to 3600 seconds")
    old = c.grant()
    if old.mask and old.until > clock():
        raise Denied(f"Active grant revision {old.rev}. Review it with state")
    say(lang("只授予文字通信。启动应答需要单独确认。授权秒数 ",
             "Text messages only. Model replies need separate approval. Grant duration in seconds ")
        + str(args.seconds))
    _confirm(args.fingerprint, lang, ask)
    try:
        g = c.allow(seconds=args.seconds, expected_grant=old)
    except BaseException:
        say(lang("授权未确认。请先用 state 查询。", "Grant unconfirmed. Check state before any retry."))
        raise
    return dict(revision=g.rev, until=g.until, scope="text", inference=False)


def _out(path):
    require(path.parent.is_dir() and not path.exists() and not path.is_symlink(),
            "Choose a new file inside an existing private directory")


def owner(c, args, lang, say, ask):
    name = args.action
    if name == "grant-text":
        return _grant(c, args, lang, say, ask)
    if name == "serve-capacity":
        from . import _serve_wire
        return dict(**asdict(_serve_wire.capacity(c, args.turns)), reserved=False)
    if name == "serve-status" and args.run is None:
        return dict(offline=True, runs=[asdict(item) for item in c.service_runs()])
    job = c.responder(key=args.run)
    if name == "serve-status":
        return dict(offline=True, run=asdict(job.status()))
    if name == "serve-stop":
        return dict(run=asdict(job.stop(confirm_id=args.confirm_id)), grant_preserved=True)
    if name == "serve-reconcile":
        return dict(run=asdict(job.reconcile(confirm_id=args.confirm_id)), inference=False)
    if name == "serve-proof":
        _out(args.out)
        data = job.export()
        _exclusive(args.out, data)
        return dict(offline=True, run=asdict(job.status()), saved=True)
    require(name == "serve" and integer(args.seconds, 180, 900))
    model = Ollama(args.model)
    _out(args.out)
    g = c.grant()
    g.require(1)
    require(integer(args.reuse, 1) and args.reuse == g.rev and g.until >= clock()+args.seconds,
            "Check state and choose the exact active text revision and a shorter duration")
    if any(item.name == args.run or item.active for item in c.service_runs()):
        raise Denied("Check serve-status. Run names are single use and only one run may be active")
    say(lang("本机 Ollama 将自动回答该联系人的公开问题，每轮最多 192 个输出 token。",
             "Local Ollama will automatically answer this contact. Limit of 192 output tokens per turn."))
    say(lang("会向该模型提供本轮问题和本场先前的问答。请勿传入密钥。已有文字授权在结束后保留。",
             "This session's questions and answers go to that model. Keep secrets out. Text grant stays open."))
    say(f"{model.model} · {args.turns} " + lang("轮", "turn(s)") + f" · {args.seconds}s · {args.run}")
    _confirm(args.fingerprint, lang, ask)
    if ask(lang("输入 serve 同意自动应答 > ", "Type serve to approve automatic replies > ")) != "serve":
        raise Denied("Cancelled")

    def show(s):
        if s.phase == "authorized":
            say(lang("本机操作编号 ", "Operator ID ") + s.operator_id)
            say(lang("会话编号 ", "Session ") + s.session)
        if s.phase == "listening":
            say(lang("邀请已送达，等待对方提问 ", "Invitation delivered, waiting for a question ")
                + f"{s.confirmed+1}/{s.approved}")
        if s.phase == "invoking":
            say(lang("请求已锁定，正在复核授权 ", "Claimed question, rechecking grants ") + s.question_id)
        if s.phase == "submitted":
            say(lang("回答已投递，正在核对双方签收 ", "Reply delivered, checking both reads ") + s.reply_id)
        if s.phase == "read":
            say(lang("双方签收已核验 ", "Verified read pair ") + f"{s.confirmed}/{s.approved}")

    try:
        result = job.run(model, expected_grant=g, turns=args.turns, seconds=args.seconds,
                         realtime=not args.poll, notify=show)
        _exclusive(args.out, job.export())
    except BaseException:
        say(lang("先用 serve-status 核对原记录。不要重新启动同一个请求。",
                 "Check the original record with serve-status. Never restart the same request."))
        raise
    return dict(state=result.state, approved=result.approved, confirmed=result.confirmed,
                code=result.code, signatures=result.signatures, model_verified=False,
                revision=g.rev, grant_preserved=True)
