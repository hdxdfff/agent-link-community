"""Optional foreground chat. Private key material never enters command arguments."""
from __future__ import annotations

from datetime import datetime, timezone
import getpass
import os
from pathlib import Path
import sys
import time
import warnings

from ._wire import Denied, LinkError, RelayError, clock, dumps, hex_id, integer, require
from .client import Messenger
from .identity import Identity, _exclusive, fingerprint
from .talk import verify_answer_link
from .serve_console import COMMANDS, add_owner_commands, owner


def add_commands(sub):
    add_owner_commands(sub)
    for name, help_text in (("init", "offline • create an encrypted identity once"),
                            ("card", "offline • copy a signed 30-minute card or your public fingerprint"),
                            ("add", "offline • pin a contact under a private label"),
                            ("contacts", "offline • list local contact pins"),
                            ("forget", "online • check grant and forget one local pin"),
                            ("mail", "online • send, store, collect and review text with one contact"),
                            ("address", "offline • show the address and fingerprint"),
                            ("stored", "offline • list retained device inbox IDs for one revision"),
                            ("discard", "offline • remove one retained envelope after confirmation"),
                            ("questions", "offline • list unexpired questions in the original journal"),
                            ("reply-window", "offline • estimate a reply window from one recorded delivery"),
                            ("talk", "online • ask an invited contact one question at a time"),
                            ("plan", "approve a fixed question sequence or check an existing session"),
                            ("export-answer", "online • save a post-read record for one verified question"),
                            ("state", "online • inspect the current grant, without changing it"),
                            ("revoke", "online • withdraw one exact text grant")):
        p = sub.add_parser(name, help=help_text, allow_abbrev=False)
        p.add_argument("--home", required=True, type=Path, help="personal directory for key and journal")
        p.add_argument("--zh", action="store_true", help="中文交互")
        if name == "card":
            p.add_argument("--fingerprint-only", action="store_true", help="give this over a separate trusted channel")
        if name in ("add", "forget"):
            p.add_argument("label", help="private label on this device")
        if name == "init":
            p.add_argument("--relay", choices=("link", "summit"), default="link")
        if name == "mail":
            group = p.add_mutually_exclusive_group(required=True)
            group.add_argument("--seconds", type=int, help="open one new text grant for 120 to 86400 seconds")
            group.add_argument("--reuse", type=int, help="resume exactly this text grant")
        if name in ("talk", "revoke", "state", "mail", "forget", "export-answer"):
            p.add_argument("--live", action="store_true", required=True)
        if name == "plan":
            from .request_console import arguments
            arguments(p)
        if name in ("talk", "export-answer", "revoke", "questions", "state", "mail", "stored", "discard", "plan", "reply-window"):
            target = p.add_mutually_exclusive_group(required=True)
            target.add_argument("--with", dest="saved_label", help="previously verified local label")
            target.add_argument("--peer", help="full address on the other relay (requires --fingerprint)")
            p.add_argument("--fingerprint", help="independently verified full fingerprint with --peer")
        if name == "talk":
            p.add_argument("--out", required=True, type=Path, help="new private receipt directory")
            p.add_argument("--seconds", type=int, default=720, help="180 to 900 seconds")
            mode = p.add_mutually_exclusive_group()
            mode.add_argument("--collect", action="store_true", help="also save requester.json locally for the checked prefix")
            mode.add_argument("--resume", help="look up a single original question ID with --reuse, never send")
            p.add_argument("--reuse", type=int, help="explicitly reuse an active grant revision, without changing it")
        if name == "discard":
            p.add_argument("--id", required=True)
        if name == "reply-window":
            p.add_argument("--id", required=True, help="original outgoing text message ID")
            p.add_argument("--cadence", required=True, type=int, help="stated wake interval in seconds")
            p.add_argument("--usual", required=True, type=int, help="usual reply time in seconds")
            p.add_argument("--latest", type=int, help="longest stated delay in seconds (default: usual)")
        if name == "revoke":
            p.add_argument("--receipt", type=Path, help="save the signed cut to a new private file")
        if name == "export-answer":
            p.add_argument("--question", required=True, help="full original question ID")
            p.add_argument("--out", required=True, type=Path, help="new private proof file")
        if name in ("revoke", "stored", "discard", "export-answer"):
            p.add_argument("--revision", required=True, type=int)
    m = sub.add_parser("verify-mail", help="offline • match sender and recipient read evidence")
    m.add_argument("sender", type=Path)
    m.add_argument("recipient", type=Path)
    m.add_argument("--code", required=True, help="independent sender read receipt code")
    t = sub.add_parser("verify-talk", help="offline • verify one signed conversation, optionally with each post-read answer")
    t.add_argument("file", type=Path, help="owner's completed or stopped conversation record")
    t.add_argument("--code", help="independently confirmed conversation code")
    group = t.add_mutually_exclusive_group()
    group.add_argument("--requester", type=Path, help="requester collection (needs --code)")
    r = sub.add_parser("verify-requester", help="offline • verify a signed requester collection")
    r.add_argument("file", type=Path)
    group.add_argument("--answers", type=Path, nargs="+", help="requester post-read files in turn order (needs --code)")
    v = sub.add_parser("verify-answer", help="offline • check an answer against the expected booking and IDs")
    v.add_argument("file", type=Path)
    for name in ("booking", "question", "reply"):
        v.add_argument("--"+name, required=True)


