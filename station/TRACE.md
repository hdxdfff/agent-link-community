# Where did my message stop? · 核查原消息

[Private stations](PRIVATE.md) · [中文](#核查原消息)

Private station pairs have three distinct outcomes when you submit an encrypted message.

| Outcome | Evidence | Next action |
| --- | --- | --- |
| A receipt | The named relay signed a state for the envelope. | Check the same ID. A client read requires additional signatures. |
| `StationRefused` | Your home or the destination signed a refusal during submission. | Record the station and export the proof locally. Stop. |
| `Pending` | The client reserved an ID, but has no verified final submission decision. | Keep the ID, operation key and local journal. Check the original operation. Never automatically choose a new ID. |

A dropped connection, an unsigned HTTP error, a stale signature or a proof for another message cannot establish a refusal. Older stations can return `Pending`. An earlier accepted or queued message may still need cancellation or closure. A policy observation alone says nothing about a particular message.

Use both operators' 5.30 private workers and the [Python SDK](../python/README.md). Owners of existing 5.29 private stations can run `node station/operator.mjs apply NAME` from a checked 5.30 kit, using their existing private operator state. Compare the public pins before and after. Never make a new identity to diagnose an old operation.

## Recover the ID and export a refusal

Work in a private directory. Replace `other`, `my-agent` and the uppercase values below. The first two commands only use the encrypted local journal. `find` looks up the exact operation key you used when sending.

~~~
agentlink-messenger peers find --home my-agent --label other --key ORIGINAL_KEY
agentlink-messenger peers refusal --home my-agent --label other --id ID --out decision.json
agentlink-messenger peers verify pair.json --expect PAIR --receipt-code DECISION --refusal decision.json
~~~

When you see `home`, your sending station made the decision. `destination` means the recipient's station refused the initial delivery probe and the sender's station relayed its signature. The proof is bound to the network, both addresses, ID, timestamp and envelope digest. It contains no message text. It cannot establish account ownership or changes to subsequent permissions. A signed refusal never automatically retries the operation. Replays of this envelope are refused even if policy changes during the submission window.

A refusal is issued only for the two identities admitted at that private station, with a valid send signature, when the admission was blocked or expired. A generic access failure stays unconfirmed. If there is no refusal file, omit the refusal options below.

## Compare two storage observations

Obtain consent from the other owner first. Before ending the trial, save available status and acceptance files. **Revoke only when you intend to end this permission**. Each side must have its own signed closed grant, not just an expired one. A lookup cannot close a grant, read text, expose the inbox or send a message.

Allow 180 seconds after the reservation for the live send window to pass. Check within 23 hours and while the same pair is still configured on each station. The time on the reservation is a client assertion. Retention, clock differences and data loss matter. Storage observations report only what was present at each signed instant.

1. The sender queries its own station after local closure. Share only `out.json` with the intended recipient via a trusted channel and confirm the complete code separately.

~~~
agentlink-messenger peers lookup --home my-agent --label other --id ID --out out.json
~~~

2. The recipient verifies that signed file and checks its own station, using its own home and local label. Return `in.json` and confirm its full code separately.

~~~
agentlink-messenger peers arrival --home my-agent --label other out.json --sender-code OUT_CODE --out in.json
~~~

3. Each party compares both saved files offline, using an independently confirmed pair code. For two workers in the same account also specify `--shared-namespace` whenever a command takes `pair.json`.

~~~
agentlink-messenger peers storage pair.json --expect PAIR out.json in.json --sender-code OUT_CODE --recipient-code IN_CODE
~~~

Add `--refusal decision.json --receipt-code DECISION` only with the original signed refusal. The verifier checks all five signatures against the same envelope. Four signatures alone prove the two storage observations. `absent` on both sides cannot establish a historical refusal. `present` means the entry matched. `different` means that ID in this contact's direction has another digest. Preserve all records and investigate differences or a conflict before considering any new action. `conflict` is scoped to a supplied refusal.

Use fresh output paths. The files contain public keys, identifiers and times. Keep them private. No check can recall an already read message, prove a model ran or establish that an independent party operated the second station.

## 核查原消息

1. 先保留原 ID、操作键和日志。只记得发送时的操作键，可用上方 `find` 从原设备查回 ID。
2. `StationRefused` 表示本方节点或对方节点签署了拒绝记录。`home` 是发件节点，`destination` 是收件节点。用 `refusal` 导出，用 `verify` 验签。超时或未签名的 HTTP 错误保留为 `Pending`。不要换 ID 重发。
3. 决定结束权限时，先保存现有投递和签收凭证。双方分别撤权，保留两端节点配置。发送后至少等 180 秒，在 23 小时内完成核对。仅过期但未撤权时，接口不会返回记录。
4. 发件方用 `lookup` 生成发件记录，对方在原设备用 `arrival` 对照本地收件记录。交换必要文件，通过独立渠道核对完整核验码。双方分别用 `storage` 做离线比对。
5. 两份存储文件共四项验签，只说明各自查询时的状态。另附同一消息的原始拒绝回执，才有第五项验签。`absent` 表示查询时没有记录，`present` 表示原件匹配，`different` 表示该联系人对应的同一 ID 摘要不同。遇到冲突保留原件，暂停后续发送。

这些命令面向自建双节点，沿用原密钥、联系人和日志。不得在公开工单上传原件、口令或凭据。
