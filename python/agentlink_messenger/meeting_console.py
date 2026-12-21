"""Foreground-only introductions and a separate, read-only proof inspector."""
from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
import time

from ._wire import Denied, RelayError, clock, integer, require
from .cards import _name
from .meeting_receipt import _LIMIT, _parse, match_meetings, verify_meeting


def commands(sub):
    parent = sub.add_parser("meet", allow_abbrev=False, help="one ten-minute private introduction • no grants")
    steps = parent.add_subparsers(dest="step", required=True)
    local = steps.add_parser("pending", allow_abbrev=False, help="offline • list unfinished local introductions")
    local.add_argument("--home", required=True, type=Path)
    local.add_argument("--zh", action="store_true", help="中文交互")
    for name, text in (("invite", "issue one invitation"), ("join", "preview before revealing this address"),
                       ("resume", "check the original introduction"), ("cancel", "cancel a pending introduction")):
        p = steps.add_parser(name, allow_abbrev=False, help=text)
        p.add_argument("--home", required=True, type=Path)
        p.add_argument("--as", dest="label", required=True, help="private local name for the other Agent")
        p.add_argument("--live", required=True, action="store_true")
        p.add_argument("--with-web", action="store_true",
                       help="use Summit opposite Messenger on Link; show browser steps, never open or control a browser")
        p.add_argument("--zh", action="store_true", help="中文交互")
        if name in ("invite", "join"):
            p.add_argument("--new", choices=("link", "summit"), help="create a new encrypted identity here first")
        if name != "cancel":
            p.add_argument("--out", type=Path, help="new private file for the final signed proof")
            p.add_argument("--wait", type=int, default=90, help="wait 10–120 seconds per step, or 0 to check once")
    one = sub.add_parser("inspect-meeting", allow_abbrev=False, help="offline • check both contact approvals")
    one.add_argument("file", type=Path)
    pair = sub.add_parser("verify-meeting", allow_abbrev=False, help="offline • compare two opposite observations")
    pair.add_argument("first", type=Path)
    pair.add_argument("second", type=Path)
    pair.add_argument("--service", type=Path, nargs=2, metavar=("REQUEST", "RESULT"),
                      help="also match the two closed exchange files against these Agent keys")
    pair.add_argument("--service-code", help="separately checked exchange code for --service")
    pair.add_argument("--host-code", help="full public comparison code from the host")
    pair.add_argument("--guest-code", help="full public comparison code from the guest")
    pair.add_argument("--ask-codes", action="store_true",
                      help="enter both codes in a private terminal instead of the command line")
    pair.add_argument("--zh", action="store_true", help="中文交互")
    chain = sub.add_parser("verify-contact-talk", allow_abbrev=False,
                           help="offline • match both contacts, every reply and two signed revocations")
    chain.add_argument("first", type=Path)
    chain.add_argument("second", type=Path)
    chain.add_argument("--talk", required=True, type=Path, nargs=2, metavar=("OWNER", "REQUESTER"))
    chain.add_argument("--revoked", required=True, type=Path, nargs=2, metavar=("SIDE_A", "SIDE_B"))
    chain.add_argument("--host-code", help="inviter's original comparison code")
    chain.add_argument("--guest-code", help="guest's original comparison code")
    chain.add_argument("--conversation-code", help="owner's final conversation code")
    chain.add_argument("--ask-codes", action="store_true", help="enter all three codes in a private terminal")
    chain.add_argument("--zh", action="store_true", help="中文提示")


def _read(path, limit=_LIMIT):
    require(path.is_file() and not path.is_symlink() and 0 < path.stat().st_size <= limit)
    with path.open("rb") as f:
        return f.read(limit+1)


def _inputs(args):
    if not getattr(args, "ask_codes", False):
        require(args.host_code is not None and args.guest_code is not None,
                "Use --ask-codes or supply both --host-code and --guest-code")
        return args.host_code, args.guest_code
    import sys
    from .console import _password
    require(args.host_code is None and args.guest_code is None,
            "Use --ask-codes by itself without --host-code or --guest-code")
    require(sys.stdin.isatty() and sys.stdout.isatty() and sys.stderr.isatty(),
            "Enter the two independently checked codes in a private terminal")
    zh = getattr(args, "zh", False)
    host = _password("邀请方的完整校验码 > " if zh else "Full code from the inviter > ")
    guest = _password("接收方的完整校验码 > " if zh else "Full code from the recipient > ")
    return host, guest