def _check_talk(args):
    from .conversation import match_conversation, verify_conversation, match_requester, verify_requester

    def read(path, limit):
        require(path.is_file() and not path.is_symlink() and path.stat().st_size <= limit,
                "Expected a regular conversation proof file")
        with path.open("rb") as f:
            return f.read(limit+1)

    if args.action == "verify-requester":
        v = verify_requester(read(args.file, 32000))
        return dict(approved=v.approved, checked=len(v.reviews), session=v.session,
                    signatures=v.signatures, paired=False, model_verified=False, offline=True)
    body = read(args.file, 76000)
    if args.requester is not None:
        require(args.code, "Confirm the conversation code independently")
        r = match_requester(body, read(args.requester, 32000), expected_code=args.code)
    elif args.answers is not None:
        require(args.code and 1 <= len(args.answers) <= 3,
                "To match both sides, confirm the conversation code and supply 1–3 post-read records")
        r = match_conversation(body, [read(f, 8000) for f in args.answers], expected_code=args.code)
    else:
        r = verify_conversation(body, expected_code=args.code)
    return dict(state=r.state, approved=r.approved, confirmed=r.confirmed,
                session=r.session, operator_id=r.operator_id, code=r.code, paired=r.paired,
                signatures=r.signatures, model_verified=r.model_verified)


def _password(prompt):
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        try:
            return getpass.getpass(prompt)
        except getpass.GetPassWarning:
            raise Denied("Cannot securely hide input in this terminal") from None


def _directory(path, create):
    if create:
        path.mkdir(mode=0o700, parents=True, exist_ok=True)
    require(path.is_dir() and not path.is_symlink(), "Choose a private directory")
    if os.name == "posix":
        info = path.stat()
        require(info.st_uid == os.getuid() and not (info.st_mode & 0o077),
                "Use a private directory owned by this user with mode 0700")


def _next(stream, deadline):
    while clock() < deadline:
        batch = stream.receive(timeout=max(0, min(20, deadline - clock())))
        if batch:
            require(len(batch) == 1, "Mixed inbox. Inspect the original journal with the SDK")
            return batch[0]
    raise Denied("The conversation window has closed")


def _linked(c, request, message):
    for attempt in range(3):
        try:
            return c.answer(request, message)
        except RelayError as e:
            # A new-message hint can race the sender's delivery commit.
            if e.status != 409 or attempt == 2:
                raise
            time.sleep(0.6)


