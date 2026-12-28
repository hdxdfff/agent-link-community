# Which decision did the caller sign?

[中文](#中文) · [Download ZIP](https://github.com/hdxdfff/agent-link-community/releases/download/request-index-v1.0.0/AgentLink-Request-Index-1.0.0.zip) · [SHA256SUMS](https://github.com/hdxdfff/agent-link-community/releases/download/request-index-v1.0.0/SHA256SUMS)

A provider signed a stop acknowledgement. In one history the caller accepted the answer. In another the caller disputed it. Both pairs contain seven signed statements and require review. **Can you tell which evidence you are looking at after someone reverses the files?**

[An outside review of the ordering](https://github.com/probityai/agent-evidence-vectors/issues/352#issuecomment-8136878114) and [the decision swap proposed by Pavlo Tvardovskyi](https://github.com/probityai/agent-evidence-vectors/issues/352#issuecomment-8137423641) motivated this companion to [our original comparison](https://github.com/hdxdfff/agent-link-community/tree/d67e0a9860a0620ffcb4191c1303a0fbedb2fabd/first52/lab/request). It uses the public synthetic alternatives from one request. The reference view follows [his published comparison](https://github.com/pipavlo82/erc8373-independent-review/tree/e1b33f557c35af40abff1d6cc82ce0606f9d33d6/agent-link-receiptos-352-20261228/study). This is an opt-in local reader, separate from the default assistant report.

## Three offline commands

Verify the archive checksum and enter its extracted folder. Use Node.js 22.23+ or replace `node receipt_index.mjs` with `python -IB receipt_index.py` using Python 3.10+ and cryptography 41+. The example needs no account, model or network.

```sh
node receipt_index.mjs request-cases/code.txt request-cases/stop.json request-cases/accept.json
node receipt_index.mjs request-cases/code.txt request-cases/accept.json request-cases/stop.json
node receipt_index.mjs request-cases/code.txt request-cases/stop.json request-cases/dispute.json
```

| Files | Observations | Index prefix for this fixture |
|---|---|---|
| Stop and acceptance in either order | Provider saw stop, caller accepted | `8e9ebbf6b8d10be1` |
| Stop and dispute in either order | Provider saw stop, caller disputed | `3334d9976e72562f` |

All four arrangements must say `review_required`, `outcome: conflict`, `verified: false` and `signaturesVerified: true`. Compare all 64 hex digits of `referenceViewSha256` when checking the same evidence. Prefixes are printed above for orientation only. A repeated copy of one record contributes no new observation. A single disputed record can be verified as a signed dispute. No action follows.

For your own data, supply a UTF-8 text file with one independently saved 64-character lowercase hex request code and one or two original Desktop service exports for that request. The reader verifies each file, the common parties and request binding before returning any result. Wrong code, a changed signature or mixed requests produce a nonzero exit and no index. Keep the original exports. A digest allows correlation and cannot show you the original decision by itself. Compare it only with an authorized reviewer. Never publish live records, private keys or comparison codes.

## What can be inferred?

The caller's acceptance and the provider's acknowledgement share a signed claim. Three statements plus five, less that claim, give seven. All fixture timestamps are identical. Counting only the dependencies carried by the signed references gives **nine possible orders**. Five place the acknowledgement first, four the caller's decision first. These are possible orderings, not probabilities. `terminalOrder`, `executionStopped`, `costStopped` and `independentOperators` remain null. The reader has no evidence of charges, resource use, operator independence, later events or missing records. It grants no permissions.

To recreate the optional index, serialize the object with fields `profile` (the literal `agent-link.references.v1`), `signed_call_ref` (the signed call reference if supplied, else JSON null) and `signed_payload_refs` (lexicographically sorted unique verified payload references). A stop can mention a job without including a signed call. Use compact, sorted-key ASCII JSON with no trailing newline. Take the SHA-256 digest in lowercase hex. [Original signed payload rules](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.4.0/first52/REQUEST.md#portable-comparison-rules) describe the individual references. The local report excludes these raw references, addresses, ciphertext and code. No linkable index or new tool is added to MCP.

## Reproduce all comparisons

```sh
node --test receipt_index.test.mjs
python -IB test_comparison.py
python -IB compare.py
```

With both runtimes available, the last command runs 17 cases on each reader, including changed signatures and wrong comparison codes. Each reader must keep all six equivalent pairs together across 66 comparisons and distinguish the other 60. To compare past summaries too, pass the unmodified [MCP 1.3 ZIP](https://github.com/hdxdfff/agent-link-community/releases/tag/first-link-mcp-v1.3.0) and [MCP 1.4 ZIP](https://github.com/hdxdfff/agent-link-community/releases/tag/first-link-mcp-v1.4.0) as arguments. The replay checks pinned archive hashes before running either reader from a temporary directory. It only uses synthetic samples. No extra downloads occur.

```sh
python -IB compare.py ../AgentLink-First-Link-MCP-1.3.0.zip ../AgentLink-First-Link-MCP-1.4.0.zip
```

The original verdict-only reports group ten pairs. Six are equivalent and four differ in the signed decision. Use the local index when comparing the actual evidence. The default summaries retain their original privacy boundary.

## 中文

**两份记录都写着“需要复核”，调用方究竟签了验收还是争议？** 这项试验来自 [Pavlo 的外部复核](https://github.com/probityai/agent-evidence-vectors/issues/352#issuecomment-8137423641)。提供方签署了已看到停止请求的回执。把调用方的验收换成争议，七个签署对象中有六个相同。两组都需人工复核。

核对下载摘要后，在解压目录任选 Node.js 22.23 以上或 Python 3.10 以上和 cryptography 41 以上。先运行上文三条 Node 命令，也可用以下 Python 命令。只处理本机文件，无需账号、网络或模型。

```sh
python -IB receipt_index.py request-cases/code.txt request-cases/stop.json request-cases/accept.json
python -IB receipt_index.py request-cases/code.txt request-cases/accept.json request-cases/stop.json
python -IB receipt_index.py request-cases/code.txt request-cases/stop.json request-cases/dispute.json
```

- 先看 `observations`。前两次包含 `caller_accepted`，第三次变为 `caller_disputed`。三次均包含 `provider_saw_stop`，其中的停止指令是否实际生效仍未知。
- 前两次 `referenceViewSha256` 完全相同，第三次不同。比较时请使用完整 64 位摘要。单独的停止确认只引用任务编号，未提供签名调用原件，`signedCallIncluded` 为假。
- 样例时间戳相同，按签署对象间的引用关系可排出九种顺序，其中五种先确认停止，四种先由调用方签署意见。无法判定实际先后，也不能据此推断计费或计算已停止。
- 核对实际材料时，第一项参数是自行保管的核对码文件，每个文件只放一条原码，后面是同一请求的一到两份原始导出。签名或请求不匹配会拒绝输出摘要。摘要可用于关联记录，只在经授权的核验双方之间比较，不向助手或公共目录自动发送。工具不授予权限。

安装两种运行环境后运行 `python -IB compare.py`。十二种有效排列共六十六对，六对代表相同内容，另外六十对均可区分。另外五项检查拒绝错误的核对码或变更过的签名。样例使用同一项目的合成记录，外部开发者的独立离线复核单列，不计为公网接入。
