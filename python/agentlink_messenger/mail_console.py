"""A private terminal for two people or local agents with separate owner-approved keys."""
from __future__ import annotations

from dataclasses import asdict
from datetime import datetime, timezone
import json
import re
import time
import unicodedata

from ._wire import (Denied, Pending, Rejected, clock, hex_id, identifier, integer,
                    require)
from .acceptance import verify_handoff
from .talk import _public


def offline(args):
    def load(path, limit):
        require(path.is_file() and not path.is_symlink() and 0 < path.stat().st_size <= limit)
        with path.open("rb") as stream:
            return stream.read(limit + 1)
    handoff = verify_handoff(load(args.sender, 12_288), load(args.recipient, 6400),
                             expected_code=args.code)
    return dict(**asdict(handoff), signatures=handoff.signatures, offline=True,
                same_first_read=True, execution_confirmed=False)


def _display(text):
    # One data line, never raw terminal sequences, newlines or bidi controls.
    shown = json.dumps(text, ensure_ascii=False)
    return "".join(ch if unicodedata.category(ch)[0] != "C" and ch not in "\u2028\u2029"
                   else ascii(ch)[1:-1] for ch in shown)


def _when(ts):
    return datetime.fromtimestamp(ts, timezone.utc).strftime("%m-%d %H:%M:%S UTC")


def _outgoing(c, grant):
    return sorted((r for r in c._db._rows(c.address) if r["dir"] == "out" and
                   r["kind"] == "text" and r["rev"] == grant.rev and r["until"] == grant.until),
                  key=lambda r: (r["at"], r["id"]))


def _select(c, box, grant, prefix, direction):
    require(re.fullmatch("[a-f0-9]{8,32}", prefix), "Use 8 to 32 characters of the ID")
    choices = []
    if direction != "out":
        choices.extend(("in", m.id) for m in box.items(include_finished=True) if m.id.startswith(prefix))
    if direction != "in":
        choices.extend(("out", r["id"]) for r in _outgoing(c, grant) if r["id"].startswith(prefix))
    require(len(choices) == 1, "Select one matching ID from list")
    return choices[0]


def _watch(box, seconds, lang, say):
    # Explicit idle catch-ups cover delayed hints. They use the same check
    # budget as notifications and reconnects. No open-ended loops.
    require(integer(seconds, 15, 600), "Choose 15 to 600 seconds")
    max_checks = 16
    with box.listen(seconds=seconds, reconnects=2, checks=max_checks, store_and_ack=True) as stream:
        say(lang("已连接，正在补收离线消息。按 Ctrl+C 停止收件。",
                 "Connected. Catching up now. Ctrl+C stops collection."))
        started = last = time.monotonic()
        while stream.checks < max_checks:
            left = min(stream._end-clock(), stream._deadline-time.monotonic()) - 2
            if left <= 0:
                break
            before = stream.checks
            result = stream.receive(timeout=min(left, 60))
            if before == stream.checks and time.monotonic()-last >= 59 and stream._end-clock() > 3:
                result = stream.refresh()
            if before != stream.checks:
                last = time.monotonic()
            for item in result:
                say(item.id + "  " + item.state)
            if time.monotonic()-started >= seconds:
                break
        say(lang("本次连接 / 通知 / 查收 ", "Connections / hints / checks ") +
            f"{stream.connections} / {stream.hints} / {stream.checks}")


def _authorize(c, args, lang, say, ask):
    g = c.grant()
    if args.reuse is None:
        require(integer(args.seconds, 120, 86400), "Choose 120 to 86400 seconds")
        if g.mask and g.until > clock():
            raise Denied(f"Active grant. Inspect state first. Revision {g.rev}")
        say(lang("新建双向文字授权，退出后仍然有效，持续秒数 ",
                 "A new text grant remains active after exit. Duration in seconds ") + str(args.seconds))
    else:
        g.require(1)
        require(g.rev == args.reuse, "Check the grant revision with state")
        say(lang("保留现有授权，截止 ", "Reusing the existing grant until ") + _when(g.until))
    if ask(lang("核对完整指纹后，输入对方指纹末 8 位同意 > ",
                "Compare the full fingerprint independently, then enter its final 8 characters > ")) != args.fingerprint[-8:]:
        raise Denied("Cancelled")
    if args.reuse is not None:
        return c._live(prior=g)
    try:
        return c.allow(seconds=args.seconds, expected_grant=g)
    except BaseException:
        say(lang("授权状态未确认。请先运行 state。", "Grant unconfirmed. Check state first."))
        raise


