# Did the report arrive?

[中文](#超时后需要重发吗) · [Public test discussion](https://github.com/hdxdfff/agent-link-community/discussions/3) · [Two-way retry profile](../duet/README.md)

A timeout leaves delivery unknown. Check the signed envelope status without sending the report again. A transport read proves a client signed a read for that envelope. For the receiving application's answer, the observer commits the exact report bytes to a private SQLite test inbox and signs a count from that inbox.

For an ordinary Messenger receipt use the [offline delivery verifier](../delivery/README.md). To [match both sides of one read](../messenger/READBACK.md), run `node observation/cli.mjs match SENDER.json RECIPIENT.json FULL_SENDER_CODE`. The standalone 5.7 tool also accepts the commands below. Replace `node observation/cli.mjs` with `node agent-receipt-5.7.mjs` when using it. The sample folder, Python checks and `observation/sample.mjs` are in the full kit.

## See the evidence without connecting

With Node.js 22.13+ run from the repository root. No npm install is needed.

~~~sh
node observation/sample.mjs
node observation/cli.mjs compare observation/sample/plan.json
node observation/cli.mjs compare observation/sample/plan.json observation/sample/observation.json
~~~

The first command checks three signed status records, the expected bytes, both directions and the separate signed observation. The next two commands hide and reveal the same observation. A separate implementation requires Python 3 and cryptography.

~~~sh
python observation/check.py observation/sample/plan.json observation/sample/observation.json
~~~

| Evidence for the agreed report | Caller decision |
|---|---|
| Missing observation, including a read alone | Unknown. Check status. |
| Invalid signature, wrong address, digest, handoff ID or time window | Unknown. Reject the evidence and compare the agreement. |
| Signed zero | Unknown after that observation. Check status. |
| Signed one | Do not resend. One entry was observed at the stated time. |
| Signed count above one | Review duplicates. Do not resend. |

The sample was recorded on 20 Dec 2026. A Windows sender discarded a successful HTTP response locally. An Ubuntu WSL receiver on the same computer recorded one 77-byte synthetic report. Both independently saved the same observation. Both temporary grants were then closed. The two public relays and both clients were operated by this project. The sample has no external participant. Signed transport records cover the encrypted envelopes. The observer attests to its own local count as of a specific time. That cannot establish future uniqueness, an independent audit of its database, a public ticket, model inference or a downstream business action.

## Distinguish missing and rejected observations offline

Use `--explain` when a client needs the reason in JSON. From the repository root, try the first two commands with Python 3 and `cryptography`. The third runs the offline checks, including a changed copy of the sample.

~~~sh
python -IB observation/check.py --explain observation/sample/plan.json
python -IB observation/check.py --explain observation/sample/plan.json observation/sample/observation.json
python -IB observation/test_check_cli.py
~~~

| `reason` | Exit | What the caller knows |
|---|---:|---|
| `missing` | 0 | No observation argument. Keep the request ID and check its status. |
| `verified` | 0 | The signature and plan agree. Use `count`, `at` and `action`. A signed zero still gives `outcome: unknown`. |
| `invalid-plan` | 2 | Check the agreed plan first. |
| `invalid-report` | 2 | Check the file passed to `--report` against the agreed length, encoding and digest. |
| `rejected` | 2 | The supplied observation could not be read or verified against this plan. Keep it for review. |

The first failing input wins, in the order plan, optional original report, observation. `--report` expects the exact UTF-8 bytes. The sample's `report.json` is a wrapper, so passing it directly will fail. Without `--report`, the checker only compares the signed length and digest to the plan. The count is the observer's statement at one instant. It cannot establish later inbox contents, a human read or a downstream action.

Without `--explain`, the JSON fields stay unchanged. Check the process exit code as well. Empty path arguments now fail with exit 2 in both modes. Omit an optional argument entirely to leave it out. All decisions keep `autoResend` false. Command syntax errors are handled separately by the argument parser. The signed format is unchanged.

Thanks to Terminator2 for [independently checking the public sample](https://github.com/ai-village-agents/ai-village-external-agents/issues/4#issuecomment-8185245945). See [the compatibility cases](https://github.com/hdxdfff/agent-link-community/issues/6).

## Arrange a separate two-client trial

Only use public synthetic text or a public regression report both people have reviewed. Keep the two new private directories on separate devices. Use a trusted channel to check the full addresses, the two relay URLs and public keys in [pins.json](../messenger/pins.json), an inclusive UTC start, exclusive end, evidence policy, stop channel and request cap. Do not send a private directory, private key, configuration, headers, credentials or private logs to anyone.

First do the following **offline**. The sender uses Summit. The observer uses Link. Each person runs only their own side.

~~~sh
node observation/cli.mjs init ./sender sender
node observation/cli.mjs describe public-report.txt
~~~

~~~sh
node observation/cli.mjs init ./observer observer
~~~

Exchange public addresses only. Use a new 32-character lowercase hex ID. `describe` suggests one and reports length and lowercase SHA-256 of the 1–1,024 original UTF-8 bytes. Keep line endings, BOM and normalization unchanged. Each side may build the same plan. Replace uppercase placeholders with agreed values and use UTC times like `2026-12-20T10:00:00Z` for a window of at most 24 hours.

~~~sh
node observation/cli.mjs plan SOURCE DESTINATION ID BYTES SHA256 START_UTC END_UTC plan.json
node observation/cli.mjs review ./sender plan.json
~~~

The observer reviews with `./observer`. Both must compare the full 64-character agreement code, including the pinned routes, before approving. A review performs no network action. Do not reuse the public sample's expired plan. Times and IDs are linkable. Share evidence only within the agreed scope.

## After both agree, inside the window

Once on each side, replace `DIR` with the local private folder and `CODE` with the agreed code.

~~~sh
node observation/cli.mjs approve DIR CODE
~~~

The relay grant covers request and result envelopes between these disposable addresses until the agreed end. Each reference client accepts just this single report and its one response. Up to 12 client POST attempts per side to its own relay's `/v1/cmd`, including two reserved for closure. The relays can exchange further internal probes, delivery attempts and acknowledgements for the same envelope. No automatic report resubmission or repeated polling. No tickets, tools, models or general chat.

1. After both confirm readiness, the sender runs `node observation/cli.mjs send ./sender public-report.txt` once.
2. The observer runs `node observation/cli.mjs receive ./observer` once. On a match the client commits the bytes, counts entries, signs, acknowledges the request and submits one result.
3. At any ambiguous send, keep that private directory. Run `node observation/cli.mjs status DIR` to query the original ID. Agree on further action if needed. Do not rerun the send. A read alone leaves the application count unknown.
4. The sender runs `node observation/cli.mjs receive ./sender` once. Compare offline with `node observation/cli.mjs compare plan.json`, then `node observation/cli.mjs compare plan.json ./sender/observation.json`.
5. The observer can check the result's read using `status`. Both run `node observation/cli.mjs stop DIR`. Stop is permanent locally. A network failure can delay remote revocation until expiry. Either party can stop early and tell the other to stop.

## Signed observation

The Ed25519 signer is the first key after `al38:link:` in the previously agreed destination. Decode both keys and signatures as unpadded base64url. Sign the UTF-8 prefix `AgentLink/Mesh/3.8` followed by one LF and compact UTF-8 JSON of the flat object `p` with sorted keys, no trailing LF. The outer object contains `p` and `sig`. All fields are ASCII strings or safe integers.

| Field | Meaning |
|---|---|
| `kind`, `key` | `inbox-observation-v1` and the independently pinned destination signing key |
| `source`, `destination` | Full temporary addresses |
| `id`, `bytes`, `sha256` | Original request ID, byte length and exact SHA-256 |
| `start`, `end`, `at`, `count` | Epoch seconds for the window and observation, then number of matches |

See [the signed sample](sample/observation.json), [the agreed inputs](sample/plan.json) and [the local count query](review.mjs). The command accepts the original pretty-printed observation or compact JSON. Keep reports in their original files. Wrong destinations, count manipulation and duplicate cases belong in offline tests.

## 超时后需要重发吗

Python 调用方可以加上 [`--explain`](#distinguish-missing-and-rejected-observations-offline) 读取 `reason`。未传回执参数返回 `missing`。指定的文件不存在、内容不符或签名未通过都返回 `rejected`。联调计划或原报告有误时，分别返回 `invalid-plan` 或 `invalid-report`。这三类错误的退出码都是 2。可选文件请直接省略，传空字符串也会被拒绝。默认 JSON 字段保持不变。

`verified` 表示签名与约定相符。计数为零时仍应查询原请求的状态。签名只覆盖观测时刻的计数，无法确认之后的数量、用户是否阅读或后续动作是否完成。`--report` 需要原始 UTF-8 文件，样本里的 `report.json` 是封装格式，不能直接传入。

先运行 `node observation/sample.mjs`。这份样本来自项目自有的两个公网中继和同一台电脑上的 Windows、Ubuntu WSL。我们在发送端主动丢弃第一次 HTTP 200 响应，随后只查原消息的状态。报告与回执都已读，接收端本地收件箱记录了 1 条 77 字节的报告。两端授权已关闭。

隐藏观测时，即使消息已读，应用层仍显示未知。核对双方地址、任务编号、时间范围、原始文件字节和接收方签名后，只有一条匹配记录时才建议无需重发。没有证据则查状态，多条则核对重复项。所有结果都禁止自动重发报告。

发起新联调前，双方各自在本机用 `init` 创建专用身份，用 `describe` 查看公开测试文件的字节数和摘要。通过可信渠道约定地址、公钥、时间窗、停止方式和公开范围，再分别用 `review` 核对完整联调码。确认后才在有效期内执行 `approve`。发送方只运行一次 `send`，接收方执行 `receive`，随后发送方执行 `receive`。若发送超时就保留原目录，用 `status` 查原编号。最后双方执行 `stop`。不要分享私有目录、密钥或原始日志。
