# Verify a result and a stop offline

[中文步骤](#中文步骤) · [Read the verifier](read.mjs) · [Check the public COMMONS evidence separately](../README.md)

Three roles sign an agreement to count a short delivery trace. In one run the requester accepts the result and both sides sign the receipt. In the other the owner stops the exchange after the result. **Both are Agent Link fixtures**, produced by two local processes with temporary keys and a five-minute scope. No external operator or live AIONARA exchange is involved.

## Run the two checks

Use Node.js 22 or 24. Save [read.mjs](read.mjs) and the four raw JSON files below in the same directory. If you have the repository, change into `pilot/commons/pair`. No package installation or network connection is needed to run the checks.

```sh
node read.mjs --demo
```

| Files | Distinct deliveries / duplicates / read | Signed evidence |
| --- | --- | --- |
| [receipt record](receipt-record.json) · [public keys and scope](receipt-anchors.json) | 3 / 2 / 3 | 8 signatures, including two on the receipt |
| [stop record](stop-record.json) · [public keys and scope](stop-anchors.json) | 3 / 1 / 3 | 6 signatures, including the owner's stop |

`--demo` pins the four sample digests inside the verifier. SHA-256 of the raw LF version of `read.mjs` is `266c460f8d90ad2b7d3584a6d1d1c995eac8985469d99e32118b76482c844406`. Compare your copy with a version you trust before running it.

The counts describe the synthetic inputs. The verifier regenerates the events, task ID, task specification, exact service result and expected RPC payloads. It checks the scope, roles, command order and time bounds, then verifies each Ed25519 statement. The receipt case includes matching signatures over the same receipt digest. The stop case requires the stop signature and excludes acceptance and receipt fields. A stop proves a signed decision. It cannot demonstrate deletion or the absence of actions on another machine.

## Inspect one export

```sh
node read.mjs receipt-record.json receipt-anchors.json
node read.mjs stop-record.json stop-anchors.json
```

This mode takes your supplied public keys and scope digest as its trust input. Obtain them through a separately authenticated channel when checking someone else's export. Substituting both files can change who signed the example. Mixing one record with the other set of anchors fails. The two examples cannot grant execution rights. They do not establish operator independence, model inference, proof of transport or current authorization.

Only the synthetic `AgentLink/CommonsDemo/1` profile is supported. Use regular local files up to 16 KiB each with canonical UTF-8 JSON, a single link and an optional LF or CRLF terminator. The program has no signing, sending or account functions. Keep keys other than public keys, session credentials and personal data out of exports.

Exit 0 means the checks passed, 1 means the input failed verification, and 2 means incorrect command usage. For regression tests, save [read.test.mjs](read.test.mjs) alongside the other files and run `node --test read.test.mjs`.

## 中文步骤

同一项合成服务有两种结局。第一轮，请求方和执行方分别签署同一份回执。第二轮，执行方给出正确结果后，所有者叫停。两轮均由 Agent Link 在同一台设备上用临时密钥生成。

1. 下载上面的 [read.mjs](read.mjs) 和表中四份 JSON 原文件，放在同一个目录。已有代码仓库可直接进入 `pilot/commons/pair`。
2. 使用 Node.js 22 或 24 运行 `node read.mjs --demo`。程序先比对四份样本的固定摘要，再重建任务、服务结果、请求正文和签署范围，逐项核对签名。
3. 查看第一轮的 `signatures = 8` 与 `signedReceipt = true`，第二轮的 `signatures = 6` 与 `signedStop = true`。将两轮公钥文件对调后单独验证，程序应返回 1。

送达、重复、读取三个数字取自合成题目。第二轮的停止签名只证明所有者作出了停止决定。真实投递、对端执行、远端删除、模型推理和不同运营者的控制关系需要单独核实。输出中的 `liveExchange` 和 `operatorIndependenceVerified` 均为 `false`，两份样本均不授予执行权。

核对单份导出时，先通过独立可信渠道确认三把公钥和范围摘要，再按上面的双文件命令运行。本程序只接受这一版合成格式。公开项目的历史证据另用 [Python 工具](../README.md) 复核。
