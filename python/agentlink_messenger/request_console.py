"""Private, interactive front end for locally approved requests."""
from __future__ import annotations

from dataclasses import asdict
from datetime import datetime, timezone
import json
from pathlib import Path

from ._wire import Denied, Pending, clock, digest, integer, require
from .identity import _exclusive
from . import talk


def arguments(p):
    p.add_argument("step", choices=("start", "resume", "list", "answers", "proof", "stop", "forget-text"))
    p.add_argument("--live", action="store_true", help="required for start, resume or answers")
    p.add_argument("--reuse", type=int, help="the existing text grant revision for start")
    p.add_argument("--session", help="the full signed session ID from start or list")
    p.add_argument("--out", type=Path, help="a new proof file for the proof command")
    p.add_argument("--checks", type=int, help="up to 32 inbox checks in this foreground run")
    p.add_argument("--wait", type=int, help="start only, wait 10 to 300 seconds for the first invitation")
    p.add_argument("--poll", action="store_true", help="use bounded HTTPS checks without a WebSocket")


def validate(args):
    start = args.step == "start"
    foreground = args.step in ("start", "resume")
    require(args.live == (foreground or args.step == "answers"),
            "Use --live only for start, resume and answers")
    require(integer(args.reuse, 1) if start else args.reuse is None, "Supply --reuse REV for start only")
    require(args.session is None if args.step in ("start", "list") else digest(args.session),
            "Select a complete session ID from plan list")
    require((args.out is not None) == (args.step == "proof"), "Use --out NEW_FILE only with proof")
    require(not args.poll or foreground)
    require(args.wait is None or (start and integer(args.wait, 10, 300)))
    require(args.checks is None or (foreground and integer(args.checks, 1, 32)))


def manage(c, args, lang, say, ask):
    validate(args)
    step = args.step

    def confirm(word):
        if ask(lang("请输入 "+word+" 确认 > ", "Type "+word+" to confirm > ")) != word:
            raise Denied("Cancelled")

    def show(state):
        say(f"{state.phase} · {state.confirmed}/{state.approved}")

    if step == "list":
        return dict(offline=True, plans=[asdict(v) for v in c.request_sessions()])

    if step == "start":
        g = c.grant()
        g.require(1)
        require(g.rev == args.reuse, "The reviewed grant changed")
        if args.wait:
            say(lang("已开始等待对方邀请。等待期间不会签收或发送问题。",
                     "Waiting for a signed invitation. No reads or questions will be submitted yet."))
        inv = c.wait_invitation(expected_grant=g, seconds=args.wait or 0, checks=16, realtime=not args.poll)
        if inv is None:
            say(lang("还没有收到邀请。与对方确认准备好后，重新运行 start。",
                     "No invitation yet. Run start again when the owner is ready."))
            return dict(phase="no_invitation", approved=0)
        req = c.request_session(inv.session)
        say(lang("会话编号 ", "Session ") + inv.session)
        say(lang("首次预约 ", "First booking ") + inv.booking)
        deadline = datetime.fromtimestamp(inv.until, timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
        say(lang("截止时间 ", "Deadline ") + deadline)
        say(lang("只输入公开问题。批准后将按顺序发送并签收，回复不能改动后续问题。",
                 "Enter public questions only. Approve ordered sends and reads. Replies cannot add questions."))
        items = []
        for i in range(1, inv.turns+1):
            text = ask(f"{i}/{inv.turns} > ")
            talk._public(text, 480)
            require(not text.startswith(("/", "↗", "↪")))
            items.append(text)
        for i, text in enumerate(items, 1):
            say(f"{i}. " + json.dumps(text, ensure_ascii=False))
        say(lang("问题和回复加密保存在本机。可在结束后用 forget-text 清除当前记录的正文。",
                 "Questions and answers will be encrypted locally. Use forget-text after closing."))
        confirm("approve")
        state = req.authorize(inv, questions=items, expected_grant=g, confirm_booking=inv.booking,
                              until=inv.until)
    else:
        req = c.request_session(args.session)
        state = req.status()
        show(state)
        if step == "proof":
            payload = req.export()
            _exclusive(args.out, payload)
            return dict(offline=True, exported=state.confirmed, signatures=1+6*state.confirmed)
        if step == "stop":
            say(lang("停止本机会话。已提交的请求仍可能送达。", "Stop this local plan. Submitted requests can still arrive."))
            confirm("stop")
            return dict(offline=True, plan=asdict(req.stop(confirm_code=state.code)))
        if step == "forget-text":
            say(lang("将移除这份账本内的问题和回复正文。", "Remove the question and answer text in this journal."))
            confirm("forget-text")
            return dict(offline=True, plan=asdict(req.forget_text(confirm_code=state.code)))
        if step == "answers":
            say(lang("下面是对方发来的未受信任文本。", "The following replies are untrusted text."))
            return dict(answers=req.answers(confirm_code=state.code))
        require(step == "resume" and state.phase not in ("complete", "stopped") and clock() < state.until,
                "Only a pending session inside its original window can resume")
        say(lang("继续该会话中已批准的问题和签收。", "Continue only the original approved questions and reads."))
        confirm("resume")
    show(state)
    try:
        state = req.run(confirm_code=state.code, realtime=not args.poll,
                        checks=args.checks or 16, notify=show)
    except Pending:
        say(lang("已有未决记录。使用 list 核对，resume 只核对该编号后继续。请勿重新提问。",
                 "Operation unconfirmed. Check list. Resume checks the existing ID first. Do not ask again."))
        raise
    return dict(plan=asdict(state), text_retained=not state.erased)
