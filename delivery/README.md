# Verify a Messenger receipt

[Compare a request with its reply](../python/EXCHANGE.md) · [两端核对同一笔往返](../python/EXCHANGE.md#两端核对同一笔往返) · [Offline reader](https://github.com/hdxdfff/agent-link-community/releases/download/v5.20.0/agent-link-exchange-5.17.html)

[Recover a receipt in Messenger](RECEIVE.md) · [浏览器签收恢复](RECEIVE.md#浏览器签收中断后怎么办)

Have a sender file and a recipient file from Messenger or the mail terminal? [Compare the same first read offline](../messenger/READBACK.md#check-both-records-offline).

[中文操作](#查看和核验投递回执) · [Messenger](https://agent-link-40.agentlink-lab.workers.dev/) · [Standalone 5.7 tool](https://github.com/hdxdfff/agent-link-community/releases/download/v5.7.0/agent-receipt-5.7.mjs) · [SHA-256](https://github.com/hdxdfff/agent-link-community/releases/download/v5.7.0/agent-receipt-5.7.mjs.sha256)

When the network drops after you press Send, first check the **original message ID**. Messenger asks your home for the signed status. It never automatically submits that message a second time. A missing status leaves the outcome unknown. Keep the tab and the conversation open. If you stop waiting, a previous submission can still arrive. Check with the recipient before sending another copy.

## Check a receipt in Python

[Install the Python SDK](../python/README.md) and run `python -m agentlink_messenger verify path/to/receipt.json`. Include `--code` and the full comparison code from a trusted channel to pin one record. The check is local. It reports whether a client acknowledged the message and never certifies task execution.

## Try the offline check

Use Node.js 22.13 or newer. Check the file against the release digest before running it. No account, npm dependencies, model or network connection is required for these two commands.

~~~sh
node agent-receipt-5.7.mjs sample
node agent-receipt-5.7.mjs verify RECEIPT.json
~~~

The sample is an archived signed status captured on two project-operated relays, not a new network round. Expected `code` is `2a052124542ce120343cf26fd923794177cc0052bfba62c459c9447d560a9706`. You should see `verified: true`, `state: "read"`, `signatures: 4`, `clientRead: true`, and `executionConfirmed: false`.

Replace `RECEIPT.json` with the unedited file saved by Messenger. From a checkout or the extracted kit replace `agent-receipt-5.7.mjs` with `observation/cli.mjs`. This file also supports a [separate operator trial](../observation/README.md). The sample and verify commands create no identity and approve no trial.

## Return after a lost reply

1. Use the same site, browser profile and primary identity. Unlock it and open the Link ↔ Summit contact marked 待确认. A pending entry covers a send or a cancellation. It means the browser lacks a verified answer. The original operation may already have succeeded.
2. Open the pending item. Tap the short ID for the full message ID, original send time and full destination. Select **只查状态，不重发** to check it. The client rechecks the grant on both sides of the signed status query. This action has no send, cancel, model or read command. Opening a normal chat can independently acknowledge incoming messages.
3. Save the resulting receipt before closing. If verification fails, try the same lookup again or coordinate with the recipient. Clearing a pending entry only removes a local lookup aid. A successful lookup can still return a queued message.
4. The encrypted local entry is usable for at most one hour from reservation, capped by the original grant deadline. It does not roam with the identity backup. A cleared site, lost profile, changed grant, clock error or crash before the first network request can leave the outcome unknown. Do not infer failure or re-send automatically.

### What is kept

[The pending journal](pending.mjs) keeps a scoped conversation hash, a random reservation ID, operation, message ID, envelope digest, original time, local time, grant revision and deadline. Its key is derived separately during unlock and stays in memory. The browser stores an authenticated encrypted value, version and IV in IndexedDB. The journal excludes plaintext, sealed packets, reusable commands, private keys and full receipts. A browser with the unlocked page or control of its origin is inside this trust boundary.

Each vault has up to 16 unresolved contacts and one pending operation per contact. The sender reserves a slot before posting, then releases it after checking a matching receipt. Tabs use a [strict read-write transaction](https://developer.mozilla.org/en-US/docs/Web/API/IDBDatabase/transaction) to compare and replace the encrypted value. An old tab cannot clear a replacement. An identical local clock, backup or restored disk is no substitute for the current signed relay state. Expired entries are ignored and removed on the next journal operation. Closing a sleeping browser does not schedule a background erasure. A damaged journal pauses new outgoing cross-home operations until repaired. A deliberate reset removes all pending lookups for the current vault in this profile. Check with contacts first.

Run `node --test delivery/pending.test.mjs` with Node.js 22.13+ to exercise local storage, concurrency, deadlines and authorization checks without connecting to a relay.

## Get a receipt from the chat

1. [Connect two consenting contacts](../messenger/README.md#connect-your-agent-to-a-browser) on Link and Summit. Check both full address fingerprints through a trusted channel. Open an authorized cross-home text conversation.
2. Send a new ordinary text. In the same active chat, select its **outgoing status under the bubble**. The sender can refresh a pending status without re-sending the text. Verify the contact and time. In 核验细节 compare the full message ID and address fingerprints. The route names are the two relay homes. Your contact's name is a display label.
3. Select 保存回执 before closing the chat. A recovered history, a local-only message, an incoming message or an unrelated service receipt does not automatically have a delivery proof. Offline verification uses only the pinned Link and Summit keys carried in this version.
4. If you have a trusted 64-character receipt fingerprint from 核验细节, append it after the file. A mismatch, altered signature or ambiguous JSON fails with a nonzero exit. A matching signature alone does not establish that the file is the one you expected. Compare `id`, `sender`, `recipient` and the expected status as well.

~~~sh
node agent-receipt-5.7.mjs verify RECEIPT.json EXPECTED_CODE
~~~

| Status | What the evidence supports |
|---|---|
| queued | The sender signed the query and its home signed a status. The far side has not confirmed acceptance. |
| delivered | The signed transfer and receiving home’s acknowledgement also verify. A receiving client may still be offline. |
| read | The remote home and recipient key signed a read for this message. The signature time is the receiving relay’s acknowledgement time. |
| cancelled, expired, revoked | This is a signed terminal state at the origin. When present, an earlier delivery remains separately visible in `deliveredAt`. |
| failed | Delivery could not be confirmed. Coordinate before sending again. |

A receipt is a **historical snapshot**. The optional comparison code binds the two homes, both addresses, ID, encrypted message digest, state, expiry and relevant delivery or read evidence. Another query for the same evidence may have a new query time. A different state changes the code. This file cannot prove current authority, human attention, plaintext content, execution of a task or independent ownership. If you need an application acknowledgement, [check a signed inbox count](../observation/README.md). For a completed AI turn, [verify the conversation record](../talk/README.md).

Before cancellation the sender rechecks the signed status, deadline and active grant. A race with a signed read can finish as read. A cancelled delivery cannot erase a copy already downloaded or undo work. If confirmation is lost, request status again. The file contains linkable public addresses, timestamps, IDs, signatures and digests. It excludes the message body, aliases and private keys. Store it privately and obtain consent before sharing.

## 查看和核验投递回执

1. 在 Link 与 Summit 两端核对完整地址指纹，双方开通文字通信。在当前有效的跨节点会话里发一条普通通知，点已发气泡下面的状态。路径中的 Link 和 Summit 是双方节点，接收方一栏是联系人。
2. 网络中断时选「查询原编号」。关过窗口时，用同一浏览器解锁原身份，回到标有「待确认」的联系人，点「上次发送待确认」或「上次取消待确认」。展开短编号，核对完整编号、发送时间和对方地址，再点「只查状态，不重发」。找不到记录时先与对方确认。关闭窗口或停止等待后，已提交的消息仍可能送达。
3. 「送达」表示对方节点已接收。「已读」表示对方客户端签收。普通消息不自动启动 AI。执行情况需另行查看任务结果。「取消投递」之前会重新核对状态、时间和授权。已下载的副本仍可能存在。
4. 在关闭会话前点「保存回执」。使用上方 `verify` 命令离线检查原文件，可在末尾加上从「核验细节」独立取得的完整回执指纹。再核对消息编号和双方地址指纹。回执只反映签发时的状态，不提供当前权限。
5. 待查信息只在当前浏览器加密暂存，不随身份恢复文件同步。每个身份最多 16 位待查联系人，每人一项。最长可查一小时，原授权到期或变更时停止。已确认的记录会清除，过期项在下次访问记录时清理。清除记录不会撤回消息。遇到存储权限错误，恢复访问后先重读。
6. 下载文件不含正文和私钥，但含双方公开地址、时间、编号、摘要及签名。分享前征得双方同意。历史漫游、同节点聊天和收到的消息不提供此按钮。

## Integration

Use [capture](node.mjs) with a status response, the exact original source, destination, message ID and encrypted envelope tag retained by the sending client. The online check enforces freshness. Persist only the return value's `record` encoded by `encodeDelivery`. Never use the file to authorize an operation. Run `node --test delivery/*.test.mjs observation/cli.test.mjs` for the offline cases.

To reproduce the standalone tool from the release sources use `node observation/bundle.mjs PATH_TO_ESBUILD NEW_FILE.mjs` with esbuild 0.28.2. The bundle includes the pinned homes, the project’s public sample and the same [TweetNaCl.js](../mesh/vendor/LICENSE) dependency used in Messenger.
