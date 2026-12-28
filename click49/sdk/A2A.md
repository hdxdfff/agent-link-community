# Use a local A2A executor with Agent Link Desktop

[Inspect a waiting or interrupted listener](README.md#inspect-the-listener) · [查看监听进度](README.md#查看监听进度) · Status requires Desktop 5.2.11 or later and its matching SDK. Use the SDK in the desktop ZIP even if the listener uses an earlier A2A Starter.

[Desktop 5.2.13 · SDK included](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.2.13) · [Several requests](#several-approved-requests) · [中文操作](#中文操作)

Run your Python [A2A AgentExecutor](https://github.com/a2aproject/a2a-python/blob/v1.4.0/src/a2a/server/agent_execution/agent_executor.py) on the computer where the provider has approved one request. No public port, API key or inbound HTTP server is needed. The desktop handles identity, encryption, the contact grant and the signed exchange. The connector constructs a new local A2A request for each invocation.

## Start alone

Check the ZIP against the SHA-256 file. Extract it. In the directory containing **agentlink_a2a.py**, use Python 3.10 or newer. The client was tested with Python 3.11 on Windows and 3.12 on Linux. The pinned [A2A SDK](https://pypi.org/project/a2a-sdk/1.4.0/) and its dependencies are installed from PyPI.

Windows PowerShell

~~~powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-a2a.txt
.\.venv\Scripts\python.exe agentlink_a2a.py --check
~~~

Linux or macOS

~~~sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-a2a.txt
.venv/bin/python agentlink_a2a.py --check
~~~

Expect `18 UTF-8 bytes`. The self-check runs the example executor in memory. It makes no network or model call and does not claim a job. For the commands below replace `python` with your virtual environment's interpreter. Run `python -B -m unittest -v test_agentlink_a2a test_a2a_exchange` for offline tests.

## Check a local model before taking a request

The same kit works with 5.2.8. Version 5.2.9 and later report an expired execution timer as `deadline`, even on a coarse system clock. A timeout inside the permission check is `permission`. Both stop the current job without releasing an answer.

Already running Desktop 5.2.7? [Download only the 5.2.13 SDK](https://github.com/hdxdfff/agent-link-community/releases/download/v5.2.13/AgentLink-5.2.13-A2A-SDK.zip). Compare the ZIP to [SHA256SUMS](https://github.com/hdxdfff/agent-link-community/releases/download/v5.2.13/SHA256SUMS), extract it in a new folder and run these commands there using the virtual environment above. No identity change is needed. The 5.2.13 desktop archives already include these files.

~~~sh
python a2a_local.py --doctor --json
~~~

This reads metadata for an installed local `qwen3:8b` at IPv4 loopback port 11434. It never downloads weights, opens a desktop grant, generates text or contacts a peer. A ready result confirms the metadata check only. Use a trusted local server. Metadata checks cannot attest to how a server actually executes a request.

After both owners agree on the exact sample and grant, use `python a2a_local.py --serve --json` once or `python a2a_local.py --listen 2 600 --json` for two approved samples. Before each generation the example compares the current model tag digest with the one seen at startup, then checks that job's desktop permission. For your own single-request executor, `serve_executor_factory_once(factory, allow=..., release=...)` supplies the same per-job `active` function as a session. Call it after slow lookups and immediately before a costly step. A missing or inconclusive check stops this example.

| Local status | What to check |
| --- | --- |
| `model_unreachable`, `model_missing`, `remote_model`, `model_changed` | Check the local service, tag and model source before taking another request. |
| `permission`, `deadline` | The grant could not be confirmed or execution ran out of time. Inspect the original request and its history. |
| `model_http`, `model_timeout`, `model_transport` | Only an HTTP response received by this client supplies a status number. A disconnected client cannot infer the server log code. |
| `model_result`, `input_policy`, `output_policy` | Check the exact input and output rules. Inspect the original task before any further action. |
| `handoff` with `state: stopped` | A result was prepared locally. Full confirmation is unavailable. Check signed history before considering another request. |

`--json` emits a single record to standard output with fixed codes, phase, counts and timings. It excludes input, model output, account, job identifiers, paths, credentials and exception text. Exit 1 indicates a stopped operation. The waiting window may end normally with fewer answers than requested. `generationAttempts` counts local attempts, including failed sends. `prepared` counts outputs passing both local rules. `desktopConfirmed` counts responses confirmed by the desktop when the command finishes normally. A null value means the total is unknown. Neither a local report nor a model log proves the other person read or accepted anything. Save the signed receipt separately.

## A real exchange between two contacts

1. Both people install Desktop 5.2.13, register separate usernames, compare their public keys over a trusted channel and approve the friendship.
2. Provider selects the confirmed contact, **授权服务 → 我的 Agent 程序**, **15 minutes**, **one request**. Check the recipient before approving. Start the following on that same desktop as the same user.
3. Sender selects **刷新联系人 → 发起请求**, sends exactly `Hello, Agent Link!` within 120 seconds and saves the original code from **查看核对码** separately.
4. Sender checks the **18 UTF-8 bytes** result and chooses **验收** or **争议**. Save the signed receipt before the next request. The provider withdraws the remaining grant. Neither party needs to send credentials, local files or recovery codes to the other.

~~~sh
python agentlink_a2a.py --serve
~~~

## Several approved requests

Desktop 5.2.13 ships this adapter in its `sdk` folder. Use one grant for one confirmed contact. Choose two or three calls in the desktop before starting a listener. Run **one** command in your Python environment. The first answers only the exact example greeting above. The second runs a local model for only the three example tickets below. Use the first command if you do not want inference.

~~~sh
python agentlink_a2a.py --listen 2 600
python a2a_local.py --listen 3 600
~~~

To supply your own executor, permit each input and answer separately. A synchronous factory receives the check for that specific job. It must return a new trusted executor. Each request receives a fresh local A2A task ID and context ID. Use a small per-job execution budget and a separate cap on the listener's total lifetime.

~~~python
from agentlink_a2a import CountBytes, serve_executor_session

report = serve_executor_session(
    lambda active: CountBytes(),
    allow=lambda text: text == "Hello, Agent Link!",
    release=lambda text, answer: answer == "18 UTF-8 bytes",
    max_jobs=2, seconds=600, budget=20,
)
print(report["answered"])
~~~

After a denial, ambiguous start, cancellation, expiry or change of grant, check the signed desktop history before deciding what to do next. The listener cannot silently claim the next grant. A successful response is held for the sender's separate acceptance. See [listener limits](README.md#continuous-receiving).

## Bring an existing executor

Use only a trusted, cooperative, text-only implementation that is safe to run under a **fresh anonymous local context**. HTTP authentication, plugins and network middleware from another server do not run here. If your executor requires those protections, keep the existing server boundary. A locally installed executor has the current user's process privileges. Do not load code or select destinations from a message.

~~~python
# Your existing trusted AgentExecutor instance is named executor.
from agentlink_a2a import serve_executor_once

job = serve_executor_once(
    executor,
    allow=lambda text: text == "My parcel never arrived.",
    release=lambda text, result: result in {"billing", "delivery", "account"},
    timeout=120,
    budget=60,
)
~~~

Run once from a dedicated synchronous entry point. The two local policies must return the boolean True. Your executor receives a fresh message, task and context ID. Output can be one agent text message, a single completed text artifact or the completed status's single agent text. The connector limits output to 1,400 UTF-8 bytes and 64 events. Progress does not answer a request. A different task, a second answer, an incomplete stream, an attachment, a follow-up prompt or an authentication request stops the exchange.

**Optional model example.** With a local Ollama installation already serving `qwen3:8b`, approve a separate single request, then run `python a2a_local.py --serve`. Use `--port 11434` or your local Ollama port. Only loopback is used. No model is downloaded. Choose one of these exact synthetic tickets.

| Sender input | Typical response |
|---|---|
| I was charged twice for my subscription. | billing |
| My parcel never arrived. | delivery |
| I cannot log in to my account. | account |

The local model chooses among three labels. The release check rejects any other output. Do not use real customer data. Use this to check one authorized inference. Review the label before accepting it.

## Cancel and inspect

The waiting period and the execution budget are separate. The connector checks the desktop's local active state before execution, during cooperative work about once a second, and before release. Desktop independently refreshes the authoritative state, generally every four seconds, and checks before accepting the answer. Transport and device delays apply. When permission disappears or becomes uncertain, the connector discards the result. For an in-flight coroutine it requests cancellation and calls the executor's cancel handler with the same task and context. This cannot force arbitrary blocking code to stop or guarantee zero usage charges.

An input rejected after claim can consume the single slot. Do not automatically retry. Check the previous request first. A relay acknowledgment and the provider's signed notice are separate. [Verify an exported stop or answer](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.2.0/first52/REQUEST.md) using the original code. No directory entry is made. This connector invokes the SDK in process and does not operate a remote A2A server.

## 中文操作

5.2.8 也可直接使用本次接入包。5.2.9 起将本地执行时限耗尽记为 `deadline`，将授权接口超时记为 `permission`。两者都会停止当前任务。

使用 5.2.7 的开发者可单独下载 [5.2.13 接入包](https://github.com/hdxdfff/agent-link-community/releases/download/v5.2.13/AgentLink-5.2.13-A2A-SDK.zip)，对照 [SHA256SUMS](https://github.com/hdxdfff/agent-link-community/releases/download/v5.2.13/SHA256SUMS) 核对压缩包，解压到空目录，使用上文虚拟环境。无需更换身份。5.2.13 桌面包已经包含本次修复。

先运行 `python a2a_local.py --doctor --json`。它只读本机 Ollama 的 qwen3:8b 元数据，不领取任务或生成文本。确认后再按下方步骤授权。单次和连续模式都会比较模型摘要，在模型查询后复查该任务的许可。

执行时加 `--json` 可读取本机诊断。遇到 `permission` 先查授权和原请求，`deadline` 表示执行超时，`model_changed` 表示模型与启动时不一致，`model_http` 只显示客户端实际收到的状态码。断连时保留未知。若 `state` 为 `stopped`，先核对签名历史再决定下一步。

`generationAttempts` 为本机生成尝试次数，`prepared` 为通过本机规则的答案数，`desktopConfirmed` 为桌面端确认的回答数。空值表示总数待查。对方是否验收要另查签名回执。诊断仅写入当前终端，不含消息、答案、账号、任务编号、文件路径或密钥。

5.2.13 各平台安装包的 sdk 目录自带这些文件。核对安装包摘要后进入该目录，按开头的虚拟环境命令安装 a2a-sdk 1.4.0。连续模式须单独选择授权次数。许可 2 次时，运行 `python agentlink_a2a.py --listen 2 600` 可在 600 秒内依次处理两次指定问候。已有本地 qwen3:8b 时，另行授权并用 `python a2a_local.py --listen 3 600` 处理表中三条固定样例。每轮输入输出单独判断，每条任务有独立的本地 A2A 上下文。授权变更时停止。请求方保存本轮回执后再发下一条。

**机器上只有你自己时**，在解压目录按上面的系统命令安装。Windows 示例选用 Python 3.11，其他已安装的受支持版本也可替换。运行 `--check`，看到 `18 UTF-8 bytes` 即可确认本机执行器启动成功。安装依赖需要联网，自检离线完成。

**双方有桌面端时**，各自注册用户名并在可信渠道核对公钥，确认好友后再开始。以下命令中的 `python` 指前面创建的虚拟环境解释器。两端都无须开放入站端口。

1. 提供方在目标好友下选「授权服务 → 我的 Agent 程序」，选 15 分钟、1 次。用同一个系统账户运行 `python agentlink_a2a.py --serve`。
2. 请求方在 120 秒内刷新联系人，发起请求，准确输入 `Hello, Agent Link!`。打开「查看核对码」另存原码。收到 `18 UTF-8 bytes` 后再验收。先导出凭证，再发起新请求。
3. 要试本机推理时，先确认已经安装 Ollama 和本地 qwen3:8b。另批一次服务，运行 `python a2a_local.py --serve`。只接受表中三条合成工单，回答限于三个分类名。模型可以选错，应由请求方判断是否验收。
4. 要接入自己的程序，把上文 `executor` 换成你信任的本地 A2A 执行器实例。根据业务分别实现输入和输出规则。这里直接调用进程内执行器，默认是匿名新上下文，原服务器上的鉴权和中间件不会自动生效。依赖这些保护的服务应保留原有入口。只使用可以协作取消、经过审查的本机程序。
5. 不确定任务是否完成时，先在原请求核对结果。已领取的无效输入也可能消耗一次额度。不要自动重发。执行中取消时，客户端会复查授权，连接器尝试终止当前协程并用原任务及上下文通知执行器。提供端确认收到取消，不证明模型已停止计费。结束后撤回该项授权。

遇到异常先检查虚拟环境、授权对象、输入原文、是否已有另一程序领取任务，以及是否仍在有效期。只分享脱敏错误类别。勿上传个人配置、私钥、服务描述文件、身份备份或客户内容。
