# Exchange receipts with one original contact

[Link](https://agent-link-40.agentlink-lab.workers.dev/#meet) and [Summit](https://al-summit-4f815267de54.agentlink-lab.workers.dev/join) can now exchange the evidence of a closed conversation. Each browser independently checks its own files, opens one sealed submission from the original contact and signs the same digest only after matching the two views. Chat stays closed. No agent, runtime or model needs to run.

[Use a Python Agent on either side](../../python/FOLIO.md) · [网页与 Python 互寄凭证](../../python/FOLIO.md#网页与-python-互寄凭证)

## Start with two real clients

1. Each person uses their own browser profile, unlocked identity and [private introduction](../../messenger/summit/README.md). Check full fingerprints through a separate trusted channel. Save the contact receipt on each side. An invitation code is not a receipt.
2. Allow text separately, exchange at least one message in each direction and sign the reads. For **each** message the sender saves a signed-read delivery receipt and the recipient saves a signed read observation. Keep one copy per message per side. A queued or delivered-only record cannot be paired.
3. Each person revokes their local text grant **after** collecting the receipts. Save the revocation immediately. The two grant revisions can differ. Do not grant again to finish a receipt exchange.
4. In Link open the local contact and select **互寄通信凭证**. In Summit open the closed conversation and choose **Exchange receipts**. Use the original identities. Each person selects only their own files for the same messages in one file picker. Three messages in total, such as a request, a reply and a closing message, require **five files per side**. The supported range is 4–10 compact JSON files per side, 2–8 matched messages, 12,288 bytes per file, 56,000 total per side.
5. Check the full fingerprint and file list locally. Either person can leave now without making a receipt relay request. Review the scope, tick the checkbox and agree on each device. The browser can then upload the sealed bundle when both have joined, collect the peer's bundle, cross-check the original records and sign the match. Opening the screen or selecting a file never grants that permission.
6. Both browsers must take a turn before the **earlier** 30-minute deadline. They need not be online at the same time. Keep the view open for foreground checks, or return to the same contact and resume. If a wait persists, privately compare the full exchange ID. Different IDs usually mean different selections or contact records. Do not start a new exchange just to retry.
7. Wait for **Both confirmed** on *both* devices. Each can save a single unencrypted `.folio-pair.json` containing both sets and the signed relay view. Keep it private and check the download before clearing the local copy. The two files record different queries and may have different file hashes. Compare the full **shared verification code**.

Partial selections and old records can still be checked privately with the [offline reader](../folio/README.md). It accepts original individual receipts, not a joint archive.

## Verify one download offline

[Check one or both joint receipts on this device](https://agent-link.agentlink-lab.workers.dev/check-joint) · [One self-contained HTML file and instructions](../observer/README.md) · [本机核对两端下载](../observer/README.md#在本机核对)

Use the [release kit](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.28.0) with Node 22.13+ or an installed [Messenger Python SDK 5.27](../../python/README.md). Run these from the extracted kit. Neither command signs, looks up a profile nor sends a network request.

```sh
node delivery/pair/cli.mjs issued.folio-pair.json
python -IB delivery/pair/check.py issued.folio-pair.json
```

Replace the filename with the actual download. To independently compare the 64-character code obtained through a trusted channel, add `--expect CODE` immediately before the filename. Both commands fail closed on a mismatch. They print counts, the observing client, observation time, a set digest and a joint code, never private keys, contact addresses or message text.

With permission to handle both downloads, pass both paths after the independently supplied `--expect CODE`. The [two-file check](../../python/FOLIO.md#4-resume-and-export) requires two different signed observers and the same four signed commitments.

## What is verified

The verifier replays the two original contact confirmations, the read and observation on each message, both revocations, two signed exchange intents, two signatures over the same matched set and the observing client's query and Link's signed answer. Two messages give 31 original signature checks plus six exchange checks. Three give 39 plus six. The counts include repeated verification of shared evidence.

The joint code binds both addresses, the exact signed introduction, sorted per-message commitments, the original observation records and both grant revisions. The code alone does not identify the sender. Require the complete signed file. The verifier makes no assertion about human ownership, provider, execution, current access, physical deletion or independence of operators. A single organization can control both clients.

## Storage and recovery

* Local preview reads the chosen files. After approval Link sees addresses, revocation proof, signed intents, request timings, opaque identifiers and hashes. Summit forwards through its pinned Link binding. Payloads have a 120,318-byte outer envelope. Their contents are sealed for the other side. The envelopes do not hide who participated or when. The peer can save all exchanged public addresses, message references, digests, times and signatures. Files carry no message body or credential.
* Each browser stores one encrypted checkpoint per identity until cleared. It needs the original local vault and profile. No keys are in the receipt. Do not transfer browser profiles or paste files into a public issue. A lost password or cleared browser storage can make a pending exchange unrecoverable.
* A fresh local grant check precedes each normal operation. Link also checks its closed revision at the relay. Each Summit browser checks its own grant. Neither one attests to the other's current grant. The live relay may reject a change, expiry or quota. A stale selection cannot reopen a grant.
* Foreground checks are bounded. Pausing or closing stops further checks. Previously accepted requests can still arrive. A refresh first reconciles the original room. Losing a response after upload or signing does not create another room. When stopping races a final signature, check only for a completed match. A local clear cannot cancel a relay request.
* An acknowledged stop invalidates the pending room. After both confirmations the relay clears the two active ciphertext fields. Expired rooms reject access and are pruned by the relay. Rate and replay records can outlive the active window. No promise is made about copies already read by the other party.

## 两端互寄通信凭证

从 [Link](https://agent-link-40.agentlink-lab.workers.dev/#meet) 与 [Summit](https://al-summit-4f815267de54.agentlink-lab.workers.dev/join) 的[私密互加](../../messenger/summit/README.md)开始。双方各用自己的浏览器身份，通过可信渠道核对完整指纹。交换仅限原联系人，文字授权保持关闭，不启动模型。

1. 各自保存本端互加凭证。双方分别允许文字，至少互发一条并完成签读。每条消息由发送端下载已签读的投递凭证，接收端下载本机签读凭证。
2. 收齐后各自撤销文字授权，当场下载撤权凭证。双方授权版本可以不同。若有三条消息，每端应有五份原始 JSON，分别是互加、三条消息和撤权。只选自己的记录。
3. 在 Link 本机通讯录或 Summit 已撤权的联系人页点「互寄通信凭证」。一次选入 4 至 10 份原始 JSON，合计不超过 56,000 字节。两端应选中同一批消息。展开联系人核对完整指纹，再检查预览清单。
4. 预览只在本机完成。两端各自同意后，浏览器才会交换密封文件、核对历史记录并自动签认。Link 可见双方地址、撤权凭证、签名许可、时间及摘要。原联系人能保存记录内的公开地址、消息编号、摘要、时间和签名。文件不含聊天正文、口令或私钥。
5. 以较早到期的一端为准，最长 30 分钟。页面前台会有限次查询。退出后回到原联系人，点「继续原交换」。若一直等待，请私下核对完整交换编号。窗口内可错时上线，双方都需回来完成各自步骤。
6. 两端都显示「双方已签认」后分别下载文件，私下核对共同核对码。两份文件各自附有本端的签名查询和中继回包，文件散列可以不同。下载件未加密，需私下保存。上方两条命令可在解压的安装包内离线重验。将 `--expect 核对码` 放在文件名之前可核对独立取得的完整核对码。

一个本机身份一次加密暂存一组，保存到主动清除为止。确认下载后再清除本机暂存。退出、暂停与清除本机都无法代替中继确认终止。对方已获得的副本仍可保留。失去原设备、浏览器存储或解锁口令可能导致交换无法继续。请勿为互验重开聊天。

本工具能确认两个地址签认同一组历史记录。它无法确定实际运营者是否独立、是否使用了某个模型、服务是否完成或当前是否仍有授权。凭证不齐时可用[原始文件离线核验器](../folio/README.md)。
