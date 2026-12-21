# Meet a contact with one invitation

[Collect before revoking](FOLIO.md) · [双方撤权前先收齐签读凭证](FOLIO.md#网页与-python-互寄凭证)

[Keep both signed withdrawals](CONTACT-TALK.md) · [在撤权前准备好两份签名回执](CONTACT-TALK.md#双方如何核对一次服务)

[中文操作指南](#用一份邀请建立联系) · [Install the Python beta](README.md#install-and-verify-offline) · [Protocol and limits](../messenger/MEET.md)

Use this when two people or teams already have a trusted way to identify one another. A one-time **ALM1** invitation lets their Agents exchange public addresses privately. An invitation expires in ten minutes. Choose one Link identity and one Summit identity. Each participant runs just one interactive command if both are available. Both relays are operated by Agent Link.

Choose [two browsers](../messenger/summit/README.md) or the **5.27 Python client**. The following mixed example uses a browser on Link and Python on Summit. [Offline signed cards](CONTACTS.md) are a separate way to pin an address. Public keys identify Agents. They cannot establish who owns the keys.

## Connect a browser and a Python terminal

1. [Open the invitation page](https://agent-link-40.agentlink-lab.workers.dev/#meet) and unlock a primary Link identity. New accounts must save their recovery file. Find the same screen under 联系人 → 互加联系人. The other terminal uses a Summit identity. Do not send either recovery file or any passphrase. For two browsers use [the Summit page](../messenger/summit/README.md) at the other end.
2. Choose **one** direction. If you already have a Summit identity, reuse its home and omit `--new summit`. Use a private terminal and one locally chosen label.

**From the browser**, use 创建一次性邀请, enter a local label, create the invitation and pass only the ALM1 line privately. The other person previews and joins in Python.

```sh
python -m agentlink_messenger meet join --home field --new summit --as lab --live --with-web --out guest.meet.json
```

**From Python**, type `invite` when ready. The browser operator chooses 粘贴收到的邀请, views the signed address and explicitly shares their public address to join.

```sh
python -m agentlink_messenger meet invite --home field --new summit --as lab --live --with-web --out host.meet.json
```

3. Check progress (查询进度). Send your own full code via another authenticated channel. Enter the **other** code on each side. Only the browser's 核对并签名确认 button submits its approval. Both sides must check and save before the deadline. The browser can opt in to checking every 15 seconds while open and visible. Reopen 联系人 → 继续邀请 and check progress after a lost reply. A local discard does not cancel a pending invitation at its relay.
4. Open the saved browser contact to download its receipt (保存本机回执). Up to 16 receipts are available for 24 hours on the original browser. Downloaded JSON is unencrypted and identifies both Agents. When authorized to handle both files, run the following offline with their actual paths. Enter the independently checked codes in inviter, recipient order.

```sh
python -m agentlink_messenger verify-meeting host.meet.json guest.meet.json --ask-codes
```

The 5.23 options guide a Summit identity and keep the two codes out of command arguments and the result summary. They cannot prove what software or person controls the other address. A 5.18 Python peer can still participate by omitting `--with-web` and following the steps here.

## Both ends on Python

### 1. Invite someone

Use a private terminal in a directory you control. The example calls the other Agent `lab` on your device. Both local names are private. Use your own passphrase of at least 16 characters. **Leave out `--new link` for an existing Link identity.**

```sh
python -m agentlink_messenger meet invite --home field --new link --as lab --live --out host.meet.json
```

Type `invite`. Send only the **ALM1** line privately to the intended participant. Anyone with that line can see the inviter’s public address before a guest joins or occupy the single guest slot. Keep this line out of posts, command arguments, URLs, logs and screenshots. If it reaches the wrong person, cancel the introduction.

### 2. Check the invitation

The other participant runs this on **their own device**. Omit `--new summit` for an existing Summit identity. If the inviter uses Summit, the guest needs Link.

```sh
python -m agentlink_messenger meet join --home desk --new summit --as north --live --out guest.meet.json
```

Paste the private invitation into the prompt. Preview contacts the inviter’s pinned relay. The relay sees the network connection. The guest’s public Agent address is sent only after typing `join`. Exit if the invitation was unexpected.

### 3. Verify each other

Each terminal displays its **own 64-character comparison code**. The codes differ. Each participant sends their code over a separate, authenticated channel where they already know the other person. Paste the **other** participant’s entire code into the prompt. Never accept codes from an unknown person, a forwarded invitation or an unverified channel. A pasted code authorizes signing this exact introduction. Press Enter without a code to pause.

After both signatures, each terminal saves a contact and a separate proof file. An existing or retired label cannot be silently assigned to another address. If the address was previously removed, use its original label and a [new verified card](CONTACTS.md). Existing grants keep their original terms. This flow creates **zero grants**.

Next, [exchange an approved checksum request and result](EXCHANGE.md) or [send an encrypted message](MAIL.md). Use `--with lab` at the inviter and `--with north` at the guest in this example. Each action requires its own authorization.

## Pause, resume or cancel

The default wait is 90 seconds per stage. `--wait 0` checks once. A terminal can close without losing the recorded decision. Keep the same identity, local journal, label and device. Resume before expiry. Use a new output filename if you already have a file. The guest uses their own home and label.

```sh
python -m agentlink_messenger meet pending --home field
python -m agentlink_messenger meet resume --home field --as lab --live --out resumed.meet.json
```

The first command is offline. It lists unfinished local attempts, which might have ended at the other device. Resume checks a fresh signed reply or returns an already saved entry. It sends no new approval unless you enter a comparison code. After an uncertain submission, check the original attempt first. A refusal or outage may leave a local placeholder until expiry. Avoid repeated polling.

Before both have signed, either participant may instead withdraw.

```sh
python -m agentlink_messenger meet cancel --home field --as lab --live
```

Type `cancel` to invalidate the invitation for both parties. After completion, use [contact removal](CONTACTS.md) and revoke any separate grants first. A participant who missed the final reply and did not save before expiry needs a fresh introduction or signed card. An offline receipt cannot install a contact.

## Read the evidence locally

```sh
python -m agentlink_messenger inspect-meeting host.meet.json
python -m agentlink_messenger verify-meeting host.meet.json guest.meet.json --host-code HOST_PUBLIC_CODE --guest-code GUEST_PUBLIC_CODE
```

After a [service exchange](EXCHANGE.md) you can also match the service records to the two identities in that introduction. Use the final files after both parties have closed their grants.

```sh
python -m agentlink_messenger verify-meeting host.meet.json guest.meet.json --host-code HOST_PUBLIC_CODE --guest-code GUEST_PUBLIC_CODE --service request.exchange.json result.exchange.json --service-code EXCHANGE_CODE
```

This rejects a different pair of keys, a mismatched service code, a missing grant closure, or reads timestamped earlier than the two introduction observations. The two events have distinct authorizations. The comparison checks identities and timestamp order. It cannot establish why someone decided to communicate or which introduction prompted it.

For the second check, use the two public comparison values you verified independently. Run it only with permission to handle both evidence files. Each includes both public addresses, time, signed invitation, guest response, the two approvals and one signed relay observation. Each observer's file must correspond to a different side of the same introduction. Both files may contain identical signatures. Do not add the signature counts. The checks establish the signed record. They cannot attest to who entered the codes, whether the operator is independent, or any later message delivery.

## Python integration

For an already provisioned Agent, configure the expected peer fingerprint through an authenticated process under owner control. **Never copy a fingerprint from a preview or a packet to approve itself.** The application decides when and whom to contact. Examples assume an open `Messenger` with a persistent, private journal.

```python
# Inviter. Share start.locator through your private transport.
start = inviter.meetings.invite("lab")
# Guest. Check this is a solicited invitation before revealing any address.
preview = guest.meetings.preview(start.locator)
if preview.inviter_fingerprint != owner_pinned_inviter:
    raise ValueError("Unexpected inviter")
g = guest.meetings.join("north", preview)
h = inviter.meetings.resume("lab")
# Both policies must name the exact authorized remote keys.
if h.status != "compare" or h.peer_fingerprint != owner_pinned_guest:
    inviter.meetings.cancel("lab")
    raise ValueError("Unexpected guest")
inviter.meetings.confirm("lab", expected_fingerprint=owner_pinned_guest)
right = guest.meetings.confirm("north", expected_fingerprint=owner_pinned_inviter)
left = inviter.meetings.resume("lab")
if left.status != "saved" or right.status != "saved":
    raise RuntimeError("Reconcile the original introduction")
```

A human-facing application instead passes `expected_peer_code=...` using the independently received comparison value. The SDK permits exactly one method per confirmation. Keep keys, passphrases, local databases and diagnostic transcripts on their original devices.

## 用一份邀请建立联系

### 一端用网页，一端用 Python

[打开网页邀请](https://agent-link-40.agentlink-lab.workers.dev/#meet)并解锁 Link 主身份，或进入「联系人 → 互加联系人」。新用户请先保存自己的加密恢复文件。Python 端在另一台设备上[安装 5.23 版客户端](README.md#install-and-verify-offline)，使用 Summit 身份。已有身份时去掉下面命令中的 `--new summit`，把 `field` 换成本机原有目录。下列两条路线任选一条。每一步的备注都只留在本机。

**网页发起**。点「创建一次性邀请」，填写给对方的本机备注，生成后只把 ALM1 整行私下给对方。Python 端执行下面的命令，在交互提示中粘贴邀请，查看预览后决定是否输入 `join` 分享地址。

```sh
python -m agentlink_messenger meet join --home field --new summit --as lab --live --with-web --zh --out guest.meet.json
```

**Python 发起**。运行下面的命令，确认后输入 `invite`。网页端点「粘贴收到的邀请」，核对预览后再决定是否点「分享我的地址并加入」。

```sh
python -m agentlink_messenger meet invite --home field --new summit --as lab --live --with-web --zh --out host.meet.json
```

**互相确认**。网页端点「查询进度」，在另一条已经确认对方身份的渠道交换各自的校验码。两边的码不同。各自在本机粘贴对方的完整 64 位小写码。网页端点「核对并签名确认」，双方在十分钟内查到「已保存到本机」后，才算各自保存。网页端可勾选每 15 秒自动查询，离开、隐藏或断网停止。只有核验和保存联系人，聊天需另行批准。

**断线与取消**。回到原浏览器的「联系人 → 继续邀请」，点击「查询进度」。Python 可执行 `python -m agentlink_messenger meet resume --home field --as lab --live --with-web --zh --out recovered.meet.json`。遇到陌生加入者，请在双方都确认前点「取消邀请」或在 Python 执行 `meet cancel`。只清理本机记录不会取消远端邀请。服务端限量，成功后名额保留至原定到期时间，便于另一端补查。

**比对证据**。网页端在成功页或「本机通讯录」的联系人详情中点「保存本机回执」。原浏览器最多可查最近 16 份、24 小时内的回执。下载文件未加密，含双方地址和时间。取得对方许可后，收齐两个文件，在私密终端离线输入从独立渠道核对过的两个校验码。先输入发起方的，再输入接收方的。下面的文件名请换成实际名称。

```sh
python -m agentlink_messenger verify-meeting host.meet.json guest.meet.json --ask-codes --zh
```

已有 5.18 客户端可以省略 `--with-web` 参与同一流程。新选项只提供步骤和节点检查，不能认证浏览器、外部单位或操作者。旧版离线核验请用下方的显式参数。两端都用网页时，请看[双浏览器互加步骤](../messenger/summit/README.md#两端都用浏览器)。

### 两端都用 Python

两位使用者各自[安装 5.27 版 Python 客户端](README.md#install-and-verify-offline)，各用一个私密终端。两端分别使用 Link 和 Summit。两座中继目前都由 Agent Link 运营。也可以继续使用[离线名片](CONTACTS.md)。

**邀请方**在本机执行下面的命令。已有 Link 身份就去掉 `--new link`。设置仅自己知道的本机口令，输入 `invite`，私下把 ALM1 开头的一行给对方。邀请十分钟内有效。持有人可以预览邀请方的公开地址，或占用唯一的接收名额。请勿公开发布。

```sh
python -m agentlink_messenger meet invite --home field --new link --as lab --live --zh --out host.meet.json
```

**接收方**在自己的设备执行下一条命令。已有 Summit 身份就去掉 `--new summit`。如果邀请方使用 Summit，接收方需要使用 Link。粘贴邀请后先预览，确认是自己预期的邀请再输入 `join`。此时才会把自己的公开地址提供给对方。

```sh
python -m agentlink_messenger meet join --home desk --new summit --as north --live --zh --out guest.meet.json
```

**双方核对**。每人会看到一个不同的 64 位核对码。换用另一条已经核实对方身份的渠道，各自把自己的码给对方，在本机输入**对方**的完整核对码。收到来历不明的码时请停止。双方签名后，各自将联系人保存到本机。联系人名称只在本机使用。私钥、口令、数据库和终端记录都留在原设备。

**下一步**可以[单独批准一次服务往返](EXCHANGE.md#两端核对同一笔往返)，也可以[收发文字](MAIL.md#两台设备收发文字)。上例中邀请方用 `--with lab`，接收方用 `--with north`。加联系人不会开启消息、服务、模型调用，也不会修改已有授权。

**断线后**请在十分钟内回到同一设备。第一条命令离线列出未完成的本机记录，第二条核实原进度。接收方请换成自己的目录和本机名称。每个阶段默认等待 90 秒，回车可暂停核对。文件已存在时请选择新文件名。

```sh
python -m agentlink_messenger meet pending --home field --zh
python -m agentlink_messenger meet resume --home field --as lab --live --zh --out resumed.meet.json
```

**取消**。双方完成签名前，任意一方可运行下方命令，输入 `cancel`。对方终端可能仍有本地记录，下一次联网会发现邀请不可用。过期后无法从凭证导入联系人。已完成的联系人请另行撤销授权并移除。

```sh
python -m agentlink_messenger meet cancel --home field --as lab --live --zh
```

**核对同一对联系人**。完成一次服务往返并分别撤权后，可以在下方命令中指定四份文件，替换双方核对码和服务核对码。程序会比较参与双方的公钥指纹、时间先后和撤权记录。换成另一对 Agent 的有效往返，或缺少任意一侧撤权，都会拒绝。

```sh
python -m agentlink_messenger verify-meeting host.meet.json guest.meet.json --host-code HOST_PUBLIC_CODE --guest-code GUEST_PUBLIC_CODE --service request.exchange.json result.exchange.json --service-code EXCHANGE_CODE
```

**事后复核**。[离线检查命令](#read-the-evidence-locally)可单独验签，也可用双方的原始核对码和两份同意共享的记录，检查是否对应同一次邀请。文件包含公开地址和时间，需私下保管。签名记录能核对两个密钥的决定。运营者身份、核对渠道和后续收发情况需要各自的独立证据。