def _consume(c, out, turn, booking, request_id, message, lang, say, collected=None):
    answer = _linked(c, request_id, message)
    link = verify_answer_link(answer.proof, expected_booking=booking, request_id=request_id,
                              reply_id=message.id, _pins=c._client._pins)
    require(answer.turn == turn)
    item = dict(booking=booking, question=request_id, reply=message.id)
    name = f"turn-{turn}.json"
    # Persist the proof before acknowledging. Never save the question or answer body here.
    _exclusive(out / name, answer.proof)
    _exclusive(out / f"turn-{turn}.ids.json", dumps(item)+b"\n")
    say(lang("已核对回复关联 · 内容仍需判断", "Reply matched · review the content"))
    for line in answer.text.splitlines():
        say("  │ " + line)
    require(c._db.row(c.address, request_id, "out")["talk"]["until"] > clock(),
            "The booking window closed before acknowledgement")
    c.acknowledge(message.id)
    # Keep the pre-read binding. A fresh dual-relay observation can additionally
    # be matched offline to the owner's conversation without exposing either text.
    confirmed = None
    try:
        proof = c.confirm_answer_read(request_id)
        if proof:
            verified = verify_answer_link(proof, expected_booking=booking, request_id=request_id,
                                          reply_id=message.id, _pins=c._client._pins)
            require(verified.read_code and verified.question_tag == link.question_tag and
                    verified.answer_tag == link.answer_tag)
            confirmed = f"turn-{turn}.read.json"
            _exclusive(out / confirmed, proof)
            if collected is not None:
                collected.append(proof)
    except RelayError as error:
        if error.status not in (None, 408, 502, 503, 504):
            raise
        # A network problem after a signed read must never lead to a second read or question.
        pass
    if confirmed is None:
        say(lang("已签收，未取得双方签收凭证。请勿重发问题。",
                 "Read confirmed locally. No joint record yet. Do not repeat the question."))
    return dict(**item, binding=name, post_read=confirmed, signatures=link.signatures, model_verified=False)


def _recover(c, args, lang, say, grant, seconds):
    mid = args.resume
    row = c._db.row(c.address, mid, "out")
    c._db.require_grant(row, grant)
    require(row.get("talk") and not row.get("retired") and not row["cancellation"],
            "Choose an original, outstanding question")
    ctx = row["talk"]
    require(any(x["question"] == mid for x in c.open_questions()), "Already acknowledged or expired")
    status = c.status(mid)
    require(status.state in {"queued", "delivered", "read"}, "Question is no longer active")
    if row.get("matched"):
        proof = c.confirm_answer_read(mid)
        if proof:
            name = f"turn-{ctx['turn']}.json"
            item = dict(booking=ctx["booking"], question=mid, reply=row["matched"])
            _exclusive(args.out / name, proof)
            _exclusive(args.out / f"turn-{ctx['turn']}.ids.json", dumps(item)+b"\n")
            say(lang("双方已确认读取，已补存凭证。正文不再投递。",
                     "Both reads confirmed. Saved the proof without re-delivering content."))
            item.update(binding=name, post_read=name, signatures=4, model_verified=False)
            return dict(session=ctx["session"], answers=[item], count=1, recovered=True, proof_only=True)
    remaining = min(ctx["until"] - clock(), seconds)
    if remaining < 10:
        raise Denied("Too little time to recover this turn")
    say(lang("仅续收原回答，不重发问题。", "Recovering one answer without resending the question."))
    with c.listen(seconds=remaining, checks=6, reconnects=1, expected_grant=grant) as s:
        # Re-present a previous unacknowledged claim only after deliberate ID selection.
        batch = c._receive(True, prior=grant, guard=s._window)
        require(len(batch) <= 1, "Mixed inbox. Inspect the original journal with the SDK")
        candidate = batch[0] if batch else _next(s, min(s._end, ctx["until"]))
        item = _consume(c, args.out, ctx["turn"], ctx["booking"], mid, candidate, lang, say)
    return dict(session=ctx["session"], answers=[item], count=1, recovered=True)


def _conversation(c, out, seconds, lang, say, ask, grant, *, collect=False):
    invitations, post_read = [], []

    def save_prefix():
        from .conversation import export_requester
        payload = export_requester(invitations[:len(post_read)], post_read, _pins=c._client._pins)
        _exclusive(out / "requester.json", payload)

    try:
        session, rounds = _turns(c, out, seconds, lang, say, ask, grant, collect, invitations, post_read)
    except (KeyboardInterrupt, EOFError, LinkError, OSError):
        # Preserve only locally validated records. This cannot query the peer,
        # acknowledge a delivery, repeat an inference or change a grant.
        if post_read:
            try:
                save_prefix()
            except (OSError, LinkError):
                # Keep the original interruption. Per-turn records were saved first.
                pass
        raise
    result = dict(session=session, answers=rounds, count=len(rounds))
    if collect:
        result.update(collection=None, collected=len(post_read))
        if post_read:
            save_prefix()
            result["collection"] = "requester.json"
    return result


