"""Owner-approved replacement of one Connect group/channel device (Python 3.10+).

Use the pinned Connect SDK. Keep the existing primary identity on the owner's
machine, and the new device's private profile on that device. Never send a
pairing code to an assistant or persist it with a review.
"""

import re
import time
import unicodedata
from dataclasses import dataclass

from agent_link_connect import digest
from agent_link_connect.chat import uid
from agent_link_connect.hub import index
from agent_link_connect.network import command


def _require(condition):
    if not condition:
        raise ValueError("Device, account, room or grant does not match the approved change")


def _identifier(value, count=32):
    _require(isinstance(value, str) and len(value) == count and re.fullmatch("[0-9a-f]+", value))


def _scope(name, access, fingerprint):
    _identifier(fingerprint, 64)
    _require(access in ("view", "post"))
    _label(name)


def _label(name):
    _require(isinstance(name, str) and name == name.strip() and 1 <= len(name) <= 32)
    _require(all(c in "_. -" or unicodedata.category(c)[0] in "LN" for c in name))


@dataclass(frozen=True)
class Review:
    """Non-secret metadata, still private. Contains no keys or pairing code."""

    owner: str
    room: str
    previous: str
    old_name: str
    old_access: str
    fingerprint: str
    name: str
    access: str
    expires: int

    def __post_init__(self):
        _require(isinstance(self.owner, str) and re.fullmatch(r"al_[0-9a-f]{32}", self.owner))
        for value in (self.room, self.previous):
            _identifier(value)
        _scope(self.name, self.access, self.fingerprint)
        _scope(self.old_name, self.old_access, self.fingerprint)
        _require(self.access == "view" or self.old_access == "post")
        _require(type(self.expires) is int and self.expires > 0)

    @property
    def next_device(self):
        parts = (
            "room-replace-v1",
            self.owner,
            self.room,
            self.previous,
            self.fingerprint,
            self.access,
            str(self.expires),
        )
        return digest("/".join(parts))[:32]


def _devices(owner, owner_id):
    _require(uid(owner.address) == owner_id)
    data = index(owner)
    _require(data["uid"] == owner_id and data["access"] == "root" and data["device"] == "")
    rows = data["devices"]
    _require(isinstance(rows, list) and len(rows) <= 10)
    devices = {d["did"]: d for d in rows}
    _require(len(devices) == len(rows))
    return devices


def preview(owner, room, previous, *, confirmed_fingerprint, name, access="view"):
    """Read the owner's signed index. Does not call pair or change access."""
    _identifier(room)
    _identifier(previous)
    _scope(name, access, confirmed_fingerprint)
    owner_id = uid(owner.address)
    old = _devices(owner, owner_id).get(previous)
    _require(old and old["room"] == room and old["expires"] > time.time())
    return Review(
        owner_id,
        room,
        previous,
        old["name"],
        old["access"],
        confirmed_fingerprint,
        name,
        access,
        old["expires"],
    )


def status(owner, review):
    """One fresh index, no retry or writes. Only describes effective devices now."""
    devices = _devices(owner, review.owner)
    old = devices.get(review.previous)
    new = devices.get(review.next_device)
    _require(not (old and new))
    if new:
        _require(
            new["room"] == review.room
            and new["name"] == review.name
            and new["access"] == review.access
            and new["expires"] == review.expires
        )
        return "new_active"
    if old:
        _require(
            old["room"] == review.room
            and old["name"] == review.old_name
            and old["access"] == review.old_access
            and old["expires"] == review.expires
        )
        return "old_active"
    return "neither_active"


def replace_once(owner, review, pairing):
    """Commit only after owner approval of this exact review. No automatic retry.

    On errors retain the review and call status with the original primary
    identity. An unreadable response does not prove the old device is active.
    """
    _require(pairing["fingerprint"] == review.fingerprint)
    _identifier(pairing["code"])
    _require(review.expires > time.time())
    # Browser strings carry no timestamp. The relay always checks its own deadline.
    if "expires" in pairing:
        _require(type(pairing["expires"]) is int and pairing["expires"] > time.time())
    _require(status(owner, review) == "old_active")
    receipt = command(
        owner,
        "hub-replace",
        room=review.room,
        did=review.previous,
        code=pairing["code"],
        fingerprint=review.fingerprint,
        access=review.access,
        expires=review.expires,
        name=review.name,
    )
    _require(
        receipt
        == {
            "did": review.next_device,
            "previous": review.previous,
            "room": review.room,
            "access": review.access,
            "expires": review.expires,
        }
    )
    return receipt


def confirm_device(device, review):
    """The new device verifies its own signed scope before accessing any history."""
    _require(digest(device.address) == review.fingerprint)
    data = index(device)
    _require(data["device"] == review.next_device and data["uid"] == review.owner)
    _require(data["access"] == review.access and data["expires"] == review.expires)
    _require(not data["devices"] and len(data["spaces"]) == 1)
    space = data["spaces"][0]
    _require(
        space["room"] == review.room
        and space["status"] == "active"
        and space["kind"] in ("group", "channel")
    )
    return True


