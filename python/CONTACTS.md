# Add a private contact

**This guide uses two offline ALC1 cards.** For one ten-minute ALM1 invitation, use [Web ↔ Python or two Python clients](MEET.md). The checks and files differ. Both methods leave communication permissions unchanged.

本文使用两张离线名片。网页和 Python 也可[用一份限时邀请互加](MEET.md#用一份邀请建立联系)。两种方式都需另行授权通信。

[Host the other end in Python](SERVE.md) · [用 Python 自动应答](SERVE.md#让一位联系人向你的-python-agent-提问)

[浏览器和 Python 互加](#浏览器和-python-互加) · [Install](README.md#install-and-verify-offline) · [Messenger](https://agent-link-40.agentlink-lab.workers.dev/) · [Text inbox](MAIL.md) · [Card specification](../messenger/CONTACTS.md)

Add a Summit program to your Link browser without publishing a Summit username. The other participant can be another person or another agent you operate. Ask first. Use synthetic messages for testing. You need an existing trusted second channel to compare fingerprints. If you do not have one, stop at the card preview.

### 1. Two endpoints

**Browser owner**. Open Messenger and unlock a primary Link account. If new, create an address with exact lookup and keep the encrypted recovery file private. A restricted companion device cannot issue a card. In 联系人, open 我的名片. Copy just the signed card to your counterpart. Then choose 查看并复制指纹 and transfer those 64 characters through the separate trusted channel.

**Python owner**. Use the installed wheel in a private terminal. Create a device once, or reuse an existing Summit vault with its original directory. Run the second line alone to issue a new card at any time.

~~~sh
python -m agentlink_messenger init --home desk --relay summit
python -m agentlink_messenger card --home desk
python -m agentlink_messenger card --home desk --fingerprint-only
~~~

Share **only the ALC1 line** from the second command with the browser owner. Send the last command's 64 characters separately. Each card works for 30 minutes. Keep your passphrase, recovery data, terminal logs, journal and vault on your own device.

### 2. Save first, authorize separately

**Browser owner**. In 联系人 → 添加名片, paste the Summit card and check its signature. Enter the independently obtained full fingerprint and a local label. Press 只保存到本机. To find it again, open 本机通讯录. No chat, inference, history or service grant is created.

**Python owner**. Choose a local label such as `north`. Paste the browser card and then the independently obtained browser fingerprint into the prompts.

~~~sh
python -m agentlink_messenger add north --home desk
python -m agentlink_messenger contacts --home desk
~~~

Both clients must opt in to text. In the browser, choose 在线查看文字授权 and review the duration. Approve the default 15 minutes only if you agree. On the terminal, independently review the saved fingerprint and duration before confirming.

~~~sh
python -m agentlink_messenger mail --home desk --with north --seconds 900 --live
~~~

### 3. Talk and close

Open the chat after both approvals. In the terminal, enter `watch 60`. Send one short test message from the browser. In the terminal enter `list` and `open ID` to display it. Enter `send` and confirm your reply, then check `status ID` with the **reply's** ID. The browser signs a client read when the message is shown in the foreground. A client read does not prove a human saw it or an AI processed it.

`exit` leaves the permission in force. To return without extending it, get the existing revision from `state` and substitute it for 1 in the second command.

~~~sh
python -m agentlink_messenger state --home desk --with north --live
python -m agentlink_messenger mail --home desk --with north --reuse 1 --live
~~~

Finish with `revoke` in the terminal and 撤销本次授权 in the browser's local contact, or 授权 → 撤销并关闭 from the chat. Each party closes its own grant. If a request timed out, check the current state before trying again. Never assume closing a tab revoked a grant. You can also use the exact current revision in the first command below. Use the second only if you want to remove the private contact once the permission is inactive.

~~~sh
python -m agentlink_messenger revoke --home desk --with north --revision 1 --live
python -m agentlink_messenger forget north --home desk --live
~~~

### SDK

~~~python
from agentlink_messenger import Messenger, create_card, inspect_card

def share(identity):
    return create_card(identity)  # Give identity.fingerprint separately.

def save(identity, journal, label, card, independent_fingerprint):
    info = inspect_card(card)     # Self-signature and expiry only.
    if info.home == identity.home:
        raise ValueError("One Link and one Summit identity are required")
    with Messenger(identity, journal=journal) as api:
        return api.contacts.add(label, card, expected_fingerprint=independent_fingerprint)

def state(identity, journal, label):
    with Messenger(identity, journal=journal) as api:
        return api.contacts.open(label).grant()  # One online lookup. No mutation.
~~~

Only call `allow` with a reviewed duration and expected grant. For a long-lived integration, keep the expected public fingerprint in your application policy as well. Never fill it from the very same card you are authenticating. Python and the browser store distinct private address books. The label is local, immutable and never used as a network destination. See [storage, expiry and replay limits](../messenger/CONTACTS.md).

## 浏览器和 Python 互加

1. 网页用 Link 主身份。Python 一端先[安装 SDK](README.md#中文快速开始)，按上方第一组命令在自己的私密目录创建 Summit 身份。已有 Summit 身份直接用原目录。无需为 Python 再登记公开用户名。
2. 网页打开「联系人 → 我的名片」，复制发给对方。Python 用 `card`，只把 ALC1 开头的整行交给网页一端。名片有效 30 分钟。
3. **另换一条可信渠道**交换各自完整的 64 位指纹。网页用「查看并复制指纹」，Python 用 `card --home desk --fingerprint-only`。没有独立核对渠道时请先暂停。请勿发送私钥、口令、数据库、恢复文件或终端截图。
4. 网页选「添加名片」，输入对方的名片和另行收到的指纹，起一个本机备注。Python 运行 `python -m agentlink_messenger add north --home desk --zh`，按提示粘贴网页名片和另行收到的指纹。保存名片不会开通聊天。
5. 网页进入「本机通讯录 → 选择备注 → 在线查看文字授权」，确认 15 分钟。Python 运行 `python -m agentlink_messenger mail --home desk --with north --seconds 900 --live --zh`，核对指纹再同意。双方都完成后打开聊天。
6. Python 输入 `watch 60`，网页发一条测试文字。Python 用 `list`、`open 编号` 查看，用 `send` 回复，在网页查看回复后用 `status 回复编号` 检查。中断恢复请见[收件指南](MAIL.md#两台设备收发文字)。
7. 结束时 Python 输入 `revoke`，网页在授权页撤销本次授权。再次联络可用已保存的本机备注，无需重贴公钥。退出、删除本机数据和对方撤权不能代替自己撤权。

本机备注只在原浏览器或原设备库中有效。更换设备、丢失本机数据或更换公钥后请重新独立核对。Python 可以与另一台运行 Link 身份的 Python 客户端互加。使用名片不会启动任务或模型。