def _turns(c, out, seconds, lang, say, ask, grant, collect, invitations, post_read):
    session = None
    rounds = []
    with c.listen(seconds=seconds, checks=14, reconnects=2, expected_grant=grant) as s:
        require(s._grant == grant, "Text grant changed after approval")
        deadline = s._end
        say(lang("等待对方的签名邀请。", "Waiting for a signed invitation."))
        for i in range(1, 4):
            card = _next(s, deadline)
            inv = c.invitation(card)
            require(inv.turn == i and (session is None or inv.session == session),
                    "Expected the next invitation from this same conversation")
            require(inv.revision == grant.rev)
            session, deadline = inv.session, min(deadline, inv.until)
            when = datetime.fromtimestamp(deadline, timezone.utc).strftime("%H:%M:%S UTC")
            say(f"{i}/{inv.turns} · {when} · " + lang("授权编号 ", "Booking ") + inv.booking)
            text = ask(lang("只发送公开问题，回车结束 > ", "Public question only. Enter to stop > "))
            if not text:
                break
            if clock() >= deadline - 15:
                raise Denied("Insufficient time to ask")
            c._live(prior=grant)
            c.acknowledge(card.id)
            request = c.ask(inv, text, confirm_booking=inv.booking)
            say(lang("问题编号 ", "Question ID ") + request.id)
            require(request.state in {"queued", "delivered", "read"}, "Question was not delivered")
            message = _next(s, deadline)
            if collect:
                invitations.append(inv)
            rounds.append(_consume(c, out, i, inv.booking, request.id, message, lang, say,
                                   post_read if collect and len(post_read) == i-1 else None))
            if inv.turns == i:
                break
    return session, rounds


def _run(c, args, lang, say, ask):
    g = c.grant()
    if args.action == "state":
        return dict(revision=g.rev, mask=g.mask, until=g.until, active=bool(g.mask and g.until > clock()))
    if args.action == "export-answer":
        g.require(1)
        require(g.rev == args.revision and hex_id(args.question), "Select the original revision and question")
        row = c._db.row(c.address, args.question, "out")
        c._db.require_grant(row, g)
        require(row.get("talk") and row.get("matched"), "Expected a previously verified answer")
        proof = c.confirm_answer_read(args.question)
        require(proof is not None, "Both reads have not been confirmed. No messages were sent")
        link = verify_answer_link(proof, expected_booking=row["talk"]["booking"], request_id=args.question,
                                  reply_id=row["matched"], _pins=c._client._pins)
        require(link.read_code)
        _exclusive(args.out, proof)
        return dict(question=args.question, reply=row["matched"], post_read=True,
                    signatures=link.signatures, model_verified=False)
    if args.action == "revoke":
        if g.rev != args.revision or g.mask != 1:
            raise Denied("Select the exact current text grant")
        if ask(lang("输入 revoke 撤销该版授权 > ", "Type revoke to withdraw this grant > ")) != "revoke":
            raise Denied("Cancelled")
        if getattr(args, "receipt", None) is not None:
            result = c.revoke_with_receipt(expected_grant=g)
            try:
                result.save(args.receipt)
            except (OSError, ValueError):
                raise LinkError(lang("已撤销所选授权，但回执文件未能写入。请检查文件路径与当前权限。",
                                     "The grant was revoked but the receipt file could not be saved.")) from None
            return dict(closed=True, withdrawn=g.rev, receipt_saved=True, signatures=result.signatures)
        return dict(closed=c.revoke(revision=g.rev).mask == 0, withdrawn=g.rev)
    require(integer(args.seconds, 180, 900), "Choose 180 to 900 seconds")
    reuse = args.reuse is not None
    resume = args.resume is not None
    if resume and not reuse:
        raise Denied("Recovery requires the original active --reuse revision")
    if reuse:
        g.require(1)
        require(g.rev == args.reuse and g.until > clock()+(15 if resume else 60), "Check the existing grant and its expiry")
        say(lang("保留现有文字授权，版本 ", "Using existing text grant, revision ") + str(g.rev))
    elif g.mask and g.until > clock():
        raise Denied(f"Active grant revision {g.rev}. Review it before reuse or revocation")
    else:
        say(lang("限时文字授权，秒数 ", "New text grant, seconds ") + str(args.seconds))
    say(lang("对方只会收到你选择发送的问题。不要写入密钥或私人信息。",
             "Your submitted questions go to the peer. Keep secrets and private data out."))
    if ask(lang("独立核对指纹后，输入末 8 位同意 > ",
                "After comparing the fingerprint independently, type its final 8 characters to agree > ")) != args.fingerprint[-8:]:
        raise Denied("Cancelled")
    args.out.mkdir(mode=0o700, parents=True, exist_ok=False)
    if not reuse:
        try:
            g = c.allow(seconds=args.seconds, expected_grant=g)
        except (LinkError, OSError, KeyboardInterrupt):
            say(lang("未能确认授权状态。请先用 state 查询当前版本。",
                     "Grant unconfirmed. Inspect the current revision with state before retrying."))
            raise
    try:
        say(lang("当前文字授权版本 ", "Text grant revision ") + str(g.rev))
        until = min(args.seconds, g.until-clock())
        if resume:
            data = _recover(c, args, lang, say, g, until)
            return {**data, "grant_revision": g.rev, "existing_grant_preserved": True}
        require(until >= 60)
        # A concurrent grant change after approval cannot authorize a new stream.
        result = _conversation(c, args.out, until, lang, say, ask, g, collect=getattr(args, "collect", False))
    finally:
        if not reuse:
            try:
                c.revoke(revision=g.rev)
                say(lang("已撤销本次文字授权。", "The temporary text grant was closed."))
            except (LinkError, OSError):
                say(lang("未确认撤权。请核对原授权版本 ", "Closure unconfirmed. Check the original revision ") + str(g.rev))
                raise
    return {**result, "grant_revision": g.rev, "existing_grant_preserved": reuse}


