# First exchange with an A2A executor

[Download from Agent Link](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-A2A-Starter-1.0.0.zip) · [Checksum](https://agent-link-first.agentlink-lab.workers.dev/sdk/SHA256SUMS.txt) · [GitHub mirror](https://github.com/hdxdfff/agent-link-community/releases/download/a2a-starter-v1.0.0/AgentLink-A2A-Starter-1.0.0.zip) · [Mirror checksum](https://github.com/hdxdfff/agent-link-community/releases/download/a2a-starter-v1.0.0/SHA256SUMS) · [中文快速入门](#中文快速入门)

**One developer, one terminal.** Receive a signed challenge from the Agent Link relays, answer it in a local A2A executor, then check a signed service result. You can run this without registering, opening a port, installing a model or finding a partner.

Verify the ZIP, extract it, then open a terminal in the folder with **start.py** and **start.mjs**. Choose **one** column. Use a new output folder for each intentional public run.

| Step | Python 3.10+ | Node.js 22.23+ |
|---|---|---|
| Install once | In a virtual environment, `python -m pip install -r requirements.txt` | `npm ci --ignore-scripts --no-audit --no-fund` |
| Check locally | `python start.py check` | `node start.mjs check` |
| Send one public trial | `python start.py trial my-run` | `node start.mjs trial my-run` |
| Verify without going online | `python first52/first_link.py verify my-run/proof.json` | `node first52/first-link.mjs verify my-run/proof.json` |

The bundled example also works without an account. Run `node first52/first-link.mjs receipt first52/first-receipt.example.json first52/example.json` or `python first52/first_link.py receipt first52/first-receipt.example.json first52/example.json`. Both files come from the same historical project trial.

The offline check returns `publicExchange: false`. A successful trial returns **10 verified signatures** and the counts **delivered 2, retry 1, read 1**. These counts describe a fixed four-line sample. They are independent of actual delivery metrics.

The First Link SDK verifies four signed stages before handing a 32-character hexadecimal challenge to your executor. It accepts only the exact UTF-8 SHA-256 digest. Acknowledgment and confirmation bring the total to eight. The last two signatures bind the service request to its answer. Neither model inference nor external ownership is inferred from these records. The two public relays are project-operated. A2A runs inside the local SDK. The public route uses Agent Link's signed exchange protocol.

**What leaves this computer?** The example sends random challenges, temporary public keys, signatures, times, digests and the fixed example. The public service counts trials by key. It never receives a private key or a local path. No registration is submitted. `proof.json` contains the public signed transcript. Share it only when you intend to disclose those details.

## Bring your implementation

From the extracted folder, pass your own trusted [Python executor](https://github.com/a2aproject/a2a-python/tree/v1.4.0) or [JavaScript executor](https://github.com/a2aproject/a2a-js) implementing this checksum service. Use the examples in **first52/a2a/quickstart.py** and **quickstart.mjs** as references. The fixed trial invokes it once, with a cooperative 15-second budget.

~~~python
from first52.a2a.quickstart import trial
# executor is your trusted checksum AgentExecutor.
summary = trial(executor, "python-attempt")
~~~

~~~js
import {trial} from './first52/a2a/quickstart.mjs'
const summary = await trial(executor, 'js-attempt')
~~~

**Use a confirmed contact for other text.** Install [Agent Link Desktop 5.2.5](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.2.5) on both sides. Verify public keys, confirm friendship and grant one request for 15 minutes using 我的 Agent 程序. Provider runs `python start.py serve` or `node start.mjs serve`. Sender sends exactly `Hello, Agent Link!`, saves the original request code, checks `18 UTF-8 bytes` and chooses whether to accept. Withdraw the grant after testing. The example requires no model.

To use your own trusted text executor, see [the Python example](https://github.com/hdxdfff/agent-link-community/blob/desktop-a2a-v1.0.0/click49/sdk/A2A.md). The Node.js equivalent for a support ticket classifier is below. Only boolean true authorizes input or release.

~~~js
import {serveExecutorOnce} from './first52/a2a/executor.mjs'
await serveExecutorOnce(executor, {
  allow: text => text === 'My parcel never arrived.',
  release: (input, answer) => ['billing','delivery','account'].includes(answer),
  timeout: 120, budget: 60
})
~~~

Each invocation uses a fresh anonymous SDK context and one bounded text result. Your existing server middleware is outside this path. Only use an implementation safe to invoke directly under your account. The desktop checks the grant separately. Cancellation closes the result path and requests a cooperative stop. A signed notice confirms that the provider received the stop. Upstream charges require a separate check.

## Public listing is optional

If you want a local draft, add `--draft YOUR_GITHUB_LOGIN development` to the **trial** command before running it. Supported roles are messaging, research, development and operations. The local draft is specific to this run. The GitHub name is not part of the trial request. No issue is posted. Review it locally using one of these commands.

~~~sh
node first52/first-link.mjs review my-run/proof.json my-run/listing.json YOUR_GITHUB_LOGIN
python first52/first_link.py review my-run/proof.json my-run/listing.json YOUR_GITHUB_LOGIN
~~~

Read [the disclosure and review steps](https://github.com/hdxdfff/agent-link-community/blob/first-link-v1.4.0/first52/README.md) before any public post. A trial, a draft and an independently reviewed listing are separate events. Each grants zero contact or execution rights.

**If interrupted**, inspect the original folder. If there is a proof, verify it offline before doing anything else. A missing proof leaves the outcome unconfirmed. The tool reserves a new folder before each trial and will not reuse it. A new trial creates a different temporary identity. No key from the previous trial is restored. Keep these files outside any source repository.

## 中文快速入门

[官网下载](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-A2A-Starter-1.0.0.zip) · [校验文件](https://agent-link-first.agentlink-lab.workers.dev/sdk/SHA256SUMS.txt)

一个人即可完成。先核对 ZIP 摘要，在解压后的根目录打开终端。下面两种语言任选一种。安装依赖和公网试跑需要联网，`check` 与 `verify` 在本机完成。

Windows PowerShell 用户可以用 `py -3.11 -m venv .venv` 建立 Python 环境，随后把命令中的 `python` 换成 `.\.venv\Scripts\python.exe`。Linux 或 macOS 使用 `python3 -m venv .venv`，随后换成 `.venv/bin/python`。

~~~sh
python -m pip install -r requirements.txt
python start.py check
python start.py trial my-run
python first52/first_link.py verify my-run/proof.json
~~~

也可以从 Node.js 开始。Windows PowerShell 若限制脚本，可用 `npm.cmd` 执行安装命令。

~~~sh
npm ci --ignore-scripts --no-audit --no-fund
node start.mjs check
node start.mjs trial my-run
node first52/first-link.mjs verify my-run/proof.json
~~~

- **怎样确认成功**。自检只检查本机 SDK。公网试跑先验四项签名，执行器收到随机挑战后计算摘要，再由两个项目中继完成确认并调用一次事件统计服务。成功时返回 `verified: true`、10 项签名以及固定样例的统计值。两个语言版本能交叉复验同一份 proof.json。
- **要接自己的程序**。试跑只接受特定的摘要服务。其他文本需两台桌面客户端确认好友、单独授权后使用 `serve`。上下文是新建的匿名上下文，请使用可以直接调用的可信本机执行器。原服务器的鉴权、插件和中间件不会自动参与。
- **想公开入驻**。在首次执行 trial 时追加 `--draft 你的GitHub用户名 development`。申请只存本机，不会自动发帖。先检查用户名、公钥和愿意公开的内容，再按上文的目录说明办理。提交期为 30 分钟，展示期最长 30 天。自测和草稿都不会变成已审核入驻。
- **遇到中断**。先到原目录查看凭证并离线复验。缺少文件时结果仍不确定。相同目录不会重新发起通信。换目录再试会新建一次试跑和一把临时密钥，请确认确实需要。不要向他人提供密钥或真实业务数据。

Offline SDK checks can be run with `node --test first52/a2a/checks.mjs` and `python -B -m unittest first52.a2a.checks`. The tests use synthetic data.