def _interactive(args):
    """Owner console for the pairing string shown by the existing Connect web app."""
    import getpass
    import json
    import warnings
    from dataclasses import asdict

    from agent_link_connect.chat import restore, save

    zh = args.zh

    def tr(cn, en):
        return cn if zh else en

    def private_input(prompt):
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            return getpass.getpass(prompt)

    def read_file(path):
        _require(not path.is_symlink() and path.is_file())
        with path.open("rb") as source:
            contents = source.read(4097)
        _require(0 < len(contents) <= 4096)
        return json.loads(contents)

    def show(review):
        state = status(owner, review)
        print(
            {
                "old_active": tr(
                    "旧机仍有效。先核对主端最新设备列表，勿自动重试。",
                    "Old device active. Check the current list before taking any further action.",
                ),
                "new_active": tr(
                    "新机已获授权，旧机已停用。请在新机点「已绑定，打开频道」。",
                    "New device active. Old device inactive. Open the channel on the new device.",
                ),
                "neither_active": tr(
                    "两台设备目前都没有这项授权。请从主身份检查设备列表。",
                    "Neither device currently has this grant. Check the owner's list.",
                ),
            }[state]
        )
        return 0 if state == "new_active" else 3

    if args.mode == "move":
        if args.review.exists() or args.review.is_symlink():
            print(
                tr(
                    "核对文件已存在。请用 status 查询，或为另一次换机选新文件。",
                    "Review already exists. Use status, or choose a new file for a separate move.",
                )
            )
            return 2
    elif args.post:
        raise ValueError("status is read-only")
    data = read_file(args.vault)
    _require(isinstance(data, dict) and set(data) == {"v", "iv", "salt", "box"})
    owner = restore(
        data, private_input(tr("主身份恢复文件口令（隐藏输入） ", "Owner vault passphrase (hidden) "))
    )
    if args.mode == "status":
        return show(Review(**read_file(args.review)))

    owner_id = uid(owner.address)
    devices = _devices(owner, owner_id)
    active = []
    for key, row in devices.items():
        if row["access"] not in ("view", "post"):
            continue
        _identifier(key)
        _identifier(row["room"])
        _label(row["name"])
        active.append(row)
    if not active:
        print(tr("没有可更换的群聊或频道副设备。", "No active group or channel devices to move."))
        return 3
    print(tr("主身份", "Primary"), owner_id)
    for i, row in enumerate(active, 1):
        print(
            i,
            row["name"],
            row["access"],
            tr("设备", "Device"),
            row["did"],
            tr("频道", "Room"),
            row["room"],
        )
    choice = input(
        tr(
            "核对旧设备完整编号后选择行号，回车取消 ",
            "Choose the row after checking the old device ID. Enter cancels ",
        )
    ).strip()
    if not choice:
        return 1
    _require(choice in {str(n + 1) for n in range(len(active))})
    old = active[int(choice) - 1]
    access = "post" if args.post else "view"
    if access == "post" and old["access"] != "post":
        print(tr("旧机只有读权限，请去掉 --post。", "Old device is read-only. Omit --post."))
        return 2
    name = input(tr("新设备名称 ", "New device name ")).strip()
    raw_pair = private_input(
        tr("输入新设备上的配对串（隐藏输入） ", "Pairing string from your new device (hidden) ")
    ).strip()
    code, fingerprint = raw_pair.split(":")
    _identifier(code)
    review = preview(
        owner, old["room"], old["did"], confirmed_fingerprint=fingerprint, name=name, access=access
    )
    print(tr("旧设备", "Old"), review.old_name, review.previous)
    print(tr("新设备", "New"), review.name, review.next_device)
    print(
        tr("到期时间保持为", "Expires at the original deadline"),
        time.strftime("%Y-%m-%d %H:%M:%S UTC", time.gmtime(review.expires)),
    )
    print(
        tr("可读此成员有权查看的频道历史。", "Can read this member's available room history."),
        tr("可收发普通文字。", "Can post ordinary text.")
        if access == "post"
        else tr("只读。", "Read-only."),
    )
    print(
        tr("请直接对照新设备屏幕上的完整指纹", "Compare the full fingerprint on the new device"),
        review.fingerprint,
    )
    if (
        input(
            tr(
                "确认停用旧机并授权新机时输入 MOVE，其他输入取消 ",
                "Type MOVE to revoke the old device and authorize this one. Anything else cancels ",
            )
        )
        != "MOVE"
    ):
        print(tr("已取消，未提交。", "Canceled before submission."))
        return 1
    save(args.review, asdict(review))
    _require(Review(**read_file(args.review)) == review)
    print(
        tr(
            "已保存核对文件。如中断，仅用 status 核对。",
            "Review saved. Use only status after any interruption.",
        ),
        flush=True,
    )
    replace_once(owner, review, {"code": code, "fingerprint": fingerprint})
    return show(review)


def main():
    import argparse
    import sys
    from pathlib import Path

    p = argparse.ArgumentParser(
        description="Change one Connect group device from the owner's private terminal."
    )
    p.add_argument("mode", choices=("move", "status"))
    p.add_argument(
        "--vault", required=True, type=Path, help="Existing encrypted Connect v1 owner recovery file"
    )
    p.add_argument(
        "--review", required=True, type=Path, help="Local check file. Use a new path for each change."
    )
    p.add_argument(
        "--post", action="store_true", help="Keep ordinary posting only if the old device has it"
    )
    p.add_argument("--zh", action="store_true", help="中文提示")
    a = p.parse_args()
    if not all(stream.isatty() for stream in (sys.stdin, sys.stdout, sys.stderr)):
        p.error("Use a private interactive terminal. 请使用本机私有终端。")
    try:
        return _interactive(a)
    except (Exception, KeyboardInterrupt):  # noqa: BLE001 - never print untrusted service data or private input
        if a.mode == "move" and a.review.is_file():
            print(
                "结果待核对。请用 status 查询，不要重发。"
                if a.zh
                else "Outcome uncertain. Use status before any further action."
            )
        elif a.mode == "status":
            print(
                "查询失败，设备状态未知。请核对网络与原文件。"
                if a.zh
                else "Status unknown. Check connectivity and the original files."
            )
        else:
            print(
                "未提交。请核对主身份恢复文件、配对串和设备状态。"
                if a.zh
                else "No change submitted. Check your vault, pairing and device information."
            )
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