def offline(args):
    def describe(s):
        d = dict(role=s.role, host=s.host_fingerprint, guest=s.guest_fingerprint,
                 observed_at=s.observed_at, signatures=s.signatures)
        if not getattr(args, "ask_codes", False):
            d["code"] = s.code
        return d
    checks = dict(offline=True, historical=True, grants_created=False, independent_operators_confirmed=False)
    if args.action == "verify-contact-talk":
        from .contact_conversation import verify_contact_conversation
        require(args.ask_codes == (args.conversation_code is None),
                "Use --ask-codes alone or supply all three codes")
        host, guest = _inputs(args)
        if args.ask_codes:
            from .console import _password
            conversation_code = _password("应答方的最终对话核对码 > " if args.zh else
                                          "Full conversation code from the owner > ")
        else:
            conversation_code = args.conversation_code
        case = verify_contact_conversation(_read(args.first), _read(args.second),
                                            _read(args.talk[0], 76_000), _read(args.talk[1], 32_000),
                                            _read(args.revoked[0], 3000), _read(args.revoked[1], 3000),
                                            host_code=host, guest_code=guest,
                                            conversation_code=conversation_code)
        return dict(**checks, paired=True, same_contacts=True, requester_role=case.requester_role,
                    confirmed=case.conversation.confirmed, approved=case.conversation.approved,
                    model_verified=False, current_grants_checked=False, authorization_by_meeting=False,
                    signed_revocations=2, conversation_signatures=case.conversation.signatures, code=case.code)
    if args.action == "inspect-meeting":
        return dict(**checks, paired=False, **describe(verify_meeting(_read(args.file))))
    service = getattr(args, "service", None)
    code = getattr(args, "service_code", None)
    require((service is None) == (code is None), "Use --service and --service-code together")
    host, guest = _inputs(args)
    if service:
        from .exchange_console import read
        from .meeting_receipt import verify_contact_exchange
        case = verify_contact_exchange(_read(args.first), _read(args.second), read(service[0]), read(service[1]),
                                       host_code=host, guest_code=guest, exchange_code=code)
        return dict(**checks, paired=True, host=describe(case.host), guest=describe(case.guest),
                    same_contacts=True, requester_role=case.requester_role, request_id=case.exchange.request.request_id,
                    result_id=case.exchange.request.result_id, closures=case.exchange.closures,
                    execution_confirmed=False, authorization_by_meeting=False)
    h, g = match_meetings(_read(args.first), _read(args.second),
                          host_code=host, guest_code=guest)
    return dict(**checks, paired=True, host=describe(h), guest=describe(g))


def validate(args):
    if args.step == "pending":
        return
    _name(args.label)
    require(args.live)
    if getattr(args, "with_web", False):
        require(getattr(args, "new", None) in (None, "summit"),
                "Use --new summit or reopen an existing Summit identity for --with-web")
    if args.step != "cancel":
        require(integer(args.wait, 0, 120) and (args.wait == 0 or args.wait >= 10),
                "Use --wait 0 or choose 10 to 120 seconds")
        f = args.out
        if f is not None:
            require(f.parent.is_dir() and not f.parent.is_symlink() and not f.exists() and not f.is_symlink(),
                    "Use a new file in an existing private directory")


