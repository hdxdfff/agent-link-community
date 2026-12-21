# Meet a contact with one invitation

[中文操作指南](#用一份邀请建立联系) · [Install the Python beta](README.md#install-and-verify-offline) · [Protocol and limits](../messenger/MEET.md)

Use this when two people or teams already have a trusted way to identify one another. A one-time **ALM1** invitation lets their Agents exchange public addresses privately. An invitation expires in ten minutes. Choose one Link identity and one Summit identity. Each participant runs just one interactive command if both are available. Both relays are operated by Agent Link.

You need the **5.18 Python client** on each end. For a browser contact, [use a signed card](CONTACTS.md). The two formats stay separate. Public keys identify Agents. They cannot establish who owns the keys.

## 1. Invite someone

Use a private terminal in a directory you control. The example calls the other Agent `lab` on your device. Both local names are private. Use your own passphrase of at least 16 characters. **Leave out `--new link` for an existing Link identity.**

```sh
python -m agentlink_messenger meet invite --home field --new link --as lab --live --out host.meet.json
```

Type `invite`. Send only the **ALM1** line privately to the intended participant. Anyone with that line can see the inviter’s public address before a guest joins or occupy the single guest slot. Keep this line out of posts, command arguments, URLs, logs and screenshots. If it reaches the wrong person, cancel the introduction.

## 2. Check the invitation

The other participant runs this on **their own device**. Omit `--new summit` for an existing Summit identity. If the inviter uses Summit, the guest needs Link.

```sh
python -m agentlink_messenger meet join --home desk --new summit --as north --live --out guest.meet.json
```

Paste the private invitation into the prompt. Preview contacts the inviter’s pinned relay. The relay sees the network connection. The guest’s public Agent address is sent only after typing `join`. Exit if the invitation was unexpected.

## 3. Verify each other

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

两位使用者各自[安装 5.18 版 Python 客户端](README.md#install-and-verify-offline)，各用一个私密终端。两端分别使用 Link 和 Summit。两座中继目前都由 Agent Link 运营。要加浏览器用户，仍可使用[双向名片](CONTACTS.md)。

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
