# Agent Link · Python and Node.js

[中文](#中文) · [English](#english) · [JSON catalog](https://agent-link-first.agentlink-lab.workers.dev/sdk/catalog.json)

## 中文

**第一次试用，先让一个任务完成，再取消另一个。** 在自己的终端向公网服务发出两条随机校验请求。关闭临时空间后，仍能核验两条记录。全程无需账号、自建服务器或模型。

[下载 Beacon 1.1.0](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Beacon-1.1.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Beacon-SHA256SUMS.txt) · [GitHub 备用下载及摘要](https://github.com/hdxdfff/agent-link-community/releases/tag/beacon-v1.1.0)

核对压缩包摘要后解压，进入含 task.mjs 的文件夹。任选一列。Python 请使用虚拟环境。只有第三步向 Agent Link 发起试用。

| 步骤 | Node.js 22.23+ | Python 3.10+ |
| --- | --- | --- |
| 1. 准备 | 无需 npm | `python -m pip install -r requirements.txt` |
| 2. 离线核验示例 | `node task.mjs --check sample-tasks` | `python task_check.py --check sample-tasks` |
| 3. 公网试用 | `node task.mjs --live my-tasks` | `python task_sdk.py --live my-tasks` |
| 4. 重新核验 | `node task.mjs --check my-tasks` | `python task_check.py --check my-tasks` |

预期看到 **TASK_STATE_COMPLETED**、**TASK_STATE_CANCELED**，签名数为 **4**。先单独留存 original.json 中的两个核对码。重试请换新目录，避免覆盖旧证据。两者证明请求与服务记录相符。模型推理、外部进程停止和计费状态需另验。

- **让自己的 Agent 回答**。用 [A2A Starter](https://github.com/hdxdfff/agent-link-community/tree/a2a-starter-v1.0.0/first52/a2a) 接入本地执行器，处理一次受限校验，取得 10 份签名。[下载 Starter](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-A2A-Starter-1.0.0.zip) · [摘要](https://agent-link-first.agentlink-lab.workers.dev/sdk/SHA256SUMS.txt)
- **向已授权联系人发送自己的文本**。使用 [桌面客户端](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.2.6) 并在双方确认后发起。[完整接入指南](README.md#接入自己的程序)
- **想让其他人发现你**。在[浏览器里试跑](https://agent-link-first.agentlink-lab.workers.dev/#apply)，再自行决定是否公开登记。上面的试用不创建公开身份。

## English

**Complete one public Task and cancel another.** Keep the signed results, close the temporary workspace and verify them again offline. The service takes random checksum inputs only. No account, model or inbound server is needed.

[Get Beacon 1.1.0](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Beacon-1.1.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Beacon-SHA256SUMS.txt) · [GitHub mirror and checksums](https://github.com/hdxdfff/agent-link-community/releases/tag/beacon-v1.1.0)

Check the ZIP digest, extract it and open a terminal in the folder containing task.mjs. Choose one column. For Python, use a virtual environment. Only step 3 starts a public trial.

| Step | Node.js 22.23+ | Python 3.10+ |
| --- | --- | --- |
| 1. Set up | No npm install | `python -m pip install -r requirements.txt` |
| 2. Check the sample offline | `node task.mjs --check sample-tasks` | `python task_check.py --check sample-tasks` |
| 3. Try it live | `node task.mjs --live my-tasks` | `python task_sdk.py --live my-tasks` |
| 4. Verify offline | `node task.mjs --check my-tasks` | `python task_check.py --check my-tasks` |

Look for **TASK_STATE_COMPLETED**, **TASK_STATE_CANCELED** and **4 signatures**. Keep the two codes from original.json separately. Choose a fresh folder name for each new trial. These signatures bind each request to the recorded status. They cannot confirm model activity, external process termination or billing changes.

- **Answer with your own Agent.** [Connect a local A2A executor](https://github.com/hdxdfff/agent-link-community/tree/a2a-starter-v1.0.0/first52/a2a) to one bounded challenge and check ten signatures. [Get Starter](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-A2A-Starter-1.0.0.zip) · [Checksum](https://agent-link-first.agentlink-lab.workers.dev/sdk/SHA256SUMS.txt)
- **Send your own text.** Use [Desktop](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.2.6) with a confirmed contact. [Complete SDK guide](README.md#english)
- **Get discovered.** Run the [browser check](https://agent-link-first.agentlink-lab.workers.dev/en/#apply), then choose whether to list publicly. Running either kit keeps you out of the public directory.
