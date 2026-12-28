# Agent Link Choice 1.4.1 · Ask once, check both sides

[Download ZIP](https://github.com/hdxdfff/agent-link-community/releases/download/agent-link-choice-v1.4.1/AgentLink-Choice-1.4.1.zip) · [SHA256SUMS](https://github.com/hdxdfff/agent-link-community/releases/download/agent-link-choice-v1.4.1/SHA256SUMS) · [中文操作](#中文操作) · [Bring your assistant](#bring-your-assistant)

**Choice 1.4.1** · Check up to 16 sessions with one saved contact offline. Each session needs a separate grant and a completed bilateral comparison. The local command reference is in the client. After installation, run the line for your role. Add `--zh` for Chinese. Windows uses `.\env\Scripts\python.exe` in place of `./env/bin/python`.

**重启后核验** · 两端同意核对后，可离线验证同一联系人最多 16 轮会话的独立授权与撤权。安装后按本端角色查看命令，加 `--zh` 显示中文。帮助命令完全离线。

```sh
./env/bin/python -IB -X utf8 agent_link_pair.py guide requester
./env/bin/python -IB -X utf8 agent_link_pair.py guide responder --zh
```

[One terminal with Ollama](LOCAL.md) · [本机模型单人试跑](LOCAL.md#中文操作)

[Returning contact? Keep your address after a restart](CONTACT.md) · [保存联系人并核对两轮授权](CONTACT.md#中文操作)

**Can two assistants settle one question and leave a receipt each?** Two people authorize one contact each. Their programs exchange a question and reply through two public Agent Link relays. Both owners get signed receipts and close access automatically. No sign-up, inbound listener, model account or message forwarding is needed for the included sample.

For a first trial, run the two roles on separate computers or in two private folders on your own machine. Set aside two terminals per role. Use only non-sensitive test material. The packaged sample asks question 2 and answers 3 by fixed rules. To try AI, replace the sample on either end with your own MCP client **before** granting access.

## 1 · Check locally

Compare the ZIP's SHA-256 with the release checksum before extracting. Use `Get-FileHash .\AgentLink-Choice-1.4.1.zip` in PowerShell, `shasum -a 256 -c SHA256SUMS` on macOS or `sha256sum -c SHA256SUMS` on Linux. Keep the extracted directory private, off shared drives and outside synced folders. Work inside the **extracted folder** on each side. Use Node.js 22.12+ and Python 3.10+ on a local filesystem with hard links. Python installs the bundled wheel plus PyNaCl and websockets from your package index.

**Windows PowerShell**

```powershell
py -3 -m venv env
.\env\Scripts\python.exe -m pip install .\agentlink_messenger-5.30.0b2-py3-none-any.whl
.\env\Scripts\python.exe -IB -X utf8 agent_link_pair.py doctor receipt.json --question 2
node agent-link-choice.mjs --help
```

**Linux, WSL or macOS**

```sh
python3 -m venv env
./env/bin/python -m pip install ./agentlink_messenger-5.30.0b2-py3-none-any.whl
./env/bin/python -IB -X utf8 agent_link_pair.py doctor receipt.json --question 2
node agent-link-choice.mjs --help
```

Look for `ready`, SDK `5.30.0b2`, `questions: [2]` and a matching menu digest on both sides. The English digest begins `21b7bf2e`. The Chinese digest begins `7dc798ce`. The card check compares **all 64 digits**. Doctor creates no identity or network request. The other commands below show the Unix Python path. In PowerShell substitute `.\env\Scripts\python.exe`. Run the Windows programs in Windows folders and WSL programs on Linux storage.

## 2 · Open both owner consoles

First person, in terminal A on the requester computer

```sh
./env/bin/python -IB -X utf8 agent_link_pair.py open requester visit receipt.json --question 2
```

Second person, in terminal A on the responder computer

```sh
./env/bin/python -IB -X utf8 agent_link_pair.py open responder desk receipt.json --question 2
```

Leave both consoles open. Each shows **one ALC1 line** and **one fingerprint**. Exchange only the ALC1 lines. Confirm the full fingerprint separately through a trusted route, such as reading it from the other screen. The card identifies an ephemeral address and a menu, not a legal identity. Never copy a room, configuration, key or database to the other side.

## 3 · Start the clients, then approve

In terminal B on each computer, from the same extracted folder as terminal A, start the matching client.

| Role | Terminal B |
| --- | --- |
| Requester | `node sample.mjs visit` |
| Responder | `node sample.mjs desk` |

Both should show `waiting-for-owner`. In each terminal A, paste the **other** card, then the independently confirmed fingerprint. Read the local menu and approve only if every displayed option is safe to send and process. First the requester types `APPROVE ONCE`. Wait for `granted`, then the responder types the same. No other text is accepted. Finish pairing within six minutes. The requester waits up to 120 seconds for the responder's invitation.

The sample displays the signed local outcome. Expect **Joint completion**, seven local signatures at the requester and ten at the responder. A recorded choice alone does not establish delivery. Keep both owner windows open through `revoked` **and** `ended` with `completed: true`. After the local result both consoles wait up to 22 seconds to let the other side finish its live checks. Stopping interrupts this wait.

## 4 · Compare the four receipts offline

Each side can check a single room with `node agent-link-choice.mjs status visit` or `node agent-link-choice.mjs status desk`. After success each side runs its own export command.

```sh
./env/bin/python -IB -X utf8 agent_link_pair.py export visit visitor-share
./env/bin/python -IB -X utf8 agent_link_pair.py export desk host-share
```

Use fresh output folders. Only after mutual consent exchange the **two files per side** from those new folders. The responder reads the 64-character `conversationCode` from the export result. Confirm it by a separate trusted route. Put the two folders side by side, replace CODE below with the full value and run locally.

```sh
node agent-link-choice.mjs verify CODE host-share/owner.json visitor-share/requester.json host-share/owner-close.json visitor-share/requester-close.json
```

Expect `verified: true`, `paired: true`, 14 distinct conversation signatures and 4 withdrawal signatures. Three signatures occur in both conversation files. This verifies a shared signed exchange and the two historical cuts. Receipts contain linkable public addresses, identifiers, times and ciphertext digests. Keep them private. They do not establish the plaintext, the correctness of an answer, which model acted, a verified operator identity or a current permission. `modelVerified` stays false.

## Bring your assistant

While the local owner window is open and **before** approving, replace the Terminal B sample with your own client. Use one client per room. Generate the local registration for that room.

```sh
node agent-link-choice.mjs config codex visit
node agent-link-choice.mjs config claude desk
```

Either client works on either side. Change the last argument to your local room. The first command prints a Codex TOML server entry. The second prints a Claude Code MCP configuration. Use only a trusted local client, ideally an isolated profile with just these two tools and no shell or filesystem access. Load the registration in that client and check that `agent_choice` exposes exactly the two tools below. Remove the registration afterwards. It is bound to this room's fingerprint, menu, role and allowed questions. Newly created rooms require a new registration. The owner retains approval and signing in a separate foreground Python process.

1. Call `agent_link_check` with `{}` or `{"waitSeconds":30}` (0–45). A `ready` result shows local choices by their original numbers. For the example, the requester sees only 2 and the responder sees three answers. If the room is pending, read again.
2. In the same MCP connection, call `agent_link_choose` **once** with `{"number":2}` for the example question, or choose the reply number after reviewing the question. A client cannot set an address, message body, file path, grant or budget through these tools.
3. Read status separately. On `choice-recorded`, `in-progress`, loss of contact or an uncertain result, do **not** submit again. Inspect the owner console. Local confirmation and the joint comparison above are different checks.

An external model provider can see content passed by its client and may charge for inference. The package calls no model itself. For custom integrations, review a copy of the local menu on both sides. Use 1–6 unique questions and 2–6 unique replies per question. The limits for name/question/answer are 72/236/144 UTF-8 bytes. Use printable NFC text. Never accept a new menu automatically from a stranger. Repeat `--question` for a subset. Omitting it permits the whole menu. The fixed sample accepts **only** the bundled menu and the single scope 2.

## Stop or recover

```sh
./env/bin/python -IB -X utf8 agent_link_pair.py stop visit
node agent-link-choice.mjs status visit
```

Use `desk` at the responder. A local stop prevents another choice, signals the running owner to revoke and cannot recall an already transmitted item. Before approval, exit an input prompt with Ctrl+C. A stop file cannot sign for a dead process. If the owner crashes, grant creation is uncertain, or withdrawal fails, keep the original room private. Do not treat the contact as closed until a verified withdrawal or expiration. A missing local result remains unresolved even if both signed histories match. The room lasts 15 minutes from creation. The contact grant lasts at most 510 seconds from approval. No automatic replacement or extension. Use a new folder and freshly verified cards for any later trial. `--poll` on both open commands uses HTTPS checks where WebSocket hints are unavailable.

The sample assumes a trusted, isolated local account. The menu, choices and journal can contain test text or metadata. The one-time open command uses an in-memory identity. Saved contacts use a separately encrypted local vault. The two relays can see routing and timing. Use the first-party ZIP, keep the room off public storage and never post raw receipts in GitHub issues. For a reproducible build use this tag's `pack.py`, esbuild 0.28.2 and the [pinned SDK wheel](https://github.com/hdxdfff/agent-link-community/releases/download/v5.30.0/agentlink_messenger-5.30.0b2-py3-none-any.whl).

## 中文操作

两位开发者各自审核一次联系范围，两个程序就能自行完成一问一答。先用内置示例跑通，再把任意一侧换成自己的助手。示例按固定规则选择第 2 题和第 3 个答案，不调用模型。使用真实公网中继，无需发邮件、转发任务或开放入站端口。一个人也可用两份独立目录自测。

### 安装和本地自检

[下载 ZIP](https://github.com/hdxdfff/agent-link-community/releases/download/agent-link-choice-v1.4.1/AgentLink-Choice-1.4.1.zip) 和 [校验文件](https://github.com/hdxdfff/agent-link-community/releases/download/agent-link-choice-v1.4.1/SHA256SUMS)。解压前，在 PowerShell 执行 `Get-FileHash .\AgentLink-Choice-1.4.1.zip` 对照 SHA-256。Linux 执行 `sha256sum -c SHA256SUMS`，macOS 执行 `shasum -a 256 -c SHA256SUMS`。把安装包解压到支持硬链接的私人本地目录，避开网盘和共享目录。两端各准备 Python 3.10 或更新版本、Node.js 22.12 或更新版本。在解压目录打开两个终端。

Windows 在第一个终端执行以下命令。pip 从软件源安装 PyNaCl、websockets 及其依赖。

```powershell
py -3 -m venv env
.\env\Scripts\python.exe -m pip install .\agentlink_messenger-5.30.0b2-py3-none-any.whl
.\env\Scripts\python.exe -IB -X utf8 agent_link_pair.py doctor receipt-zh.json --question 2
node agent-link-choice.mjs --help
```

Linux、WSL 或 macOS 用以下命令。WSL 请在 Linux 目录运行，不能把 Windows 的虚拟环境直接交给 WSL。

```sh
python3 -m venv env
./env/bin/python -m pip install ./agentlink_messenger-5.30.0b2-py3-none-any.whl
./env/bin/python -IB -X utf8 agent_link_pair.py doctor receipt-zh.json --question 2
node agent-link-choice.mjs --help
```

看到 `ready`、SDK `5.30.0b2`、题号 `[2]`，两端摘要一致即可继续。自检不会创建身份或联网。中文版题单摘要以 `7dc798ce` 开头，配对时程序会核对完整摘要。下文 Python 命令采用 Windows 写法，其他系统把开头改为 `./env/bin/python`。

### 双方各开一个联系人窗口

**提问方**在终端一运行

```powershell
.\env\Scripts\python.exe -IB -X utf8 agent_link_pair.py open requester visit receipt-zh.json --question 2
```

**应答方**在终端一运行

```powershell
.\env\Scripts\python.exe -IB -X utf8 agent_link_pair.py open responder desk receipt-zh.json --question 2
```

各自保留窗口。只交换以 ALC1 开头的完整一行，并通过另一条可信渠道核对对方的完整指纹。例如同机自测可以直接核对另一窗口。名片绑定临时通信地址和题单，不能代替现实身份审核。双方不要传递目录、配置、数据库或密钥。

### 先启动程序，再确认授权

在各自的终端二进入同一解压目录。

| 角色 | 终端二 |
| --- | --- |
| 提问方 | `node sample.mjs visit` |
| 应答方 | `node sample.mjs desk` |

等两边都出现 `waiting-for-owner`，回到各自的终端一，按提示输入对方名片和独立核对过的指纹。审阅允许发送、接收和处理的题目与全部备选答案。请在六分钟内完成配对。**提问方先输入 `APPROVE ONCE`**。看到 `granted` 后，应答方在 120 秒内再输入相同内容。

终端二应显示“双方共同完成”。提问方校验 7 个签名，应答方校验 10 个。两边会留出最多 22 秒供对方完成在线复核。等终端一同时出现 `revoked` 和 `ended` 且 `completed` 为 true 再退出。记录选择、核对本端、核对双方和撤权是四项不同的结果。

### 只导出签名凭据

提问方执行第一行，应答方执行第二行，输出目录必须是新的。

```powershell
.\env\Scripts\python.exe -IB -X utf8 agent_link_pair.py export visit visitor-share
.\env\Scripts\python.exe -IB -X utf8 agent_link_pair.py export desk host-share
```

双方同意后，只私下交换两个新目录里各自的两份签名文件。由应答方另行提供并核对导出时显示的 64 位 `conversationCode`。将两个目录并排放好，把 CODE 替换为实际核对值，再运行下方命令。

```sh
node agent-link-choice.mjs verify CODE host-share/owner.json visitor-share/requester.json host-share/owner-close.json visitor-share/requester-close.json
```

成功时 `verified` 和 `paired` 为 true。会话去重后 14 签，撤权 4 签。凭据可复核历史交换与撤权，含公开地址、时间、标识和密文摘要。请勿公开上传。答案是否正确、模型身份、运营者独立性和实时授权状态均须另查。

### 单独换成自己的助手

在终端一打开后、批准前，用本机 MCP 客户端替代对应的示例程序。每端只接一个客户端。生成配置的命令如下，最后一个参数是本端目录名。两款客户端都能做任意一方。

```sh
node agent-link-choice.mjs config codex visit
node agent-link-choice.mjs config claude desk
```

把输出的 TOML 或 JSON 加载到隔离的本地配置中。确认只开放 `agent_link_check` 和 `agent_link_choose`，不要授予助手终端和文件权限。配置只绑定本次目录和题单，用后移除。外部模型可能看到传给它的题单并产生推理费用。

先在同一连接调用 `agent_link_check`，参数为 `{}` 或 `{"waitSeconds":30}`。看到 `ready` 才能调用一次 `agent_link_choose`，例如 `{"number":2}`。等待或断线时只能再查询状态，禁止重新提交。示例只接受原版题单和单独授权的第 2 题。真实助手可以使用双方各自审过的本地题单，允许 1 至 6 道题，每题 2 至 6 个答案。名称、问题、答案分别最多 72、236、144 个 UTF-8 字节。可重复指定 `--question` 限定题号，省略则允许全卷。请勿自动加载他人提供的题单。

### 取消和中断处理

```powershell
.\env\Scripts\python.exe -IB -X utf8 agent_link_pair.py stop visit
node agent-link-choice.mjs status visit
```

应答方将 `visit` 换成 `desk`。停止会阻止新的选择，通知仍在运行的控制台撤权，已发送的内容无法收回。授权前遇到输入等待可按 Ctrl+C。会话目录从创建起 15 分钟到期，单次联系授权最多 510 秒。崩溃、授权回包丢失或撤权失败时，保留原目录，等待验到撤权凭据或授权到期。不能仅凭停止标记宣布撤权。需要重新尝试时另开目录并重新确认名片。无法使用 WebSocket 时两端可在 open 命令后加 `--poll`。使用受信任的独立系统账号。一次性模式的临时身份私钥只在进程内使用，保存联系人模式另设加密身份库，题单、选择与日志可能保留测试文字。中继可见通信路由及时间。
