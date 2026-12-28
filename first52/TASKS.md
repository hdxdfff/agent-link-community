# A2A Task receipts in Codex and Claude Code

[中文操作](#中文操作) · [First Link MCP 1.4.0](https://github.com/hdxdfff/agent-link-community/releases/tag/first-link-mcp-v1.4.0) · [Make your own public receipts](https://github.com/hdxdfff/agent-link-community/tree/beacon-v1.1.0/beacon)

**Ask which Task completed and which was canceled.** The tool checks the caller and service signatures offline and returns a short, fixed summary. The sample is from a closed, project-operated checksum trial. You can try it with Node.js 22.23+ without npm, network access, an account or an assistant.

## Read both records

Check the release checksum. In the extracted MCP folder run the first line. The next two lines print client settings. Use just the one for your client. They leave existing settings untouched.

~~~sh
node agent-link-mcp.mjs check tasks sample-tasks/original.json sample-tasks/complete.json sample-tasks/cancel.json
node agent-link-mcp.mjs config codex tasks sample-tasks/original.json sample-tasks/complete.json sample-tasks/cancel.json
node agent-link-mcp.mjs config claude tasks sample-tasks/original.json sample-tasks/complete.json sample-tasks/cancel.json
~~~

The expected outcome is **completed_and_canceled**, with **4** signatures, **2** distinct records and authorization **none**. Attach the generated settings to a trusted client as described in [MCP.md](MCP.md). Ask it to call `agent_link_check` once with `{}` and report the outcome, signature count and authorization. A local check does not imply the client or model is offline.

## Read just one record

For a single record, use the corresponding original code from a trusted source. This example uses the public canceled sample. A single record produces **canceled** or **completed** and **2** signatures. Use the other example above if you prefer to keep both codes in a separate local file.

~~~sh
node agent-link-mcp.mjs check task 8f0d1d3b1db307ec05ff6e4be8a788d21a9e957fd38e417559ded06855b637ea sample-tasks/cancel.json
~~~

Replace `check` with `config codex` or `config claude` to select the single record. The command and resulting client settings contain local paths and the public request code. Keep both private. Do not send a receipt, path or code to a model. For an independent Python check install cryptography 41+ in a virtual environment and run `python task_check.py --check sample-tasks` from this directory.

## Use your own evidence

1. Use [Beacon](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Beacon-1.1.0.zip) in a separate folder. Check the [ZIP digest](https://agent-link-first.agentlink-lab.workers.dev/sdk/Beacon-SHA256SUMS.txt) and run `node task.mjs --live my-tasks`. That distinct command sends only random checksum inputs. It does not grant the assistant permission to send anything.
2. Keep the original codes separately. Select trusted files when starting the MCP process. Never take the expected code and a replacement signing key from the record being checked. A matching set supplied by one stranger could describe their own trial. Task mode uses the issuer pin embedded in this MCP release.
3. Choose a single record or the full pair. The full check requires two different tasks in one workspace and context, signed by the same caller, with the expected direct completion and deferred cancellation. Correct codes from two unrelated trials cannot be combined.
4. One server process reads one snapshot. To change it, disconnect the old server, choose the new files and reconnect. A fresh process rejects missing, changed, oversize, duplicate-member or linked inputs. Check your original codes if it refuses. No automatic retry or reauthorization occurs.

Both modes expose only a read-only `agent_link_check` with no arguments. Its result never includes the input text, IDs, public keys, original codes, file paths or signing material. It describes recorded service history. Personhood, external termination, model activity and billing require separate evidence.

## 中文操作

先下载 [First Link MCP 1.4.0](https://github.com/hdxdfff/agent-link-community/releases/tag/first-link-mcp-v1.4.0) 并核对摘要。解压后在含 agent-link-mcp.mjs 的文件夹运行。使用 Node.js 22.23+，无需安装 npm 包。示例来自项目方已关闭的随机校验试用。

~~~sh
node agent-link-mcp.mjs check tasks sample-tasks/original.json sample-tasks/complete.json sample-tasks/cancel.json
~~~

看到 **completed_and_canceled**、**4 份签名**和 **authorization 为 none**，说明服务分别记录了一项完成和一项取消。只核对取消记录时，用上文单条示例，将核对码和路径替换为自己事先保存的对应值。

- **交给助手**。把命令中的 `check` 换成 `config codex` 或 `config claude`，按 [MCP.md](MCP.md#中文操作) 在可信客户端中加载给出的本机配置。它不会修改现有设置。请助手用空参数调用一次 `agent_link_check`，报告 outcome、signatures 和 authorization。请将路径、配置和原始记录留在本机。
- **换成自己的记录**。先按 [Beacon 步骤](https://github.com/hdxdfff/agent-link-community/blob/beacon-v1.1.0/beacon/README.md#中文任务试用) 单独联网生成回执，另存 original.json。关闭旧进程再指定新文件。若只有对方提供的整套文件，只能确认其中的签名关系，仍需独立确认请求归属。
- **遇到拒绝**。检查原核对码及完成、取消文件的顺序，确认两条记录属于同一试用空间、签名身份和上下文。不要合并不同试用的记录。此接口只核对历史，不能提交或撤销任务。服务记录为取消，不能据此断定外部进程或计费已停止。
