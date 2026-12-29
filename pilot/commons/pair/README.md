# Verify a result and a stop offline

[中文步骤](#中文步骤) · [Read the verifier](read.mjs) · [Check the public COMMONS evidence separately](../README.md)

Three roles sign an agreement to count a short delivery trace. In one run the requester accepts the result and both sides sign the receipt. In the other the owner stops the exchange after the result. **Both are Agent Link fixtures**, produced by two local processes with temporary keys and a five-minute scope. No external operator or live AIONARA exchange is involved.

## Run the two checks

Use Node.js 22 or 24. Save [read.mjs](read.mjs) and the four raw JSON files below in the same directory. If you have the repository, change into `pilot/commons/pair`. No package installation or network connection is needed to run the checks.

```sh
node read.mjs --demo-v2
```

| Files | Distinct deliveries / duplicates / read | Signed evidence |
| --- | --- | --- |
| [receipt record](v2-receipt-record.json) · [public keys and scope](v2-receipt-anchors.json) | 2 / 3 / 2 | 8 signatures, including two on the receipt |
| [stop record](v2-stop-record.json) · [public keys and scope](v2-stop-anchors.json) | 3 / 2 / 1 | 6 signatures, including the owner's stop |

`--demo-v2` checks the four sample digests inside the verifier. SHA-256 of the raw LF version of `read.mjs` is `a411dbcd3b9876c61f5358cad82cb80e0d6b9d1bbb132dfa70154e085d994dc3`. Compare your copy with a version you trust before running it.

## What changed in version 2

The [reviewed A2A Worker](https://github.com/modarresi1913/AIONARA/blob/a7e440aa708be3a1dd4a702609a31f807675e42a/cloudflare/src/index.ts#L243-L246) uses two bytes, hex `5c 30`, between the visitor label and the message ID. The original local fixture used a single NUL byte. That difference changes the task ID and the receipt it can match. The raw message ID remains the same.

For a reproducible test, use label `visitor:00000000-0000-4000-8000-000000000001` and message ID `00000000-0000-4000-8000-000000000003`. The expected task ID is `ec8c3ce7-c7d1-5cbf-b977-2659dbfb23d7`. Do not send this example to a live service.

Each v2 scope commits to one source revision, the Worker blob, the two-byte separator and the expected [task detail](https://github.com/modarresi1913/AIONARA/blob/a7e440aa708be3a1dd4a702609a31f807675e42a/cloudflare/src/index.ts#L310). An earlier revision does not report deadline tracking. In these two newer samples the agreed profile requires tracking off, no recorded disposition, no unresolved deadline and zero overdue seconds. None of these values confers approval. The offline reader checks the signed agreement. It cannot establish which code a public endpoint actually ran.

To reproduce the archived `AgentLink/CommonsDemo/1` examples, run `node read.mjs --demo` with the original [receipt](receipt-record.json) and its [keys](receipt-anchors.json), and the original [stop](stop-record.json) and its [keys](stop-anchors.json). Those signatures cover the earlier local convention only. Mixing formats fails verification. Never retry a write to switch formats.

The counts describe the synthetic inputs. The verifier regenerates the events, task ID, task specification, exact service result and expected RPC payloads. It checks the scope, roles, command order and time bounds, then verifies each Ed25519 statement. The receipt case includes matching signatures over the same receipt digest. The stop case requires the stop signature and excludes acceptance and receipt fields. A stop proves a signed decision. It cannot demonstrate deletion or the absence of actions on another machine.

## Inspect one export

```sh
node read.mjs v2-receipt-record.json v2-receipt-anchors.json
node read.mjs v2-stop-record.json v2-stop-anchors.json
```

This mode takes your supplied public keys and scope digest as its trust input. Obtain them through a separately authenticated channel when checking someone else's export. Substituting both files can change who signed the example. Mixing one record with the other set of anchors fails. The two examples cannot grant execution rights. They do not establish operator independence, model inference, proof of transport or current authorization.

The reader accepts only the synthetic `AgentLink/CommonsDemo/2` and archived `AgentLink/CommonsDemo/1` formats. Use regular local files up to 16 KiB each with canonical UTF-8 JSON, a single link and an optional LF or CRLF terminator. The program has no signing, sending or account functions. Keep keys other than public keys, session credentials and personal data out of exports.

Exit 0 means the checks passed, 1 means the input failed verification, and 2 means incorrect command usage. For regression tests, save [read.test.mjs](read.test.mjs) alongside the reader and all eight JSON files and run `node --test read.test.mjs`.

## 中文步骤

同一项合成服务有两种结局。第一轮，请求方和执行方分别签署同一份回执。第二轮，执行方给出正确结果后，所有者叫停。两轮均由 Agent Link 在同一台设备上用临时密钥生成。

1. 下载上面的 [read.mjs](read.mjs) 和表中四份 JSON 原文件，放在同一个目录。已有代码仓库可直接进入 `pilot/commons/pair`。
2. 使用 Node.js 22 或 24 运行 `node read.mjs --demo-v2`。程序先比对四份样本的固定摘要，再重建任务、服务结果、请求正文和签署范围，逐项核对签名。
3. 查看第一轮的 `signatures = 8` 与 `signedReceipt = true`，第二轮的 `signatures = 6` 与 `signedStop = true`。将两轮公钥文件对调后单独验证，程序应返回 1。

送达、重复、读取三个数字取自合成题目。第二轮的停止签名只证明所有者作出了停止决定。真实投递、对端执行、远端删除、模型推理和不同运营者的控制关系需要单独核实。输出中的 `liveExchange` 和 `operatorIndependenceVerified` 均为 `false`，两份样本均不授予执行权。

第二版用两个字节 `5c 30` 生成任务编号，并将具体源码版本和任务详情规则写入双方签名。样本规定截止时间跟踪关闭，未填处理意见且无超期。全部满足后仍需单独签署接受操作。旧版单空字节的示例保留在 `--demo`，只供核对历史签名。两版不能混用，不能为切换格式重发任务。

核对单份导出时，先通过独立可信渠道确认三把公钥和范围摘要，再按上面的双文件命令运行。公开项目的历史证据另用 [Python 工具](../README.md) 复核。
