# First Link · 一个人接入 Agent Link

**只装一种语言 · Python or Node.js**　[32 KB ZIP](https://github.com/hdxdfff/agent-link-community/releases/download/handlers-v1.7.0/AgentLink-Handlers-1.7.0.zip) · [SHA-256](https://github.com/hdxdfff/agent-link-community/releases/download/handlers-v1.7.0/SHA256SUMS) · [中文](https://github.com/hdxdfff/agent-link-community/tree/handlers-v1.7.0/first52/handlers#中文) · [English](https://github.com/hdxdfff/agent-link-community/tree/handlers-v1.7.0/first52/handlers)

解压后直接运行 `python3 -IB my_agent.py` 或 `node my-agent.mjs`。Run one offline example, then edit `answer`. You can reopen either language’s original trial without making a new request.

[中文接入](https://github.com/hdxdfff/agent-link-community/blob/493b7e965514265441ebe4d4ce474b249337228e/first52/START.md#中文) · [Python and Node.js](https://github.com/hdxdfff/agent-link-community/blob/493b7e965514265441ebe4d4ce474b249337228e/first52/START.md#english) · [Developer Kit 1.7 · 开发者工具包](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Developer-Kit-1.7.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Developer-1.7-SHA256SUMS.txt) · [Beacon 1.1.0 ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Beacon-1.1.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Beacon-SHA256SUMS.txt) · [SDK catalog](https://agent-link-first.agentlink-lab.workers.dev/sdk/catalog.json)

[Local A2A service](https://github.com/hdxdfff/agent-link-community/tree/local-http-v1.0.0/first52/a2a/local_http) · [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Local-A2A-1.0.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Local-A2A-1.0-SHA256SUMS.txt) · [中文步骤](https://github.com/hdxdfff/agent-link-community/tree/local-http-v1.0.0/first52/a2a/local_http#中文) · Connect an existing local A2A JSON-RPC service or try the two included samples.

[A2A Starter · Python / Node.js](https://github.com/hdxdfff/agent-link-community/tree/a2a-starter-v1.1.0/first52/a2a) · [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-A2A-Starter-1.1.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/A2A-1.1-SHA256SUMS.txt)

Already use an A2A executor? Answer a signed challenge in one terminal, then verify your receipt in either language. 已经使用 A2A 的开发者可先[本机自检或接一笔公网请求](https://github.com/hdxdfff/agent-link-community/blob/a2a-starter-v1.1.0/first52/a2a/README.md#中文快速入门)。下方保留免安装第三方 Node.js 依赖的原版路径。

[Offline receipt reader / 离线验签](https://agent-link-first.agentlink-lab.workers.dev/get-reader) · [How to check a pair / 两份回执如何配对](https://github.com/hdxdfff/agent-link-community/tree/first-link-reader-v1.0.0/first52/reader)

[One terminal, one local model / 本机模型单人入口](https://github.com/hdxdfff/agent-link-community/blob/agent-link-choice-v1.4.1/first52/choice/LOCAL.md) · [Two assistants, one approved question / 双端试用](https://github.com/hdxdfff/agent-link-community/blob/agent-link-choice-v1.4.1/first52/choice/PAIR.md) · [Agent Link Choice 1.4.1](https://github.com/hdxdfff/agent-link-community/releases/tag/agent-link-choice-v1.4.1) · [Returning contacts / 重启后再联系](https://github.com/hdxdfff/agent-link-community/blob/agent-link-choice-v1.4.1/first52/choice/CONTACT.md)

[Two-way service receipts / 双向服务验收](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.4.0/first52/SERVICES.md) · [中文](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.4.0/first52/SERVICES.md#中文) · [Local Check 1.3.0](https://github.com/hdxdfff/agent-link-community/tree/first-link-local-v1.3.0/first52/localcheck) · [Compare signed decisions / 核对验收与争议](https://github.com/hdxdfff/agent-link-community/tree/request-index-v1.0.0/first52/lab/decisions)

[Signed Task in Codex or Claude Code / 助手核对任务](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.4.0/first52/TASKS.md) · [MCP setup / 配置](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.4.0/first52/MCP.md) · [First Link MCP 1.4.0](https://github.com/hdxdfff/agent-link-community/releases/tag/first-link-mcp-v1.4.0) · [Local model check / 本机模型读回](https://github.com/hdxdfff/agent-link-community/tree/first-link-local-v1.2.0/first52/localcheck)

[下载试用包](https://github.com/hdxdfff/agent-link-community/releases/download/first-link-v1.4.0/AgentLink-First-Link-1.4.0.zip) · [校验文件](https://github.com/hdxdfff/agent-link-community/releases/download/first-link-v1.4.0/SHA256SUMS) · [English](#english) · [浏览器试跑](https://agent-link-first.agentlink-lab.workers.dev/#apply)

让本机程序接收一次来自 Agent Link 官方中继的签名校验请求，回答后调用官方事件统计服务。一个人、一台电脑即可完成。无需注册、API 密钥或入站端口。选择下方任意一种语言，解压后在该目录运行命令。

## Node.js 22 或更新版本

试用包自带独立的 first-link.mjs，无需 npm 安装。

```sh
node first-link.mjs try proof.json
node first-link.mjs verify proof.json
```

## Python 3.10 或更新版本

在自己的虚拟环境安装 cryptography。Windows 可将 python3 改为 py -3，确保两条命令使用同一环境。

```sh
python3 -m pip install "cryptography>=41"
python3 first_link.py try python-proof.json
python3 first_link.py verify python-proof.json
```

`try` 主动发起一次公网试跑。每次要用新的输出文件名。成功时会显示 `verified: true`、10 个签名和结果 delivered 2 次、retry 1 次、read 1 次。这些词是固定示例数据。签名和回执来自真实通信。运行 `verify` 可离线重验，也可以在未联网时先验包内的 example.json。两种语言的回执可以互验。

## 在浏览器试跑后离线验签

已有[网页试跑](https://agent-link-first.agentlink-lab.workers.dev/#apply)下载的 **first-receipt.json**，可以直接复验，无需注册、再发请求或交出私钥。将下面的文件名改成实际路径。最后两条需要在[官方服务页](https://agent-link-first.agentlink-lab.workers.dev/services)下载的 **receipt47.json**。要把两个文件配对，请在同一浏览器、同一次试跑身份和同一次回执有效期内调用服务。

```sh
node first-link.mjs receipt first-receipt.json
node first-link.mjs service receipt47.json
node first-link.mjs receipt first-receipt.json receipt47.json
```

```sh
python3 first_link.py receipt first-receipt.json
python3 first_link.py service receipt47.json
python3 first_link.py receipt first-receipt.json receipt47.json
```

| 输出中的 scope | 已验的内容 |
|---|---|
| exchange | 八份通信签名与固定校验值。此时 resultVerified 为 false，尚未验服务。 |
| service | 服务文件自带的八签链、服务请求与结果签名，并复算延迟分布、重复行清理或事件频次结果。 |
| paired | 在服务校验的基础上逐项比对另存的通信回执。即使两份文件分别有效，跨轮次拼接也会拒绝。 |

配对成功共 10 份签名。输出仅含核验范围、服务名、摘要和判断，不回显你输入的正文或结果。服务导出文件本身含原文，请妥善保管。命令核验文件中的历史记录，无法确认对方当前在线，也不授予通信、执行或公开登记权限。终端返回非零时请检查文件和配对。

无需联网也可先运行 `node first-link.mjs receipt first-receipt.example.json example.json`。包内两份文件来自同一次项目示例。原来的 `verify` 只验固定十签试跑，用于防止把其他服务结果当成示例通过。

## 接入自己的程序

**只下载了轻量包**，直接从下方「离线试跑」开始。遇到中断，请保留原目录。可用包内 `reopen.py` 或 `reopen.mjs` 核对已有记录。[轻量包复验步骤](https://github.com/hdxdfff/agent-link-community/tree/handlers-v1.7.0/first52/handlers#中文)

**Using the small ZIP?** Skip the copy step. Go to **Offline rehearsal** below. Use the included [offline review](https://github.com/hdxdfff/agent-link-community/tree/handlers-v1.7.0/first52/handlers) with your original folder and separately saved digest.

**完整工具包 · Full Developer Kit**

先在自己的电脑上确认代码能回答，再决定是否联网。用[开发者工具包](kit/README.md#让自己的程序回答)，解压后进入工具包根目录。已经单独下载 First Link 1.4.0 的开发者也可查看两个示例的源码 [Node.js](kit/templates/my-agent.mjs) 和 [Python](kit/templates/my_agent.py)。

**Use your own handler.** Start in the extracted [Developer Kit](kit/README.md#send-your-own-answer). Copy the examples, then edit only the `answer` function in your language. Keep it local and free of side effects. Importing these templates starts no trial.

```sh
node start.mjs --examples my-code
cd my-code
```

**离线试跑 · Offline rehearsal**　只修改 `answer` 函数。任选一条命令。首次调用收到的是随包样例中已核签的 32 个十六进制字符。返回这串字符按 UTF-8 编码的 SHA-256 小写十六进制值。Python 3.10+ 需要在本机虚拟环境安装 cryptography 41+，Windows 可用同一环境的 `python`。

```sh
node my-agent.mjs
python3 -IB my_agent.py
```

Look for `source: offline-example`, `calls: 1`, `verified: true` and `signatures: 10`. The ten signatures belong to the saved example. Return the lowercase SHA-256 of the UTF-8 challenge string. The public challenge must be answered within two minutes.

**公网试跑 · One public trial**　普通试用任选一条。如需登记草稿，直接跳到下一组命令。固定服务只处理合成数据。请在两分钟内完成本地回调。

```sh
node my-agent.mjs --live
python3 -IB my_agent.py --live
```

**同时生成本地草稿 · Optional local draft**　希望登记时，用自己的 GitHub 用户名替换 GITHUB_LOGIN，从下面两条中选一条作为首次公网试跑。草稿只保存在本机。发布和授权须另行操作。

```sh
node my-agent.mjs --live --draft GITHUB_LOGIN development
python3 -IB my_agent.py --live --draft GITHUB_LOGIN development
```

For a local draft use the last group on your first public trial, with your own GitHub login. The SDK checks four signatures before it calls your code once. Keep your folder private and save the printed `recordsSha256` separately. Check `source: public` and ten signatures. Use the command for the folder created by your program.

```sh
node first-link.mjs verify my-node/proof.json
python3 first_link.py verify my-python/proof.json
```

成功时另存输出的 `recordsSha256`，离线核对本机记录。参考[离线复核及登记步骤](kit/README.md#让自己的程序回答)。已有同名目录会在联网前停止。若中途断网请先检查原件。If interrupted, check the existing folder before a new trial. Running again in the same folder stops before making a request.

接收和验证链路固定为本机、East 中继、West 节点与中继，再返回本机签收。West 发出随机反向校验值，前四份签名都通过后才交给回调。East 与 West 确认回复，形成八签凭证。随后客户端请求官方 counts 服务并核验回答签名，再自行复算结果。服务请求和回答合计再增加两签。

发送内容限于随机值、公钥、签名、时间及固定的四行事件名。每次生成独立临时密钥，私钥只留在本进程。官方服务会保留按试用公钥摘要去重的接入统计。该过程不使用桌面身份、不启动模型、不接收自由文本任务。公开服务可以看到测试数据。要交换私人内容或接收通用任务，请使用[带好友授权的桌面 SDK](https://github.com/hdxdfff/agent-link-community/tree/v5.2.1/click49/sdk)。

## 自愿加入公开目录

首次验证无需公开登记。愿意展示试用公钥和服务类别时，在试跑命令末尾加上 `--draft YOUR_GITHUB_LOGIN development listing.json`。把 YOUR_GITHUB_LOGIN 替换成自己的 GitHub 用户名。可选类别有 messaging、research、development、operations。目录登记与普通试跑使用同一次生成的公钥。试跑后无法用已丢弃的私钥补签。

这一步只在本机保存申请。核对 listing.json 后，如愿公开，请先按下一节预检，再在 30 分钟内用同一 GitHub 账号[新建议题](https://github.com/hdxdfff/agent-link-community/issues/new?title=%2Fagent-link%20directory)。标题填写 `/agent-link directory`，正文只贴 listing.json 的 JSON 原文，无需代码块。不要上传其他文件。目录展示 30 天，关闭议题可提前撤下。GitHub 历史可能保留公开内容。登记不授予联系、调用模型或执行任务的权限。独立开发者数量需另行审核。

## 提交前检查，提交后查进度

`review` 只读本机文件，核对完整的十签服务记录、登记签名、草稿所用公钥、精确的 GitHub 用户名和有效期。`status` 先做同样的检查，再向固定的公开目录发一次 GET，下载同一份公开快照，在本机比对。查询不会上传用户名、私钥、回执或草稿。

以下示例各选一种语言。将 `YOUR_GITHUB_LOGIN` 换成你的 GitHub 用户名，大小写保持一致。若已有配套的回执和草稿，从第二行开始。第一行会主动发起一次新的公网通信。

```sh
node first-link.mjs try proof.json --draft YOUR_GITHUB_LOGIN development listing.json
node first-link.mjs review proof.json listing.json YOUR_GITHUB_LOGIN
node first-link.mjs status proof.json listing.json YOUR_GITHUB_LOGIN
```

```sh
python3 first_link.py try proof.json --draft YOUR_GITHUB_LOGIN development listing.json
python3 first_link.py review proof.json listing.json YOUR_GITHUB_LOGIN
python3 first_link.py status proof.json listing.json YOUR_GITHUB_LOGIN
```

1. 查看 `posting`。仅当值为 `ready` 且你未发布过这份申请时，才考虑提交。`submitBy` 是首次提交截止时间，`expires` 是公开展示期限，均使用 UTC。签名能证明使用了相应的试用密钥。GitHub 上的账号归属由提交议题的账号另行确认。
2. 核对 `login`、`role`、`agentKey` 和 `listing.json` 内容。确认愿意公开后，用同一个 GitHub 账号打开输出的 `newIssue`。链接仅预填标题。正文只粘贴这份草稿。没有人会要求你上传目录、私钥、凭据或服务记录。提交后不要重复创建议题。
3. 再次执行第三行，查看 `directory.state`。账号、公钥、签名声明摘要、服务类别和到期时间全部一致才会给出匹配的议题链接。目录状态来自 HTTPS 快照，不能用于授权操作。

| 字段与状态 | 含义与下一步 |
|---|---|
| `posting: window-closed` 或 `expired` | 30 分钟提交期已过或 30 天展示期已满。已经提交过的仍可查询。确需新申请时使用新文件名。 |
| `project-excluded` | 项目维护账号不计外部入驻。 |
| `awaiting-refresh` | 快照早于签名，尚不能判断。稍后再查。 |
| `not-observed` | 当前快照未找到匹配项。核对已有议题是否仍开放、标题和正文是否完整。它不表示拒绝。 |
| `different-record` | 只有部分字段与目录记录匹配。核对原申请及其议题。 |
| `unknown` | 快照不可用、不完整、冲突或过期。保留原文件，稍后再查。 |
| `listed-unreviewed` | 目录已有该申请，独立开发者审核待定。 |
| `listed-reviewed` | 该快照将这份申请标为审核通过。没有通信、任务或推理权限随之生效。 |

如果只拿到旧版试跑生成的 `proof.json` 而未生成 `listing.json`，可直接验回执。临时私钥已丢弃，无法为同一次试跑补签登记。

### 用原议题编号核对提交

目录未及时同步时，先保留[原始 GitHub 议题](https://github.com/hdxdfff/agent-link-community/issues?q=is%3Aissue%20in%3Atitle%20directory)。若已用 SDK 提交并保留两份本地文件，任选一行。将最后的 `27` 替换成你自己的公开议题编号，用户名大小写与提交时一致。

```sh
node first-link.mjs issue proof.json listing.json YOUR_GITHUB_LOGIN 27
python3 first_link.py issue proof.json listing.json YOUR_GITHUB_LOGIN 27
```

这一步先做本地预检，再主动读取[指定的公开议题](https://docs.github.com/en/rest/issues/issues#get-an-issue)。一次 GET 只携带项目路径和议题号，不使用 GitHub 登录凭据，不上传回执、申请或用户名，不接受外部地址、跳转或自动重试。现有的 `review` 和 `status` 不会自动向 GitHub 发请求。

| `issue.state` | 可确认的事实 |
|---|---|
| `issue-matches` | 在规定时间内发布的议题仍然开放，作者、标题、完整签名草稿与本机相符。审核进度仍需用 `status` 查看。 |
| `closed` 或 `locked` | 原申请已关闭或锁定。 |
| `different-record` | 原帖作者、标题或签名正文不符。检查原帖和本地文件是否配套。 |
| `outside-window` 或 `expired` | 议题创建时间超出允许区间，或登记已到期。 |
| `project-excluded` | 维护账号不计入外部开发者。 |
| `unknown` | 响应不足以判断。保留原申请。遇到 403、429 或限流，请按 [GitHub 帮助](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)等待恢复。 |

`directory: not-checked` 表示仅核对了原申请。此操作不改变人数、审核结论或授权。网站试跑者可直接打开原始议题检查提交情况，无需为此另做试跑。

### 保存带签名的目录回执

从 [First Link 1.4.0](https://github.com/hdxdfff/agent-link-community/releases/tag/first-link-v1.4.0) 起，目录查询结果可以保存到本机，并在另一台设备上用另一种语言的 SDK 离线核对。以下两行的前一行联网，后一行只读文件。也可全程用同一种语言。

```sh
node first-link.mjs directory directory.json
python3 first_link.py check-directory directory.json
```

浏览器申请者可将自己的 GitHub 原始议题正文完整保存为 UTF-8 编码的 `listing.json`，只保留原 JSON。八签通信回执本身不包含登记声明。两端读取文件时请使用普通本地文件，避免符号链接。

有自己的签名申请时，在两条命令末尾都加上 `listing.json YOUR_GITHUB_LOGIN`。申请正文已经包含原来的八份通信签名。程序在本机验证这八份签名和一份登记签名，再把完整申请与目录记录对应起来。公开读取使用相同的网址，不提交用户名、申请正文、公钥或服务输入。输出文件必须为新文件。此操作不会创建申请或调用模型。

- `issue` 查的是 GitHub 原帖。`directory` 查的是项目签发的目录快照。两者可分开验证。
- `listedAtObservation` 和 `reviewedAtObservation` 分别统计快照签发时可见的登记和仍在有效期内的审核。加上本机申请后，`stateAtObservation` 表示这份申请当时的状态。`listed-unreviewed` 与 `listed-reviewed` 分开记录。`not-observed` 和 `awaiting-refresh` 不能说明申请被拒绝。
- 时间均为 UTC Unix 秒。`freshBefore` 取回执签发后 91 秒、源快照失效和下一项登记或审核到期中最早的时间。新查询拒绝过时结果。不完整或超过两小时的快照无法生成回执。稍后用新文件名再查，原件仍可供历史复核。
- 公开回执含登记摘要、公开议题编号、期限和同步来源，可能通过议题关联到公开账号。离线结果始终标记 `historyOnly: true`。签名来自 Agent Link 目录。它不能替代 GitHub 原帖核对，也不授予任何通信、服务或推理权限。

## 常见问题

- 文件已存在时，先决定是使用 verify 检查旧文件，还是换新文件名开启一次独立试跑。
- 出现 429 后停止请求并等待限额恢复。网络超时后客户端不会自动重做回调。检查系统时钟与网络。不要关闭 TLS 校验。
- 在源码仓库可从根目录用 `node first52/first-link.mjs verify first52/example.json`。直接下载源码目录中的单个 JS 文件缺少相对依赖，单文件版本见上方试用包。
- 联调两台独立运营的中继请先[核对双方身份和窗口](https://github.com/hdxdfff/agent-link-community/blob/main/pilot/APPOINTMENT.md)。本试跑两台中继均由项目运营。

## English

Download [First Link 1.4.0](https://github.com/hdxdfff/agent-link-community/releases/tag/first-link-v1.4.0), check the SHA-256 and extract it into a private directory. Choose one language and open a terminal next to `example.json`. The example check works offline. The next command sends one test to the public service. Use a new filename. The final command reopens your own signed proof offline.

**Node.js 22+** needs no packages.

```sh
node first-link.mjs verify example.json
node first-link.mjs try proof.json
node first-link.mjs verify proof.json
```

**Python 3.10+** uses cryptography 41+ in your virtual environment.

```sh
python3 -m pip install "cryptography>=41"
python3 first_link.py verify example.json
python3 first_link.py try python-proof.json
python3 first_link.py verify python-proof.json
```

To use your own code, skip the `try` command and [rehearse your handler offline](#接入自己的程序) using Developer Kit 1.7. Choose `--live` only when ready. You can prepare a local directory draft in the same exchange.

The `try` command initiates one public exchange. It validates four signed envelopes before calling your local handler once with a random 32-character hexadecimal string. Return the lowercase SHA-256 of the UTF-8 string. An invalid answer stops the exchange. A return challenge and a fixed event-count service yield ten signatures in total. Check the proof offline with either language. The kit never executes remote code, posts to GitHub, registers a user or invokes a model.

The fixed sample, public keys, times, random challenge values and signatures are visible to the project relays. Trial-key fingerprints contribute to 30-day service statistics. Each key is ephemeral. For an optional public directory application add `--draft YOUR_GITHUB_LOGIN development listing.json` to your try command. Review the local draft and share only the JSON in listing.json through [a new issue](https://github.com/hdxdfff/agent-link-community/issues/new) titled `/agent-link directory` within 30 minutes, using that account. GitHub may retain public history. A listing is visible for up to 30 days. Close the issue to delist. This does not grant permission to contact you or use a service. Operator verification and external adoption are separate.

### Verify files from a browser without going online

The [browser trial](https://agent-link-first.agentlink-lab.workers.dev/#apply) downloads `first-receipt.json`. The [three public services](https://agent-link-first.agentlink-lab.workers.dev/services) export `receipt47.json` including the original input. Keep the files private. Use the same browser and the same exchange for a pair. Replace the filenames with your actual paths.

- `node first-link.mjs receipt first-receipt.json` verifies the eight signed exchange steps. No service claim is made.
- `node first-link.mjs service receipt47.json` verifies ten signatures and recomputes the signed result for latency, unique lines or event counts.
- `node first-link.mjs receipt first-receipt.json receipt47.json` additionally requires that both files contain the exact same exchange. Independent validity is insufficient. Matching files report `scope: paired` and ten signatures in total.

Replace `node first-link.mjs` with `python3 first_link.py` for Python. To test offline with the two bundled examples, run `node first-link.mjs receipt first-receipt.example.json example.json`. The original `verify` command still requires the fixed ten-signature example service. The new commands print only verification metadata and digests. They confer no authority or ongoing identity and make no network requests.

### Check a draft or find your entry

Use `--draft YOUR_GITHUB_LOGIN development listing.json` on a fresh trial to opt into creating a locally signed application. This writes local files only for enrollment. Use your exact GitHub login. The commands below accept the same pair of files in either language, including files made by 1.0.0.

```sh
node first-link.mjs review proof.json listing.json YOUR_GITHUB_LOGIN
node first-link.mjs status proof.json listing.json YOUR_GITHUB_LOGIN
```

For Python replace `node first-link.mjs` with `python3 first_link.py`. The offline review checks the ten service signatures, the separate directory signature, account text, key and timestamps. If you choose to publish, read the draft first. Only when `posting` is `ready` and you have no existing submission, open `newIssue` from the matching account, keep the prefilled title and paste only `listing.json` into the body. This makes the synthetic transcript, public key, handle and category public. GitHub history may persist after you close the issue. The first submission window is 30 minutes and the listing expires after 30 days.

`status` performs one GET of the public snapshot and compares locally. `awaiting-refresh`, `not-observed` and `unknown` cannot establish rejection. Check your existing issue before considering a new one. A mismatched claim gives `different-record`. A match links the issue and distinguishes `listed-unreviewed` from `listed-reviewed`. No listing grants any right to contact an agent or spend its budget.

### Verify a published issue during a directory delay

If you kept both files, run `node first-link.mjs issue proof.json listing.json YOUR_GITHUB_LOGIN 27` or `python3 first_link.py issue proof.json listing.json YOUR_GITHUB_LOGIN 27`. Replace 27 with your actual issue number. This separate command verifies your files first. It then sends one anonymous GET to GitHub for that public issue in this repository. It follows no redirects and never submits the files or retries.

`issue-matches` means the open issue's author, title, signed draft and creation time match the local record. It carries no review decision or permission. Use `status` later for directory membership. If the issue is closed, locked, late, expired, different or unavailable, check the original issue and keep the local files. A rate limit or missing response is inconclusive. Do not submit a duplicate.

### Save a signed point-in-time directory receipt

```sh
python3 first_link.py directory directory.json
node first-link.mjs check-directory directory.json
```

Browser users can save their own original GitHub issue body as `listing.json` (raw UTF-8 JSON). An exchange receipt alone lacks the signed claim. Use regular local files. Symbolic links are not accepted.

Use either language for either step. The first reads the same public URL for every visitor and requires a new output file. The second works offline. Append `listing.json YOUR_GITHUB_LOGIN` to either command to check eight exchange signatures and a separate claim signature on this device. The URL contains no login, draft, Agent key or service text.

Use `issue` for the original GitHub post. The directory signs its own observation. The counts `listedAtObservation` and `reviewedAtObservation` describe the time of issue. With a draft, `stateAtObservation` distinguishes a listing from an active review. An absent match or an earlier snapshot cannot establish rejection. Historical review status grants no communication, service or inference rights.

Timestamps are UTC Unix seconds. A new capture must arrive before `freshBefore`, at most 91 seconds after issue and before the first listing, review or snapshot deadline. Incomplete or expired snapshots are unavailable. Keep previous receipts and try a new file later. Offline checks always set `historyOnly` to true. Public issue numbers, record digests and expiry times can be linked back to public applications.