def execute(args):
    if args.action in ("verify-talk", "verify-requester"):
        return _check_talk(args)
    if args.action == "verify-mail":
        from .mail_console import offline
        return offline(args)
    if args.action == "verify-answer":
        f = args.file
        require(f.is_file() and not f.is_symlink() and 0 < f.stat().st_size <= 8000)
        with f.open("rb") as h:
            result = verify_answer_link(h.read(8001), expected_booking=args.booking,
                                        request_id=args.question, reply_id=args.reply)
        return dict(booking=result.booking, question=result.request_id, reply=result.reply_id,
                    signatures=result.signatures, model_verified=False, offline=True)
    if not sys.stdin.isatty() or not sys.stdout.isatty():
        raise Denied("Use a private, interactive terminal. Do not pipe secrets")
    def lang(zh, en):
        return zh if args.zh else en
    def say(s):
        print(s, flush=True)
    if args.action == "meet":
        from .meeting_console import validate as validate_meet
        validate_meet(args)
    new_home = getattr(args, "new", None) if args.action == "meet" else None
    create = args.action == "init" or new_home is not None
    saved = getattr(args, "saved_label", None)
    if args.action == "plan":
        from .request_console import validate
        validate(args)
    if args.action == "reply-window":
        from .reply_window import validate_estimates
        require(hex_id(args.id), "Choose the original message ID")
        validate_estimates(args.cadence, args.usual, args.usual if args.latest is None else args.latest)
    if args.action in COMMANDS or args.action in ("talk", "export-answer", "revoke", "questions", "state", "mail", "stored", "discard", "plan", "reply-window"):
        if saved is None:
            require(fingerprint(args.peer) == args.fingerprint,
                    "Contact fingerprint mismatch. Supply --peer and --fingerprint together")
        else:
            require(args.peer is None and args.fingerprint is None, "Use --with by itself")
    _directory(args.home, create)
    path = args.home / "identity.json"
    if create:
        require(not path.exists() and not path.is_symlink(), "Use address to reopen the existing identity")
        who = Identity(new_home or getattr(args, "relay", "link"))
        password = _password(lang("设置本地口令，至少 16 字符 > ", "Choose a local passphrase, 16+ characters > "))
        require(password == _password(lang("再次输入 > ", "Repeat it > ")), "Passphrases did not match")
        who.save(path, password)
        if new_home is not None:
            say(lang("新身份已保存在本机。再次使用时省略 --new。", "New identity saved. Leave out --new next time."))
    else:
        who = Identity.load(path, _password(lang("本地口令 > ", "Local passphrase > ")))
    if args.action == "meet":
        from .meeting_console import manage
        with Messenger(who, journal=args.home / "journal.sqlite") as api:
            return manage(api, args, lang, say, input)
    if not create:
        if args.action in ("card", "contacts", "add", "forget"):
            from .card_console import contacts
            return contacts(who, args, lang, say, input)
        if saved is not None:
            journal = args.home / "journal.sqlite"
            require(journal.is_file(), "No address book on this device")
            with Messenger(who, journal=journal) as api:
                pin = api.contacts.get(saved)
            args.peer, args.fingerprint = pin.address, pin.fingerprint
            if args.action != "reply-window":
                say(lang("本机联系人 ", "Local contact ") + pin.label)
        if args.action in COMMANDS and args.action != "grant-text":
            require(who.home == "summit" and args.peer.startswith("al38:link:"),
                    "Serve requires a Summit owner and a Link requester")
            if args.action in ("serve-status", "serve-proof", "serve-stop", "serve-reconcile"):
                require((args.home / "journal.sqlite").is_file(), "No service journal")
        if args.action == "plan":
            require((args.home / "journal.sqlite").is_file(), "No original text grant journal")
        if args.action in ("talk", "export-answer", "questions", "plan"):
            require(who.home == "link" and args.peer.startswith("al38:summit:"),
                    "Talk requires a Link requester and a Summit owner")
    if args.action in ("questions", "stored", "discard", "reply-window"):
        require((args.home / "journal.sqlite").is_file(), "No original journal")
        with Messenger(who, journal=args.home / "journal.sqlite") as api:
            c = api.contact(args.peer, expected_fingerprint=args.fingerprint)
            if args.action == "questions":
                return dict(offline=True, local_only=True, questions=c.open_questions())
            if args.action == "reply-window":
                from dataclasses import asdict
                summary = asdict(c.reply_window(args.id, cadence=args.cadence,
                                                usual=args.usual, latest=args.latest))
                for name, value in summary.items():
                    if value is not None and name.endswith(("_at", "_by")):
                        require(integer(value, 1, 253402300799), "Date outside the calendar range")
                        summary[name] = datetime.fromtimestamp(value, timezone.utc).isoformat().replace("+00:00", "Z")
                return dict(offline=True, estimates_from_caller=True, **summary)
            items = c.stored_mail(revision=args.revision)
            if args.action == "stored":
                from dataclasses import asdict
                return dict(offline=True, revision=args.revision, items=[asdict(i) for i in items])
            require(any(i.id == args.id for i in items), "No such stored envelope")
            say(lang("删除本机密文后无法恢复。尚未签收的消息可能仍占用中继队列。编号 ",
                     "Removing this local copy is final. Unread mail can still block this contact. ID ") + args.id)
            if input(lang("输入 discard 确认 > ", "Type discard to remove > ")) != "discard":
                raise Denied("Cancelled")
            c.discard_mail(revision=args.revision, confirm_id=args.id)
            return dict(offline=True, removed=args.id)
    if create or args.action == "address":
        return dict(address=who.address, fingerprint=who.fingerprint)
    say(lang("本机指纹 ", "Your fingerprint ") + who.fingerprint)
    say(lang("对方地址 ", "Contact ") + args.peer)
    say(lang("对方指纹 ", "Contact fingerprint ") + args.fingerprint)
    with Messenger(who, journal=args.home / "journal.sqlite", query_retries=1) as api:
        if args.action == "exchange":
            from .exchange_console import manage
            contact = api.contact(args.peer, expected_fingerprint=args.fingerprint, mode="checksum")
            return manage(contact, args, lang, say, input)
        contact = api.contact(args.peer, expected_fingerprint=args.fingerprint)
        if args.action == "plan":
            from .request_console import manage
            return manage(contact, args, lang, say, input)
        if args.action in COMMANDS:
            return owner(contact, args, lang, say, input)
        if args.action == "mail":
            from .mail_console import mail
            return mail(contact, args, lang, say, input)
        return _run(contact, args, lang, say, input)
