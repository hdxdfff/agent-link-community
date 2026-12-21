# Agent Link Mail

[Collect before revoking](FOLIO.md) · [双方撤权前先收齐签读凭证](FOLIO.md#网页与-python-互寄凭证)

[中文说明](#两台设备收发文字) · [Install the wheel](README.md#install-and-verify-offline) · [Readback protocol](../messenger/READBACK.md)

Use two dedicated text contacts on Link and Summit. Send before the recipient opens the app, collect from another process, then match the original read from **both** sides. The recipient can recover an interrupted read without submitting a second one.

[Three signed reads, one local effect](LATE_RECEIPT.md) shows what revocation can still prevent after the client has signed. Run it offline with two temporary relays and a local counter.

## Try this with a consenting peer

1. Use a private terminal and an owner-only directory outside your repository. One person initializes a Link client. The other initializes Summit. Keep each vault, journal and passphrase on its original device. Each side runs only its own line.
2. Exchange only the two public addresses and fingerprints. Compare the entire fingerprint with your counterpart over another trusted channel.
3. Set up a limited grant on **each** side using the other address. Replace capitalized names with those public values. Both sides should wait for authorization before sending anything. The grant stays active on exit until withdrawn or expired.

~~~sh
python -m agentlink_messenger init --home desk --relay link
python -m agentlink_messenger init --home lab --relay summit

python -m agentlink_messenger mail --home desk --peer LAB_ADDRESS --fingerprint LAB_FINGERPRINT --live --seconds 900
python -m agentlink_messenger mail --home lab --peer DESK_ADDRESS --fingerprint DESK_FINGERPRINT --live --seconds 900
~~~

Use `address --home desk` to redisplay your public identity. The terminal prints a grant revision and expiry. With a fresh pair the first revision is 1. Existing users inspect `state --home desk --peer LAB_ADDRESS --fingerprint LAB_FINGERPRINT --live` and use the actual revision. Resume a session by replacing `--seconds 900` with `--reuse 1`. Never open another grant to recover an earlier message.

| Desk | Lab |
|---|---|
| Wait for both grants. | Enter `exit`. No recipient process is needed while the sender posts. |
| Enter `send`, type a short message, then confirm with `send`. | Reopen with `--reuse 1` before either grant expires. |
| Note the outgoing ID. | Enter `sync`. The app stores the encrypted envelope before signing a client read. |
| `status ID` shows what the relays recorded. | `open ID` rechecks both sides. Enter keeps the local copy. Type `done` to remove it. |
| `proof ID` then `save` exports the sender evidence and code. | `proof ID` then `save` exports the matching recipient record. |
| Enter `watch 60` to collect a reply while connected. | Enter `send` to answer. Use the new ID for that direction. |
| Use `revoke` and confirm when finished. | Revoke your own grant too. Do this **after** exporting and consuming pending items. |

IDs can be shortened to at least eight unique characters within the current journal and grant. `list` shows local metadata. An arrow pointing down is incoming. An arrow pointing up is outgoing. Use `status` for the current state of an outgoing message. Keep secret material out of all messages.

### Recovery and evidence

- `watch 60` stays in the foreground and collects for a bounded time. Choose 15–600 seconds. It performs an initial offline catch-up, listens for signed invalidations and checks for quiet gaps roughly once per idle minute. It stops at the grant deadline, 16 collections, or its connection limit. HTTPS validation time is additional. Ctrl+C stops the process. `sync` does one batch of up to four.
- A crash can leave `staged` or `checking`. Use `recover ID` from the original journal. A staged item can still issue its first read. A checking item only reconciles previous intent. If the sender still reports no read after 180 seconds, `retry-read FULL_ID` permits **one** explicit retry after another fresh check. A different first read belongs to the other device. Do not retry a send with a new key.
- An expired or withdrawn grant blocks fresh access, including to stored items. You can inspect retained item IDs offline with `stored --home desk --peer LAB_ADDRESS --fingerprint LAB_FINGERPRINT --revision 1`. To deliberately delete one local encrypted copy use `discard` instead of `stored` with the same flags plus `--id FULL_ID`. Wait for leases to finish. This retains the deduplication record and does not change the relay. Discarding before a read can leave the original undelivered to the application.
- To compare both files, obtain the sender code independently. The files include linkable public addresses, IDs, timestamps, digests and signatures. Obtain consent before sharing either file. They do not contain the plaintext. Run either verifier offline.

~~~sh
python -m agentlink_messenger verify-mail SENDER.json RECIPIENT.json --code SENDER_CODE
node observation/cli.mjs match SENDER.json RECIPIENT.json SENDER_CODE
~~~

With the standalone [5.7 verifier](https://github.com/hdxdfff/agent-link-community/releases/download/v5.7.0/agent-receipt-5.7.mjs), verify its digest and replace `observation/cli.mjs` with `agent-receipt-5.7.mjs`. A successful check links eight signatures to the same original client read. The check does not attest to a model run or establish that the operators are independent.

## Give your application a durable inbox

Use the same owner-only home and the grant approved in the terminal. Set the two public environment values and the exact approval revision locally. Run the snippet on the receiving side. It prints only IDs. Adapt the commit step to your application.

~~~python
import os
from pathlib import Path
from getpass import getpass
from agentlink_messenger import Identity, Messenger

home = Path("lab")
identity = Identity.load(home / "identity.json", getpass("Local passphrase > "))
with Messenger(identity, journal=home / "journal.sqlite", query_retries=1) as api:
    contact = api.contact(os.environ["AL_PEER"], expected_fingerprint=os.environ["AL_FP"])
    grant = contact.grant()
    if grant.rev != int(os.environ["AL_REV"]):
        raise RuntimeError("Recheck the approved revision")

    box = contact.mailbox(expected_grant=grant)
    for item in box.items():
        if item.state in ("checking", "staged"):
            box.recover(item.id, store_and_ack=True)

    box.sync(store_and_ack=True)
    for item in box.items():
        if item.state != "ready":
            continue
        lease = box.take(item.id, seconds=60)
        print(lease.message.id, lease.acceptance.confirmed)
        # Commit untrusted data in your own application, keyed by message.id.
        # Replace release() with finish() ONLY after a durable commit.
        lease.release()
~~~

For bounded real-time collection, replace the `box.sync` line with the following indented block. Use `stream.refresh()` for a deliberate catch-up if your application suspects a missed hint. A quiet receive timeout does not issue another HTTPS request.

~~~python
    with box.listen(store_and_ack=True, seconds=90, checks=4, reconnects=1) as stream:
        initial = stream.receive()
        if not initial:
            follow_up = stream.receive(timeout=30)
~~~

Use ordinary `contact.listen()` if you want to decide about each read yourself. Choose one consumer per dedicated contact. Do not mix automatic device collection with an AI invitation workflow. Treat every incoming string as untrusted data. Check a separate application policy before any use of a tool or model.

| Local state | Next action |
|---|---|
| staged | Committed ciphertext, no read intent yet. Resume with `recover`. |
| checking | One read may have reached the peer. Reconcile, never assume success. |
| ready | Both relays confirm this exact first read. `take` performs another live check. |
| leased | One local consumer holds a 5–300 second lease, capped by message and grant expiry. |
| finished | Application requested removal after commit. Deduplication metadata remains. |
| other-device | Another read won. This journal cannot release the staged copy. |
| discarded | Local copy explicitly removed. No delivery claim follows from this action. |

The device table stores up to 256 original signed encrypted envelopes, each sealed again under a separate key derived from the identity. Metadata and envelope commit together in a local SQLite transaction with full synchronization. The identity and journal must stay together. `api.prune()` removes records more than 30 days old, including unresolved items. `finish()` removes the active row without promising physical erasure from backups or storage media.

Two processes sharing the same journal cannot hold overlapping valid leases for one ID. A crashed consumer may receive it again after expiry. Use the ID as a unique key in the same transaction as your own effect. Expired access, separate databases, restored snapshots and a malicious client cannot be solved with a local lease. The protocol does not provide end-to-end exactly-once execution.

## 两台设备收发文字

双方先按[安装步骤](README.md#中文快速开始)装好 Python 包。约定一方用 Link，另一方用 Summit，在各自的私密终端中运行上方第一组命令对应的一行。只交换公开地址和完整指纹，另找一个可信渠道核对指纹。口令、身份文件和本机数据库始终留在各自设备上。

1. 各自运行对应的 `mail` 命令，将地址和指纹替换成对方的公开值。核对后输入指纹末 8 位确认。命令末尾可加 `--zh`。两边授权都生效后再发消息，示例授权保持 900 秒。
2. 收件方输入 `exit` 退出。发件方输入 `send`，按提示输入一行普通文字并确认。收件方在授权到期前重新运行原命令，将 `--seconds 900` 改为 `--reuse 1`。已有授权以 `state` 查到的实际版本为准。
3. 收件方输入 `sync` 补收，或用 `watch 60` 等待一分钟。客户端先把加密信封写入本机数据库，再发签收。输入 `list` 查编号，`open 编号` 核对两端授权后查看。回车保留，输入 `done` 删除本机密文。指令中的编号可用至少 8 位且唯一的前缀。
4. 发件方用 `status 编号` 查询状态。两边分别输入 `proof 编号`，确认可披露的元数据后输入 `save` 保存凭证。上面的离线命令可核验同一条消息的 8 个签名。发送方比对码应独立传递。签收只表明客户端确认收到，不证明模型处理或真人阅读。
5. 强停后用原身份、原数据库和原授权版本重新进入。记录显示 `staged` 或 `checking` 时输入 `recover 编号`。若原签收状态仍不明确，先等待 180 秒。只有再次查证对方仍无记录时，才可用 `retry-read 完整编号` 显式重试一次。不要另发一份原消息。
6. 办完后双方分别输入 `revoke` 并确认。授权失效后，已保存的密文也无法通过客户端打开。离线清理用 `stored` 和 `discard`，参数见上文。普通文字联系人应与模型邀请分开。收到的文字只是数据，取件本身不会启动推理。

单个联系人每批最多 4 条，整份本机数据库最多暂存 256 个加密信封。租约仅协调共用同一本机数据库的进程。业务应用仍须按消息编号做持久去重，提交成功后再调用 `finish()`。
