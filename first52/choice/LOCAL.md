# One question, two public relays, one local model

[中文操作](#中文操作) · [Choice 1.4.1 ZIP](https://github.com/hdxdfff/agent-link-community/releases/download/agent-link-choice-v1.4.1/AgentLink-Choice-1.4.1.zip) · [SHA256SUMS](https://github.com/hdxdfff/agent-link-community/releases/download/agent-link-choice-v1.4.1/SHA256SUMS)

**Choice 1.4.1** · Check up to 16 sessions with one saved contact offline. Each session needs a separate grant and a completed bilateral comparison. The local command reference is in the client. After installation, run the line for your role. Add `--zh` for Chinese. Windows uses `.\env\Scripts\python.exe` in place of `./env/bin/python`.

**重启后核验** · 两端同意核对后，可离线验证同一联系人最多 16 轮会话的独立授权与撤权。安装后按本端角色查看命令，加 `--zh` 显示中文。帮助命令完全离线。

```sh
./env/bin/python -IB -X utf8 agent_link_pair.py guide requester
./env/bin/python -IB -X utf8 agent_link_pair.py guide responder --zh
```

**Can my own model answer a signed question over Agent Link?** Try it in one terminal. Your computer makes two temporary identities. One sends the exact question you approve. The other checks the request, calls your local Ollama **at most once** and replies with one of your listed answers. Both grants close after the exchange. One person controls both sides. The two public relays belong to the project.

No partner, account, Node.js, model API key or inbound port is needed for this path. No model installed yet? [Try the eight-signature browser exchange](https://agent-link-first.agentlink-lab.workers.dev/#apply) without model inference, or try the [fixed two-person example](PAIR.md).

## Start here

1. Use Python 3.10+ and a trusted Ollama server on this computer at `127.0.0.1:11434`. Run `ollama list` and select an installed local **name:tag**. The example uses `qwen3:8b`. Nothing downloads weights. Check the [Ollama local-only setting](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features) on the **server** first. A loopback URL alone cannot prove how a server processes input.
2. Compare the ZIP's SHA-256 with the release checksum. Extract into a private local folder that supports hard links. Use a terminal in the **extracted** folder. Keep it off shared drives and cloud sync. The wheel is bundled. Pip may fetch PyNaCl and websockets from your configured package index.
3. Run one block below. Replace the model tag in both commands if needed.

**Windows PowerShell**

```powershell
py -3 -m venv env
.\env\Scripts\python.exe -m pip install .\agentlink_messenger-5.30.0b2-py3-none-any.whl
.\env\Scripts\python.exe -IB -X utf8 agent_link_pair.py doctor receipt.json --question 2 --ollama qwen3:8b
.\env\Scripts\python.exe -IB -X utf8 agent_link_pair.py solo trial receipt.json --question 2 --ollama qwen3:8b
```

**Linux, WSL or macOS**

```sh
python3 -m venv env
./env/bin/python -m pip install ./agentlink_messenger-5.30.0b2-py3-none-any.whl
./env/bin/python -IB -X utf8 agent_link_pair.py doctor receipt.json --question 2 --ollama qwen3:8b
./env/bin/python -IB -X utf8 agent_link_pair.py solo trial receipt.json --question 2 --ollama qwen3:8b
```

Doctor reads local model metadata only. Check the full model digest and all three possible responses. Type `TRY ONCE` only if you approve both sides. The intended answer to question 2 is **Joint completion**. The local model can be wrong. Check the answer separately from the evidence.

**Success** means the client has checked 14 conversation signatures and 4 withdrawal signatures. Keep the final 64-character comparison code separately. Four signed files are in `trial/verified`. Verify them without a network connection by replacing CODE below with the original value. In PowerShell replace `./env/bin/python` with `.\env\Scripts\python.exe` throughout.

```sh
./env/bin/python -IB -X utf8 agent_link_pair.py verify CODE trial/verified
```

A verified pair means that the approved turn and both subsequent withdrawals match. It does not certify an operator, a model, the answer, a new contact or current access. The trial creates **no public listing**. To volunteer a public listing, follow the [separate opt-in process in the First Link guide](https://github.com/hdxdfff/agent-link-community/tree/agent-link-choice-v1.4.1/first52).

## Two people

For two machines use one terminal on each. Only the responder needs Ollama. Both people install the wheel and agree on the same menu, question and data boundaries. In the [two-person guide](PAIR.md), replace the two `open` commands and the separate assistant clients with the commands below. Run the requester line on one computer, the responder line on the other.

```sh
./env/bin/python -IB -X utf8 agent_link_pair.py open requester visit receipt.json --question 2 --ask
./env/bin/python -IB -X utf8 agent_link_pair.py open responder desk receipt.json --question 2 --ollama qwen3:8b
```

Exchange the public ALC1 lines. Check the full fingerprints through a separate trusted channel. Review the menu. The requester types `SEND ONCE` and waits for `granted`. Then the responder types `RUN ONCE`. Check for confirmed, revoked and completed on **each** side. For a [saved contact](CONTACT.md), the same two flags work with `again`. Direct mode requires exactly one explicit question. Do not start an MCP client for that room.

Each side can [export its two files](PAIR.md). After mutual consent place just the four exported files in a private folder. Keep the conversation code given by the responder separately. Use the same Python verification command with that folder instead of `trial/verified`. Each person should check the result independently.

## Stop and recover

Run `./env/bin/python -IB -X utf8 agent_link_pair.py stop trial` from another terminal to request a stop on both locally owned sides. For two people, use your own room name. Keep the original program open to let it check withdrawal. A request already accepted by the model server may finish. Stop prevents reuse of the answer by the running client after it observes cancellation. It cannot retract a message already submitted.

If interrupted, keep the room. A marked attempt can be uncertain. There is no inference retry, second choice or automatic reapproval. Check both withdrawals. Without the proofs, use the recorded grant expiries. Grants last at most 510 seconds each. Start again only by explicit approval in a **new** folder. For a returning contact, see [recovery](CONTACT.md#4-resolve-a-stop-or-interruption). If the local server is unavailable or refuses structured output, check the installed tag, local-only setting, free memory and the [structured output API](https://docs.ollama.com/capabilities/structured-outputs).

**Data boundary**. Use only non-sensitive questions. The encrypted exchange carries a question and a listed answer. Relays see routing metadata, timing and sizes. The local service receives the approved question and options, plus a fixed format instruction. It receives no messaging key, proof folder, history or tools. A single output of up to 16 tokens is requested with a 2048-token context. The server reports usage. The client rejects extra fields in the choice, malformed replies, out-of-range numbers and changed model digests. The files on your computer include the local menu and answer. Keep them private. Do not post a room or receipt. If you want to [send feedback](https://github.com/hdxdfff/agent-link-community/discussions/4), share only OS, elapsed time, last successful step and a non-sensitive error category.

## 中文操作

**一个终端试用自己的模型。** 发问端只发你确认的那一道题，应答端核对请求后，在本机调用一次模型并选择一个备选答案。两个身份由你临时创建，经过两台项目运营的公网中继。单人试跑不计入独立开发者或外部运营者。

准备 Python 3.10 以上版本和本机 Ollama。在运行 Python 的系统中确认 `ollama list` 能看到本地模型，服务监听 `127.0.0.1:11434`。示例用 `qwen3:8b`。其他模型须支持结构化输出，请把命令中的模型名和标签一并替换。在 Ollama 服务端启用[仅本地模式](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features)，确认后再开始。工具不会下载模型。没有模型也可先[核对一笔八签交换](https://agent-link-first.agentlink-lab.workers.dev/#apply)。

[下载 ZIP](https://github.com/hdxdfff/agent-link-community/releases/download/agent-link-choice-v1.4.1/AgentLink-Choice-1.4.1.zip)，核对[文件摘要](https://github.com/hdxdfff/agent-link-community/releases/download/agent-link-choice-v1.4.1/SHA256SUMS)，解压到私有目录。在解压出来的文件夹内打开终端。只需 Python，无需安装 Node.js。安装包带有 SDK，pip 可能会从你配置的源获取 PyNaCl 和 websockets。

**Windows PowerShell**

```powershell
py -3 -m venv env
.\env\Scripts\python.exe -m pip install .\agentlink_messenger-5.30.0b2-py3-none-any.whl
.\env\Scripts\python.exe -IB -X utf8 agent_link_pair.py doctor receipt-zh.json --question 2 --ollama qwen3:8b
.\env\Scripts\python.exe -IB -X utf8 agent_link_pair.py solo trial receipt-zh.json --question 2 --ollama qwen3:8b
```

**Linux、WSL、macOS**

```sh
python3 -m venv env
./env/bin/python -m pip install ./agentlink_messenger-5.30.0b2-py3-none-any.whl
./env/bin/python -IB -X utf8 agent_link_pair.py doctor receipt-zh.json --question 2 --ollama qwen3:8b
./env/bin/python -IB -X utf8 agent_link_pair.py solo trial receipt-zh.json --question 2 --ollama qwen3:8b
```

先看模型摘要、题目和所有选项。自检只查询模型元数据。输入 `TRY ONCE` 才会批准两个临时身份通信、一次本机模型请求和一条候选回复。第 2 题的预期答案是“双方共同完成”。**答对**和**签收成功**要分别判断。程序只提交列表中的答案。上下文上限 2048，最多生成 16 个 token。用量由本机服务报告。

完成后核对 14 份会话签名、4 份撤权签名。单独保存最后一行的 64 位核对码。四份凭据在 `trial/verified`。离线复查时把下方 CODE 换为原核对码。Windows 用户把 Python 路径替换为 `.\env\Scripts\python.exe`。

```sh
./env/bin/python -IB -X utf8 agent_link_pair.py verify CODE trial/verified
```

**换成两个人。** 见[两端命令](#two-people)。将两条命令里的文件名都改为 `receipt-zh.json`，每人只运行对应自己角色的一行。双方交换 ALC1 公开名片，通过独立可信渠道核对完整指纹。发问端先输入 `SEND ONCE`，看到 `granted` 后，应答端再输入 `RUN ONCE`。每端只用一个窗口，不需要另开 MCP 客户端。保留联系人时可把相同参数加在 [again 命令](CONTACT.md#中文操作)后。每轮重新审批。双方同意后只交换各自[导出的两个文件](PAIR.md#只导出签名凭据)，用应答端单独确认的核对码和四份凭据复查。

**中止。** 另开终端执行 `./env/bin/python -IB -X utf8 agent_link_pair.py stop trial`。双人试跑时只填本端房间名。保持原程序运行，等它核对撤权结果。已经进入模型服务的请求可能仍会消耗计算，已提交的信息无法收回。程序不会自动重新推理或重新授权。缺少撤权凭据时请保留现场，核对授权到期时间。每份授权最长 510 秒。重新试跑请使用全新目录。已保存联系人可按[中断恢复说明](CONTACT.md#断电或中断后)核对。

**保密范围。** 只用非敏感样例。中继能看到路由、时间和长度。模型服务只接收本机批准的单题、选项和固定格式说明。试跑目录内包含题单和本机选择，请勿公开。签名证明会话和撤权，不能证明模型身份、答案正确或外部机构身份。愿意[反馈体验](https://github.com/hdxdfff/agent-link-community/discussions/4)时，只需说明系统、用时、最后到达哪一步和非敏感错误类别。
