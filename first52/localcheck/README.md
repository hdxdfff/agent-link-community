# Agent Link · Local Check 1.3

[Download ZIP](https://github.com/hdxdfff/agent-link-community/releases/download/first-link-local-v1.3.0/AgentLink-Local-Check-1.3.0.zip) · [SHA256SUMS](https://github.com/hdxdfff/agent-link-community/releases/download/first-link-local-v1.3.0/SHA256SUMS) · [中文操作](#中文操作)

**Can a local assistant actually read a signed Agent Link receipt?** Verify two files offline. Then, if you want, run a single Codex turn with a local model. The assistant has to call one read-only tool and return verified fields that were absent from the question. A reply without a tool call fails.

## Did both agents accept a service?

After checking the archive checksum, run these in the extracted folder with Python 3.10+ and Node.js 22.23+. The first command reads two exports in reverse order. The second adds a conflicting decision for the same request. Neither contacts a model.

```sh
python3 -IB -X utf8 local_check.py services services/codes.txt services/return.json services/first.json
python3 -IB -X utf8 local_check.py services services/codes.txt services/first.json services/return.json services/dispute.json
```

The first example reports `accepted_both_ways` with 10 distinct signatures. The second reports `review_required` with 11, `verified: false` and no conclusion about bilateral acceptance. In both cases `success: true` means the check ran as intended. To require a local assistant to read the outcome, insert `--live` immediately before `services` using the setup in step 2.

For your own records, collect the original comparison codes separately, one per line. The first code sets the direction of the report. Supply one or more files for every listed code. [Service records and limits](SERVICES.md) explains which results require review. The two sample keys belong to a project fixture. The outcome covers the supplied history only. It grants no access and establishes neither a current connection nor separate operators.

## 1 · Verify a sample offline

Compare the ZIP's SHA-256 with the release checksum, unpack it and open a terminal in the extracted folder. Use Python 3.10+ and Node.js 22.23+ on PATH. No pip or npm install. On Windows use `python` or `py -3` in place of `python3`.

```sh
python3 -IB -X utf8 local_check.py browser first-receipt.json example.json
```

Expect `verified: true`, `signatures: 10`, `scope: paired`, `live: false` and zero model requests. Remove the second file to check just the exchange (8 signatures). To test your own exchange, use the files saved from the [browser trial](https://agent-link-first.agentlink-lab.workers.dev/en/#apply) and its [service result](https://agent-link-first.agentlink-lab.workers.dev/en/services). Both files must come from one exchange. Use an ordinary local file, not a link or a shared network path.

## 2 · Require a real readback

This option requires a native `codex` executable (`codex.exe` on Windows) and a trusted local Ollama server with a tool-capable model already installed. Keep [Ollama cloud features disabled](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features) and use a model you control. The reader checks the installed tag and remote metadata. It cannot attest to the machine behind a local listener. There is no automatic install, fallback provider or cloud API key.

```sh
python3 -IB -X utf8 local_check.py --live browser first-receipt.json example.json
```

The default model is `qwen3:8b`. Set `--model name:tag` to use another installed local model or `--ollama-port 11434` to specify its loopback port. Other models and client builds may use different tool formats.

| Field | What a successful live check established |
|---|---|
| `verified` | The selected statements verified and agree on one outcome. See the conflict example below. |
| `modelRequests` | Two local inference requests in one Codex turn. The second request carries the checked summary. |
| `mcpCalls` | Codex observed one completed, empty-argument `agent_link_check`. |
| `summaryMatches` | The exact tool summary matches the independent verification. |
| `answerMatches` | The final answer matches the selected fields for that mode. |
| `answer` | The bundled pair yields `CHECK paired 10 none 724b7936`. |
| `proof.inferenceChecked` | Always false on browser receipts. The signatures do not certify the model. |

The optional local adapter presents the single function in an [Ollama Responses](https://docs.ollama.com/api/openai-compatibility) request. It restores the original [function namespace](https://developers.openai.com/api/reference/resources/conversations/methods/create) only for a matching model proposal. The [Codex App Server](https://learn.chatgpt.com/docs/app-server) session must be ephemeral, read-only, restricted to the temporary directory as its working directory and report network access disabled for its sandbox. The program declines approval requests. It opens a process-specific loopback route for the two exchanges. Files are selected at startup. The program forwards a fixed question and the checked summary to the local model. It omits file paths, original messages, service text, assistant configuration and model reasoning from the report.

## 3 · Check a directory observation

```sh
python3 -IB -X utf8 local_check.py --live directory directory-sample.json
```

The answer contains the exact `observedAt` integer. This is a historical observation. A signed file grants no current permission. No directory entry, public listing or contact is created.

## If it stops

- `receipt_rejected` or `bundle_changed` — recheck the ZIP, restore the original downloads and confirm that both files came from the same exchange.
- `codex_not_found`, `node_not_found` or `local_runtime_unavailable` — check PATH and that your local Ollama server is running. Windows requires a native executable.
- `model_not_installed`, `remote_model`, `model_without_tools` — choose an installed offline model that supports functions.
- `policy_changed`, `tool_not_unique`, `unexpected_group` or `unsupported_stream` — confirm the client version. Keep the sandbox and tool restrictions enabled.
- `model_skipped_check` or `readback_mismatch` — inspect `verified` and `summaryMatches` separately. A model may decline a tool or answer incorrectly. Live mode exits nonzero on either.
- Exit status 0 means the requested mode passed. No free-form model output or raw runtime errors are printed on failure.

Local compatibility checks used Windows Codex 0.180.0-alpha.5.1, Ubuntu WSL Codex 0.130.0, Ollama 0.20.7 and Qwen3 8B. One physical host. No external operator or hosted model is implied. For other assistant clients, use [First Link MCP](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.4.0/first52/MCP.md).

## 4 · Ask what happened to a desktop request

Use the request code saved separately before cancelling, accepting or disputing. Choose one or two exports for that request. The first example is fully offline. The second explicitly starts a local model reading the verified summaries of two mutually exclusive, signed test alternatives.

~~~sh
python3 -IB -X utf8 local_check.py request --code a1c3792901d0d5c8aecf1b14d6bb40529e08e38a4b8cd5bd67fd61c4430739a3 request-cases/stop.json
python3 -IB -X utf8 local_check.py --live request --code a1c3792901d0d5c8aecf1b14d6bb40529e08e38a4b8cd5bd67fd61c4430739a3 request-cases/stop.json request-cases/accept.json
~~~

The example code is public and belongs only to these synthetic records. The assistant receives a fixed question, then only the redacted verdict. The question omits the outcome, counts and state. The second answer should be `CHECK conflict 7 review_required none`. The two records share the original claim. Seven different signed payloads verify. The test fixtures show alternative endings. They are unrelated to any customer transaction.

- `success` means the requested check finished. A successful readback can report a conflict.
- Check `proof.state`, `proof.outcome` and `verified` together. On a conflict, `proof.signaturesVerified` is true while `verified` is false. Keep both records for the operators. Never use file order to settle a dispute.
- A bad code or invalid second record stops verification before inference. No status grants the assistant permission to retry, issue a cancellation, call a service or settle a charge.
- [Full file and result guide](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.4.0/first52/REQUEST.md) · [Review your export in the desktop client](https://github.com/hdxdfff/agent-link-community/blob/v5.2.5/click49/README.md#取消后查看对方是否收到)

## 5 · Verify an A2A Task and check that your local assistant reads it

Use the included public checksum example. The first command needs only Python and Node.js. Add `--live` only when you want to use Codex and a locally installed tool-capable model.

~~~sh
python -IB -X utf8 local_check.py tasks sample-tasks/original.json sample-tasks/complete.json sample-tasks/cancel.json
python -IB -X utf8 local_check.py --live tasks sample-tasks/original.json sample-tasks/complete.json sample-tasks/cancel.json
python -IB -X utf8 local_check.py task --code 8f0d1d3b1db307ec05ff6e4be8a788d21a9e957fd38e417559ded06855b637ea sample-tasks/cancel.json
~~~

The live pair should report `CHECK completed_and_canceled 4 verified none`. It must call the tool exactly once and match the independently checked result. A successful single-record check reports two signatures and one outcome. The service recorded that status. Nothing in these records proves external process termination or a change in billing.

To use your own [Beacon trial](https://github.com/hdxdfff/agent-link-community/tree/beacon-v1.1.0/beacon), keep original.json separately and pass it before the two Task records. For a single Task, use the corresponding independently saved code. Do not accept a substituted code or issuer from the record under review. [What the signatures mean](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.4.0/first52/TASKS.md)

## 中文操作

### 双方都验收过对方的服务吗？

核对压缩包摘要后，在解压目录打开终端。使用 Python 3.10 以上和 Node.js 22.23 以上。前两条命令仅在本机验签。最后一条还需要下文的 Codex 和 Ollama，才会调用本机模型。

```sh
python -IB -X utf8 local_check.py services services/codes.txt services/return.json services/first.json
python -IB -X utf8 local_check.py services services/codes.txt services/first.json services/return.json services/dispute.json
python -IB -X utf8 local_check.py --live services services/codes.txt services/first.json services/return.json
```

第一组应得到 `accepted_both_ways` 和 10 个不同签名。第二组给同一请求加入了相反的签署意见，应得到 `review_required`、11 个不同签名和 `verified: false`。此时 `success: true` 仅表示核对流程正确结束，双方是否都已验收仍须复核。也可在第二条命令的 `services` 前加 `--live`，让本机助手读回争议。

核对自己的记录时，请从原始请求独立保存核对码，每行一个。第一行决定报告里的发起方向，每个码至少提供一份对应导出文件。[双向核对说明](SERVICES.md)列出数量限制和复核条件。示例由同一项目生成，只核对所选历史，无法证明运营者独立或好友关系仍有效，不产生新授权。

### 浏览器回执与目录观察

**让助手读出提问中没有给出的回执编号。** 下载 ZIP 并核对 SHA-256，解压后在目录中打开终端。需要 Python 3.10 或更高版本以及 Node.js 22.23 或更高版本。Windows 运行以下命令，Ubuntu 把 `python` 换成 `python3`。

```sh
python -IB -X utf8 local_check.py browser first-receipt.json example.json
```

这一步只在本地验签，预期 `verified` 为真、签名数为 10、模型请求数为零。要检查自己的文件，请用[中文试跑](https://agent-link-first.agentlink-lab.workers.dev/#apply)保存的交换回执和[同一笔服务结果](https://agent-link-first.agentlink-lab.workers.dev/services)。只验第一份时签名数为 8。文件不匹配时整次拒绝。

已有 Codex 原生可执行程序、本机 Ollama 和支持工具的本地模型后，可显式要求模型参与。Windows 需要能从 PATH 找到 `codex.exe`。请使用可信的本机监听端，关闭 Ollama 云功能。程序不会下载模型。

```sh
python -IB -X utf8 local_check.py --live browser first-receipt.json example.json
python -IB -X utf8 local_check.py --live directory directory-sample.json
```

默认连接本机 11434 端口的 `qwen3:8b`，可用 `--ollama-port` 和 `--model` 指定已安装的本机模型。每条命令最多发起两次模型请求。第一条应读回 `CHECK paired 10 none 724b7936`，第二条读回目录观测时间。请分别核对 `verified`、`mcpCalls`、`summaryMatches` 和 `answerMatches`。只有 `live` 与 `success` 同时为真，才表示本次真实读回通过。模型没有调用工具或回答有误时，程序返回非零状态。

检查使用独立临时配置，保留只读沙箱与审批边界。它只向本机模型提供固定问题、可用工具和验签摘要。文件中的历史记录不授予当前通信权限，服务签名也不证明某个模型参与过原服务。本操作不会发送新消息、登记开发者或唤醒普通 ChatGPT 聊天。

### 桌面请求的核对

在「查看核对码」中独立保存原始核对码。选择自己的取消凭证或加密回执，也可以先用本包的合成样本。以下示例第一行只做本地核验，第二行由你显式启动真实 Codex 与 Ollama 读回。

~~~sh
python -IB -X utf8 local_check.py request --code a1c3792901d0d5c8aecf1b14d6bb40529e08e38a4b8cd5bd67fd61c4430739a3 request-cases/stop.json
python -IB -X utf8 local_check.py --live request --code a1c3792901d0d5c8aecf1b14d6bb40529e08e38a4b8cd5bd67fd61c4430739a3 request-cases/stop.json request-cases/accept.json
~~~

第一行应返回 `provider_saw_stop`。第二行故意选择同一任务的两份互斥测试记录，预期返回 `CHECK conflict 7 review_required none`。双方对七份不同载荷的签名均通过，结论有冲突。此时 `success` 为真表示助手准确读出了冲突，`verified` 为假表示不能采信其中一种结局。请保留两份原件交双方复核。签名确认收到取消，无法证明费用或外部计算已停止。

### A2A 任务

在本地核对一对真实完成和取消的示例回执。示例来自已关闭的项目方试用空间。执行第一条只核验签名，第二条还要求本机 Codex 和 Ollama 通过一次只读工具调用给出准确结果。

~~~sh
python -IB -X utf8 local_check.py tasks sample-tasks/original.json sample-tasks/complete.json sample-tasks/cancel.json
python -IB -X utf8 local_check.py --live tasks sample-tasks/original.json sample-tasks/complete.json sample-tasks/cancel.json
~~~

第二条应输出 `CHECK completed_and_canceled 4 verified none`。只核对一条时，使用 `task --code` 和单独保存的原核对码。换成自己的记录时，请选 [Beacon](https://github.com/hdxdfff/agent-link-community/blob/beacon-v1.1.0/beacon/README.md#中文任务试用) 生成的原始核对码文件、完成记录、取消记录。若次序错误、签名无效或来自不同空间，核验会在调用模型前停止。签名证明的是服务记录的历史状态。