def mail(c, args, lang, say, ask):
    grant = _authorize(c, args, lang, say, ask)
    say(lang("文字授权版本 ", "Text grant revision ") + str(grant.rev) +
        "  ·  " + _when(grant.until))
    box = c.mailbox(expected_grant=grant)
    say(lang("请将此联系人专用于普通文字。sync 和 watch 会先加密保存，再向对方发出客户端签收。"
             "签收不代表 AI 执行。请在双方授权到期前取件。",
             "Use a dedicated text contact. sync and watch store encrypted mail and send client reads. "
             "No AI runs. Open stored items before either grant expires."))

    def listing():
        incoming = box.items(include_finished=True)
        outgoing = _outgoing(c, grant)
        for m in incoming:
            say("  ↓ " + m.id + "  " + m.state + "  " + _when(m.at))
        for row in outgoing:
            say("  ↑ " + row["id"] + "  " + row["state"] + "  " + _when(row["at"]))
        if not incoming and not outgoing:
            say(lang("暂无本机记录。用 send 发出第一条消息，或用 sync 收件。",
                     "No local records yet. Try send or sync."))

    def help_text():
        say(lang("send 发文字    sync 收一批    watch 60 实时收件    list 查看本机编号",
                 "send • text    sync • collect a batch    watch 60 • collect live    list • local IDs"))
        say(lang("open 编号    status 编号    proof 编号    recover 编号    retry-read 完整编号",
                 "open ID    status ID    proof ID    recover ID    retry-read FULL_ID"))
        say(lang("编号可用前 8 位。revoke 撤权并退出，exit 保留授权并退出。",
                 "Use at least 8 ID characters. revoke withdraws access and exits. exit keeps the grant."))

    help_text()
    listing()
    while clock() < grant.until:
        line = ask("agent-link › ").strip()
        verb, _, arg = line.partition(" ")
        arg = arg.strip()
        try:
            if verb in ("send", "sync", "list", "revoke", "exit", "help") and arg:
                say(lang("请单独输入命令。", "Enter this command without arguments."))
                continue
            if verb == "exit":
                break
            if verb == "revoke":
                if ask(lang("撤权后将无法打开已存消息。输入 revoke 确认 > ",
                            "This blocks access to stored mail. Type revoke to confirm > ")) == "revoke":
                    return dict(withdrawn=grant.rev, closed=c.revoke(revision=grant.rev).mask == 0)
                continue
            if verb == "list":
                listing()
            elif verb == "send":
                text = ask(lang("文字内容，请勿输入密钥或私人信息 > ", "Text without secrets or private data > "))
                _public(text, 3200)
                require(not text.startswith(("/", "↪", "↗")), "Use plain text without command prefixes")
                if ask(lang("输入 send 发出 > ", "Type send to transmit > ")) == "send":
                    receipt = c.send(text, key="mail/" + identifier(), expected_grant=grant)
                    say("  ↑ " + receipt.id + "  " + receipt.state)
            elif verb == "sync":
                result = box.sync(store_and_ack=True)
                if not result:
                    say(lang("本次没有新邮件。用 list 查看待处理记录。", "No new items. Check list for pending work."))
                for m in result:
                    say("  ↓ " + m.id + "  " + m.state)
            elif verb == "watch":
                require(re.fullmatch("[0-9]{2,3}", arg), "Example • watch 60")
                _watch(box, int(arg), lang, say)
            elif verb in ("status", "open", "recover", "proof", "retry-read"):
                only = "out" if verb == "status" else "both" if verb == "proof" else "in"
                direction, mid = _select(c, box, grant, arg, only)
                if verb == "status":
                    r = c.status(mid)
                    say(r.id + "  " + r.state + "  " + r.code)
                elif verb == "open":
                    lease = box.take(mid, seconds=120)
                    done = False
                    try:
                        say(lang("对方来信  ", "Incoming data  ") + _display(lease.message.value))
                        done = ask(lang("输入 done 完成并删除本机密文，回车保留 > ",
                                        "Type done to finish and remove local ciphertext, Enter to keep > ")) == "done"
                    finally:
                        lease.finish() if done else lease.release()
                elif verb == "proof":
                    say(lang("凭证包含公开地址、时间、编号、摘要和签名。", "Evidence includes addresses, times, IDs, hashes and signatures."))
                    if ask(lang("输入 save 保存 > ", "Type save to save > ")) == "save":
                        record = c.status(mid) if direction == "out" else box.acceptance(mid)
                        if direction == "out":
                            require(record.client_read, "Wait for the client's read receipt")
                        path = args.home / (mid + "." + direction + "." + identifier()[:8] + ".json")
                        record.save(path)
                        say(lang("已保存 ", "Saved ") + path.name)
                        if direction == "out":
                            say(lang("发送方比对码 ", "Sender code ") + record.code)
                elif verb == "retry-read":
                    say(box.retry_read(mid, confirm_id=arg).state)
                else:
                    say(box.recover(mid, store_and_ack=True).state)
            else:
                help_text()
        except Pending as error:
            say(lang("状态待核对。查看 list。收件用 recover，发件用 status。编号 ",
                     "Check list. Use recover for incoming or status for outgoing. ID ") + error.message_id)
        except Rejected as error:
            say(lang("操作已停止。", "Stopped. ") + str(error))
    return dict(grant_revision=grant.rev, until=grant.until, revoked_here=False)