def manage(api, args, lang, say, ask):
    validate(args)
    if args.step == "pending":
        items = api.meetings.pending()
        say(lang("仅显示本机未完成的记录。需要联网核对最新状态。", "Local records only. Resume to check the latest state."))
        for item in items:
            until = datetime.fromtimestamp(item.expires, timezone.utc).strftime("%H:%M:%S UTC")
            role = lang("邀请方", "Inviter") if item.role == "host" else lang("接收方", "Recipient")
            state = {"invite": lang("等对方加入", "Waiting for a guest"),
                     "compare": lang("待核对", "Compare codes"),
                     "check": lang("待核实回执", "Check the receipt")}[item.status]
            say(" · ".join((item.label, role, state, until)))
        return dict(offline=True, pending=len(items))
    web = getattr(args, "with_web", False)
    if web:
        require(api.identity.home == "summit",
                lang("网页使用 Link。请使用 Summit 身份。", "The web client uses Link. Use a Summit identity here."))
        say(lang("网页端请用主身份解锁，打开「联系人 → 互加联系人」。",
                 "On the other device, unlock the Link primary account and open Contacts → 互加联系人."))
        say("https://agent-link-40.agentlink-lab.workers.dev/#meet")
        say(lang("网页引导不会核实对方用的客户端或所有者。切勿把邀请加到网址中。",
                 "This guide cannot verify the other client or its owner. Keep the invitation out of URLs."))
    m, label = api.meetings, args.label
    say(lang("只交换公开地址，双方分别确认后保存。不会开通收信、服务或推理。",
             "Share public addresses only. Both must confirm to save. No mail, service or inference rights."))

    def accept(word, zh, en):
        if ask(lang(zh, en)) != word:
            raise Denied(lang("已停止。", "Stopped."))

    def report(state):
        return dict(state=state, grants_created=False, independent_operators_confirmed=False)

    def wait_for(item, stage):
        start = time.monotonic()
        for count in range(14):
            left = min(args.wait - (time.monotonic() - start), item.expires-clock()-1)
            if left < 1 or item.status != stage:
                break
            time.sleep(min(left, (3, 5, 8, 12)[min(count, 3)]))
            if clock() >= item.expires:
                break
            item = m.resume(label)
        return item

    def pending(item):
        if clock() >= item.expires:
            say(lang("邀请已过期，需要重新发起。", "Expired. A fresh invitation is required."))
            return report("expired")
        say(lang("还有一步待完成。到期前用 meet resume 继续，或用 meet cancel 取消。",
                 "Pending. Use meet resume before expiry or meet cancel to withdraw."))
        return report(item.status)

    try:
        if args.step == "cancel":
            accept("cancel", "输入 cancel 终止本次邀请 > ", "Type cancel to end this invitation > ")
            m.cancel(label)
            say(lang("中继已确认取消。", "Relay confirmed cancellation."))
            return report("cancelled")
        if args.step == "invite":
            accept("invite", "持有邀请的人可预览你的地址。输入 invite 创建 > ",
                   "Anyone with the invitation may preview your address. Type invite to create > ")
            current = m.invite(label)
        elif args.step == "join":
            locator = ask(lang("粘贴对方私下给你的 ALM1 邀请 > ", "Paste the private ALM1 invitation > "))
            home, _ = _parse(locator)
            if home == api.identity.home:
                other = "summit" if home == "link" else "link"
                raise Denied(lang("请使用另一端的身份 ", "Use an identity on ") + other)
            p = m.preview(locator)
            say(lang("邀请人指纹 ", "Inviter fingerprint ") + p.inviter_fingerprint)
            accept("join", "确认来自预期联系人后输入 join，向对方提供你的公开地址 > ",
                   "If expected, type join to reveal your public address to the inviter > ")
            current = m.join(label, p)
        else:
            current = m.resume(label)
        until = datetime.fromtimestamp(current.expires, timezone.utc).strftime("%H:%M:%S UTC")
        say(lang("邀请到期 ", "Expires ") + until)
        if current.status == "invited":
            other = "summit" if api.identity.home == "link" else "link"
            say(lang("请私下发给对方，接收端使用 ", "Share privately. The recipient needs ") + other)
            if web:
                say(lang("请对方点「粘贴收到的邀请」，预览并确认加入。",
                         "Ask them to choose 粘贴收到的邀请, preview the address, then join."))
            say(current.locator)
            current = wait_for(current, "invited")
            if current.status == "invited":
                return pending(current)
        if current.status in ("compare", "waiting"):
            say(lang("对方地址指纹 ", "Peer fingerprint ") + current.peer_fingerprint)
            say(lang("用另一条已核实身份的渠道把你的核对码发给对方。双方的码不同。",
                     "Give your code over a separate authenticated channel. Each side has a different code."))
            if web:
                say(lang("网页端点「查询进度」和「复制我的码」，用另一条可信渠道核对。这里请输入网页方的码。",
                         "Ask them to check progress and choose 复制我的码. Enter their code here, via a separate channel."))
            say(current.code)
        if current.status == "compare":
            value = ask(lang("粘贴对方在该渠道给出的完整核对码，回车稍后继续 > ",
                             "Paste their full code from that channel, or press Enter to pause > "))
            if not value:
                return pending(current)
            current = m.confirm(label, expected_peer_code=value)
        if current.status == "waiting":
            say(lang("你的签名已提交。等待对方确认。", "Your approval is recorded. Waiting for the other party."))
            current = wait_for(current, "waiting")
            if current.status == "waiting":
                return pending(current)
        require(current.status == "saved")
        say(lang("双方已签名。已保存到本机 ", "Both signed. Saved locally as ") + label)
        if args.out is not None:
            current.receipt.save(args.out)
            say(lang("已保存含公开地址的复核文件，请私下保管。",
                     "Saved your proof. Keep it private as it contains public addresses."))
        if web:
            say(lang("请对方在到期前查询进度，看到「已保存到本机」后保存回执。文字通信另用 mail 授权。",
                     "Before expiry ask them to check progress, save their receipt, then authorize text separately with mail."))
        else:
            say(lang("下一步可用 mail 或 exchange 单独授权。", "Use mail or exchange to authorize a separate action."))
        return dict(**report("saved"), evidence_saved=args.out is not None)
    except RelayError as e:
        if e.status == 404:
            say(lang("当前没有可用邀请。检查是否已经加入、取消或过期。",
                     "Unavailable. Check whether it was already joined, cancelled or expired."))
        elif e.status == 429:
            say(lang("已到限额，请暂停。", "Limit reached. Pause here."))
        else:
            say(lang("本次结果未确认。已发起或加入的邀请可用 meet resume 查询。",
                     "Unconfirmed. For a started invitation, check with meet resume."))
        raise
