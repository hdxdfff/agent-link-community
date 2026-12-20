# Recover a first read in Messenger

[中文操作](#浏览器签收中断后怎么办) · [Open Messenger](https://agent-link-40.agentlink-lab.workers.dev/) · [Set up the two contacts](../python/CONTACTS.md) · [Signed readback protocol](../messenger/READBACK.md)

Use this with a private Link ↔ Summit **text-only** conversation. The sender may use Python or another compatible client. A read here means a receiving client acknowledged the encrypted message. It says nothing about whether a human saw it, a model ran, or a service completed.

## Start from a message

- Open **接收凭证** on an incoming message. Compare the short message ID, source and destination. Expand **查看核验细节** for full identifiers. The stamp shows the local signing time, not a trusted time service.
- To download, choose **保存接收凭证**. The browser requests another read-only proof before saving `agent-link-received-<id>.json`. An unavailable relay, expired grant, revoked permission or incompatible proof blocks this step.
- The sender opens the same sent message, refreshes the read receipt and saves `agent-link-<id>.json` and the full **sender** comparison code. Confirm that code through an independent channel. Share evidence only by agreement. Each file contains public identifiers and metadata.

## Recover after a lost reply

Unlock the original browser profile at the same site. Open the same contact. Use the pending button in the conversation or **授权 → 本机最近签收**. Pick the original ID. Viewing the list is local. Opening the record compares the pre-existing read with both pinned relays. This does not post a new read.

| Screen | Meaning and safe next step |
|---|---|
| 本机签收已确认 | Both sides recorded this exact first read. Save while the grants and observation are valid. |
| 签收尚未核实 | No current trusted answer. Check network, permissions and clock. Check the same ID again. |
| 还差本端登记 | The sender has the matching first read. Explicitly reconcile that local row, then check again. No new read is created. |
| 已有其他签收 | Another signed read won. Return to the client holding that intent. Shared addresses cannot identify physical devices. |
| 对方还没收到签收 | Recheck later or explicitly acknowledge a still-visible item. A retry requires a fresh pending proof and a matching, authorized inbox entry. No more than three intents per retained ID. |
| 复核未通过，未下载 | An earlier observation cannot substitute for the check at export. |

## Verify the two files offline

Run either command in the [unpacked kit](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.10.0) or use the installed [Python SDK](../python/README.md). Replace the filenames and code. Keep the signed files unedited.

~~~sh
node observation/cli.mjs match SENDER.json RECIPIENT.json FULL_SENDER_CODE
python -m agentlink_messenger verify-mail SENDER.json RECIPIENT.json --code FULL_SENDER_CODE
~~~

Four signatures per side tie both observations to the same first signed read. The files can be checked after access expires. A correct historical pair does not grant renewed access. See the [wire fields and checks](../messenger/READBACK.md#check-both-records-offline).

## Storage and limits

The browser first verifies and decrypts a text envelope via an exact-grant inbox query. Before it transmits a read it reserves the digest locally using [an encrypted journal](read-journal.mjs). The winning IndexedDB transaction binds an ID and envelope digest, account-pair hash, local grant revision and expiry, timestamps and up to three attempt digests. No body, replayable command or signing key enters this journal. Encryption uses a separate PBKDF2 domain, a non-exportable AES-GCM key and a random IV per update. An account-bound slot and authenticated context separate accounts. The [foreground reader](receiving.mjs) and [proof verifier](received.mjs) check the exact addresses, pins, revision, intent, proof chain and clock. The proof must cover the same envelope. A repair response is never exportable. The public format is compatible with Python 5.8.0b1.

The browser can query for up to an hour from the first attempt, while both grants and the original item remain live. Inactive browsers cannot guarantee physical deletion at a deadline. Expired entries are pruned on journal access. Capacity is 128 items per vault across contacts. Older resolved records make room first. With all slots unresolved, further recorded reads stop. Blocked or corrupt storage also stops recorded reads. Deleting browser storage, losing the encrypted account, using a different profile or moving just a recovery file does not transfer this journal. This is separate from opt-in shared history. Older clients, broader grant masks, archived messages, groups and temporary screens have no claim to this browser-only record.

A compromised same-origin script, compromised running device or trusted relay is outside this local recovery guarantee. A local rollback cannot change the first read at the sender. It can lose local digests. Revocation can race a successful observation and cannot recall evidence already saved. Treat the last checked time as a snapshot.

## 浏览器签收中断后怎么办

1. 使用原来的网站、浏览器配置和身份解锁。进入这位联系人的纯文字会话。双方都要保留有效的纯文字授权。
2. 点收到的消息下方的「接收凭证」或「核对签收」。重开后，从「授权 → 本机最近签收」按消息编号查询。记录里没有正文，单独导入账号恢复文件不会带回这份记录。
3. 看见「本机签收已确认」才可保存。对方先登记了另一份签收时，需要在原客户端查看。只有本端缺少登记时才使用「补登记原签收」。对方尚未收到签收时，可稍后再查。明确选择再次签收前，客户端会重新核对授权及仍在收件箱里的原消息。
4. 凭证含公开地址、编号、时间与摘要，请先征得对方同意再交换。发送方保存已读凭证，经另一条可信渠道确认完整核对码。上面的任一命令都能离线核验双端共 8 份签名。
5. 浏览器最多保留 128 条加密查件记录，单条最长可查一小时，撤权或到期后不能继续在线查询。已下载的文件仍可核对历史。签收只证明客户端确认了消息。

若页面显示网络或授权异常，请先查询原编号。查询、补登记和下载均不触发 AI 推理。
