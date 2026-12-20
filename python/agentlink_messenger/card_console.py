"""Private interactive contact exchange. No automatic transmission or posting."""
from __future__ import annotations

from dataclasses import asdict
from datetime import datetime, timezone

from ._wire import Denied, require
from .cards import create_card, inspect_card
from .client import Messenger


def contacts(who, args, lang, say, ask):
    if args.action == "card":
        if args.fingerprint_only:
            say(lang("请通过另一条可信渠道提供这 64 个字符。",
                     "Give these 64 characters to the other person over a separate trusted channel."))
            say(who.fingerprint)
            return dict(offline=True, home=who.home)
        card = create_card(who)
        until = datetime.fromtimestamp(inspect_card(card).expires, timezone.utc)
        say(lang("只复制 ALC1 开头的整行。名片内是公开身份，不含权限。",
                 "Share only the ALC1 line with your contact. This public card grants no access."))
        say(card)
        say(lang("另用 card --fingerprint-only 查看指纹，换用可信渠道发送。",
                 "Use card --fingerprint-only for your fingerprint. Send it separately."))
        return dict(offline=True, home=who.home, expires_utc=until.isoformat())
    with Messenger(who, journal=args.home / "journal.sqlite") as api:
        book = api.contacts
        if args.action == "contacts":
            return dict(offline=True, contacts=[asdict(c) for c in book.list()])
        if args.action == "forget":
            c = book.get(args.label)
            say(lang("本机联系人 ", "Local contact ") + c.label + " · " + c.fingerprint)
            say(lang("在线检查本方授权。只删除本机联系人。旧名称保留给同一公钥。",
                     "Check the grant online and forget locally. This label stays reserved for the same key."))
            if ask(lang("输入 forget 确认 > ", "Type forget to confirm > ")) != "forget":
                raise Denied("Cancelled")
            book.forget(c.label, expected_fingerprint=c.fingerprint)
            return dict(removed=c.label, grant_changed=False)
        require(args.action == "add")
        text = ask(lang("粘贴对方的一行签名名片 > ", "Paste the peer's one-line ALC1 card > "))
        issued = inspect_card(text)
        require(issued.home != who.home, "Use one Link and one Summit identity")
        say(lang("签名有效，尚未核对对方身份。来源节点 ",
                 "Valid card signature. Owner not yet checked. Home ") + issued.home)
        # Never supply the expected comparison string here.
        expected = ask(lang("粘贴从另一可信渠道获得的完整指纹，64 位 > ",
                            "Paste the full 64-character fingerprint from another trusted channel > "))
        pin = book.add(args.label, text, expected_fingerprint=expected)
        say(lang("已保存在本机。未开通会话。用 mail --with 选择联系人。",
                 "Saved locally. No grant. Choose this contact with mail --with."))
        return dict(offline=True, label=pin.label, home=issued.home, grant_changed=False)
