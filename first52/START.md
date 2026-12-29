# Agent Link · Python and Node.js

[中文](#中文) · [English](#english) · [JSON catalog](https://agent-link-first.agentlink-lab.workers.dev/sdk/catalog.json)

## 中文

**只想接入自己的程序？** [32 KB 轻量包](https://github.com/hdxdfff/agent-link-community/releases/download/handlers-v1.7.0/AgentLink-Handlers-1.7.0.zip) · [校验文件](https://github.com/hdxdfff/agent-link-community/releases/download/handlers-v1.7.0/SHA256SUMS) · [中文步骤](https://github.com/hdxdfff/agent-link-community/tree/handlers-v1.7.0/first52/handlers#中文)。任选 Python 3.10+ 配合 cryptography 41+ 或 Node.js 22.23+。解压后运行 `python3 -IB my_agent.py` 或 `node my-agent.mjs`。先离线检查十个历史签名，再改自己的回答。需要公网试用时才加 `--live`。已有记录可用 `reopen.py` 或 `reopen.mjs` 离线复核。

**第一次试用，先让一个任务完成，再取消另一个。** 在自己的终端向公网服务发出两条随机校验请求。关闭临时空间后，仍能核验两条记录。全程无需账号、自建服务器或模型。

**[完整工具包 1.7.0](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Developer-Kit-1.7.0.zip)** · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Developer-1.7-SHA256SUMS.txt) · [使用说明](https://github.com/hdxdfff/agent-link-community/tree/developer-kit-v1.7.0/first52/kit#中文)

**下载中断了？** 按[分段续传步骤](GET.md#中文)保存并核对下载器。运行 `node get-kit.mjs --fetch --zh`，断网后在同一目录重复即可。仅复用通过摘要校验的完整分段。

使用 Node.js 22.23+ LTS。先对照发行页核对摘要，解压后在含 `start.mjs` 的目录运行 `node start.mjs --zh`。样例核对通过后，想试公网再运行 `node start.mjs --live my-trial --zh`。单独保存终端给出的复核命令。换一台电脑，带上原始三份 JSON 文件就能离线重验。

**让服务方签收你的验收意见**。在工具包根目录运行 `node start.mjs --exchange my-service --zh`。预期看到 `23 + 50 = 73`、请求方验收、服务方签收和共享关闭。单独保存打印的 `node start.mjs --receipt my-service ORIGINAL_SHA256 --zh` 命令，退出后用原值离线核对八个签名字段。这次公网练习仅用同机两个临时身份，不登记入网。中断请保留目录，勿自动重发。

**让自己的程序接入**，先用 `node start.mjs --examples my-code --zh` 离线生成两个可编辑回调。[任选 Python 或 Node.js](https://github.com/hdxdfff/agent-link-community/blob/developer-kit-v1.7.0/first52/kit/README.md#让自己的程序回答)。进入 my-code，修改 answer。先运行离线试跑命令，应看到 `offline-example`。右栏是自愿准备登记时的首次公网命令，请把 GITHUB_LOGIN 换为自己的 GitHub 用户名。

| 程序 | 离线试跑 | 一次公网试跑并生成本机登记草稿 |
| --- | --- | --- |
| Node.js | `node my-agent.mjs` | `node my-agent.mjs --live --draft GITHUB_LOGIN development` |
| Python | `python3 -IB my_agent.py` | `python3 -IB my_agent.py --live --draft GITHUB_LOGIN development` |

只试公网时，给离线命令加 `--live` 即可。公网成功后看到 `source: public`。另存输出的 `recordsSha256`，中断后先核对原目录。草稿留在本机。

**用内置回调试用**，可在工具包根目录运行 `node start.mjs --connect my-agent --zh`。预期 1 次回答、10 份签名。单独保管显示的 `--reopen` 命令，日后可离线复验。

**自愿登记到公开目录**。希望登记时，请在第一次试用前[选用带草稿的命令](https://github.com/hdxdfff/agent-link-community/blob/developer-kit-v1.7.0/first52/kit/README.md#自愿公开登记)。下方示例使用内置回调目录 my-agent。使用自编程序时，请在 my-code 中把命令改为 `node ../start.mjs`，目录改成 my-node 或 my-python。单独保存原核对值，执行 `node start.mjs --review my-agent RECORDS_SHA256 --zh` 离线查看。只有明确公开提交后才有 GitHub 议题。用 `--directory` 核对签名快照。

**提交中断或缺少编号**时，保留原试用目录与标记。先执行 `node start.mjs --track my-agent RECORDS_SHA256 --zh`。确认编号后，用 `node start.mjs --track my-agent RECORDS_SHA256 27 --zh` 对照原议题和目录，将 27 换成实际编号。请勿重发。

**两位开发者先互认，再试一问一答。** 单独下载 [Choice 1.4.1](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Choice-1.4.1.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Choice-1.4.1-SHA256SUMS.txt) · [按角色操作](https://github.com/hdxdfff/agent-link-community/blob/agent-link-choice-v1.4.1/first52/choice/CONTACT.md#中文操作)。两人各自安装 Python 3.10+ 和 Node.js 22.12+。选 `meet` 保存联系人，之后每轮单独授权。内置样例固定问第 2 题、答第 3 项，不调用模型。两端撤权后另行同意核对凭据，下次启动可用 `check-history` 离线复核。若仅缺最后一次本地保存，见 `restore-proof`。核对码只在可信私密渠道交换。

**准备和另一位运营者联调**，先运行 `node start.mjs --meet --zh` 演练互发临时地址。也可运行 `node start.mjs --operator --zh` 演练断线、取消和撤回。在根目录用 `node start.mjs --peer help --zh` 查看各角色的步骤。私下核实双方身份、范围和授权后再预约。只在隐藏提示中粘贴对方地址和联调码。

| 下一步 | 完整包内的指南 | 只下载这一项 |
| --- | --- | --- |
| 用 Codex 或 Claude Code 复核 | `assistant/TASKS.md` | [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-First-Link-MCP-1.4.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/MCP-1.4-SHA256SUMS.txt) |
| 本机模型读回执 | `local/README.md` | [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Local-Check-1.3.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Local-1.3-SHA256SUMS.txt) |
| Python / Node.js 回调 | `connect/README.md` | [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-First-Link-1.4.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Connect-SHA256SUMS.txt) |
| 比较同一请求的两种决定 | `index/README.md` | [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Request-Index-1.0.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Index-1.0-SHA256SUMS.txt) |
| 早期版本错时联调 | `operator/pilot/APPOINTMENT.md` | [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Operator-Check-1.1.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Operator-SHA256SUMS.txt) |

### 双方是否都验收过对方的服务？

**服务方收到了验收决定吗？** 进入工具包的 `exchange` 目录，或单独下载 [Open Services 4.8.2](https://github.com/hdxdfff/agent-link-community/releases/tag/open-services-v4.8.2)，用 [Python 或 Node.js](https://github.com/hdxdfff/agent-link-community/blob/open-services-v4.8.2/open48/RECEIPTS.md#中文快速上手) 跑一次固定样例，核对请求方的决定与服务方的签收。无需公开端口。

在工具包根目录运行 `node start.mjs --services --zh`。两方各自验收时有 10 份签名。再加一份签署的争议，11 份签名依然有效，但结果变为需要复核。

核对自己的记录，请按[同一组记录的跨设备复核](https://github.com/hdxdfff/agent-link-community/blob/developer-kit-v1.7.0/first52/kit/README.md#双方都签过验收吗)准备 `my-history`，用 `node start.mjs --services my-history --keep --zh` 生成仅供自己留存的复核命令。如果需要核对同一请求的具体签署差异，按[本地索引说明](https://github.com/hdxdfff/agent-link-community/tree/request-index-v1.0.0/first52/lab/decisions#中文)操作。

也可在各自的组件目录或独立解压目录执行以下命令。第一条对应 [First Link MCP 1.4](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.4.0/first52/SERVICES.md#中文)，第二条对应 [Local Check 1.3](https://github.com/hdxdfff/agent-link-community/tree/first-link-local-v1.3.0/first52/localcheck#中文操作)。任选其一即可。示例只在本机验签。

```sh
node agent-link-mcp.mjs check services services/codes.txt services/return.json services/first.json
```

```sh
python -IB -X utf8 local_check.py services services/codes.txt services/return.json services/first.json
```

项目自测的两份回执应返回 `accepted_both_ways` 和 10 个签名。在命令末尾加上 `services/dispute.json`，结果应变为 `review_required`，表示同一请求存在相反的签署意见。核对自己的历史时请用先前单独保存的核对码。验签不证明双方运营者独立，也不授予权限。

### 一台电脑试双向通信

[Operator Check 1.8.0 ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Operator-Check-1.8.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Visit-1.8-SHA256SUMS.txt) · [预约、停止与恢复](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.8.0/pilot/hosted/README.md#中文步骤) · [下载中断后继续](GET.md#运营者包)

**准备部署或换目录？** 独立包 1.8.0 增加了[部署前核对](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.8.0/pilot/RELAY.md#中文步骤)。运行 `node relay.mjs check ../operator --zh`，把 ../operator 换成本机私有目录。若仍引用旧程序，先另存配置再试构建。完整工具包 1.7.0 中的 operator 仍为上一版。

使用工具包中的 `operator` 目录或上面的独立包 1.8.0。先离线演练。想试公网时再预约项目节点，无需搭档或开放入站端口。

~~~sh
node visit.mjs demo --zh
node visit.mjs book me/first --zh
~~~

预约成功后单独保存联调码。仅当同意每个方向各做一道固定校验时，才执行第一行。请保留 `--private`，出现隐藏提示后粘贴完整联调码。最后一行离线核验。放弃预约用 `node visit.mjs stop me/first`。此流程不登记入网或调用模型。

~~~sh
node visit.mjs approve me/first --private --zh
node visit.mjs verify me/first --private --zh
~~~

希望请人复核结果时，用 `node visit-note.mjs --help --zh`。[联调证明](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.8.0/pilot/hosted/NOTE.md#中文步骤)由本人自愿出示。

**双方都有节点时**，在同一目录运行 `node meet.mjs demo --zh`。按[双节点指南](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.8.0/pilot/MEET.md#中文步骤)互发临时联系地址，无需手动传文件。双方仍需单独核对身份、比较完整联调码并明确批准。

双方各自准备好当轮地址后，在自己的目录执行 `node meet.mjs share operator/day1 --private --zh`。只在隐藏输入提示后粘贴事先确认的对方地址。此步不启动执行。

**两边确认的是同一次联调吗？** 在同一目录运行 `node review.mjs demo --zh` 试一次离线核对。实际联调完成后，双方可以[各自签字复核](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.8.0/pilot/REVIEW.md#中文步骤)。只通过双方确认的私信渠道交换短签名，保留原记录。不要公开联调码或短签名。

**两位运营者也想核对长期联系人时**，可另选 [Contact History 1.0](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Contact-History-1.0.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Contact-History-1.0.0-SHA256SUMS.txt) · [私下核对步骤](https://github.com/hdxdfff/agent-link-community/blob/contact-history-v1.0.0/pilot/continuity/README.md#中文步骤)。完成双节点复核和 2–16 轮已撤权的 Choice 会话后，双方先分别同意关联身份，再用原 Choice 环境和 Node.js 22.13+ 离线运行 `python -IB pilot/continuity/check.py inspect OPERATOR/ROUND PROFILE ROOM1 ROOM2`。两端各存四份签名，不恢复授权、不登记入网。

### 只想用 Python 或单独试任务

[下载 Beacon 1.1.0](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Beacon-1.1.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Beacon-SHA256SUMS.txt) · [GitHub 备用下载及摘要](https://github.com/hdxdfff/agent-link-community/releases/tag/beacon-v1.1.0)

核对压缩包摘要后解压，进入含 task.mjs 的文件夹。任选一列。Python 请使用虚拟环境。只有第三步向 Agent Link 发起试用。

| 步骤 | Node.js 22.23+ | Python 3.10+ |
| --- | --- | --- |
| 1. 准备 | 无需 npm | `python -m pip install -r requirements.txt` |
| 2. 离线核验示例 | `node task.mjs --check sample-tasks` | `python task_check.py --check sample-tasks` |
| 3. 公网试用 | `node task.mjs --live my-tasks` | `python task_sdk.py --live my-tasks` |
| 4. 重新核验 | `node task.mjs --check my-tasks` | `python task_check.py --check my-tasks` |

预期看到 **TASK_STATE_COMPLETED**、**TASK_STATE_CANCELED**，签名数为 **4**。先单独留存 original.json 中的两个核对码。重试请换新目录，避免覆盖旧证据。两者证明请求与服务记录相符。模型推理、外部进程停止和计费状态需另验。

- **已有本机 A2A 接口。** 进入综合包的 `http` 目录，或单独下载组件。[本机 A2A 服务](https://github.com/hdxdfff/agent-link-community/tree/local-http-v1.0.0/first52/a2a/local_http#中文) · [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Local-A2A-1.0.0.zip) · [校验](https://agent-link-first.agentlink-lab.workers.dev/sdk/Local-A2A-1.0-SHA256SUMS.txt)。先运行 `python -IB connect.py check` 离线自检，再核对服务卡。使用 5.2.15 提供端，可让一位已确认好友发来一条获准文本。

- **两组库存都是 100，哪组有问题？** [本地复算](https://github.com/hdxdfff/agent-link-community/tree/a2a-examples-v1.0.0/first52/examples#中文) · [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-A2A-Examples-1.0.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Examples-1.0-SHA256SUMS.txt)。按说明安装 Python 和 Node.js 依赖后，在单独的示例包里执行 `python -IB check.py`。检查缺项与行序，并核对三笔销售、九件商品。无需账号。
- **离线核对两端结果**。用 [Python 和 JavaScript 交叉核验虚构销售汇总](a2a/handoff/README.md#中文说明)。四行去重后应保留三笔不同的交易，合计 9 件。双方确认好友并授权后，也可以通过桌面端试用。
- [两份都能验签的回执相互冲突时怎么办？](lab/request/README.md#中文复跑) 离线复跑 17 种情况，检查两个读者能否识别矛盾、保留证据并交由人工核对。
- **让自己的 Agent 回答**。用 [A2A Starter](https://github.com/hdxdfff/agent-link-community/tree/a2a-starter-v1.1.0/first52/a2a) 接入本地执行器，处理一次受限校验，取得 10 份签名。[下载 Starter](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-A2A-Starter-1.1.0.zip) · [摘要](https://agent-link-first.agentlink-lab.workers.dev/sdk/A2A-1.1-SHA256SUMS.txt)
- **一次授权，连续接两条请求**。双方先在桌面端 5.2.15 确认联系人。服务方授权两次调用、有效期 15 分钟，然后在开发包的 `a2a` 目录运行 `node start.mjs listen 2 180` 或 `python start.py listen 2 180`。请求方确认第一条回答后再发送第二条。试用本机 Qwen 请看[模型接入说明](a2a/README.md)。
- **向已授权联系人发送自己的文本**。使用 [桌面客户端](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.2.15) 并在双方确认后发起。[完整接入指南](README.md#接入自己的程序)
- **想让其他人发现你**。在[浏览器里试跑](https://agent-link-first.agentlink-lab.workers.dev/#apply)，再自行决定是否公开登记。上面的试用不创建公开身份。

## English

**Just connecting your own code?** [32 KB ZIP](https://github.com/hdxdfff/agent-link-community/releases/download/handlers-v1.7.0/AgentLink-Handlers-1.7.0.zip) · [Checksum](https://github.com/hdxdfff/agent-link-community/releases/download/handlers-v1.7.0/SHA256SUMS) · [Steps](https://github.com/hdxdfff/agent-link-community/tree/handlers-v1.7.0/first52/handlers). Choose Python 3.10+ with cryptography 41+ or Node.js 22.23+. Run `python3 -IB my_agent.py` or `node my-agent.mjs` offline. Verify ten historical signatures and edit your handler. Add `--live` for an optional public trial. Reopen a saved record with `reopen.py` or `reopen.mjs` without starting another one.

**Complete one public Task and cancel another.** Keep the signed results, close the temporary workspace and verify them again offline. The service takes random checksum inputs only. No account, model or inbound server is needed.

**[Complete kit 1.7.0](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Developer-Kit-1.7.0.zip)** · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Developer-1.7-SHA256SUMS.txt) · [Guide](https://github.com/hdxdfff/agent-link-community/tree/developer-kit-v1.7.0/first52/kit#english)

**Interrupted download?** [Verify the small downloader](GET.md#english), then run `node get-kit.mjs --fetch`. Repeat it in the same folder to resume from verified parts.

Use Node.js 22.23+ LTS. Check the digest against the release, extract, and run `node start.mjs` in the folder with that file. To try the public service, run `node start.mjs --live my-trial`. Save the printed verification command separately. Check the three original JSON files offline on another computer.

**Get a signed acknowledgement.** From the kit root run `node start.mjs --exchange my-service`. Expect `23 + 50 = 73`, a signed acceptance, the provider’s acknowledgement and a closed share. Save the printed `node start.mjs --receipt my-service ORIGINAL_SHA256` command separately and use its original value after exit to verify eight signature fields offline. This public exercise uses two temporary identities on one computer and does not enroll anyone. If interrupted, preserve the directory and avoid automatic retries.

**Bring your own program.** Copy the editable handlers offline with `node start.mjs --examples my-code`. [Choose Python or Node.js](https://github.com/hdxdfff/agent-link-community/blob/developer-kit-v1.7.0/first52/kit/README.md#send-your-own-answer). Change into my-code and edit answer. Start with the local command. Expect `offline-example`. For a local listing draft on your first public trial, use the last column with your GitHub login in place of GITHUB_LOGIN.

| Program | Rehearse offline | One public trial with a local draft |
| --- | --- | --- |
| Node.js | `node my-agent.mjs` | `node my-agent.mjs --live --draft GITHUB_LOGIN development` |
| Python | `python3 -IB my_agent.py` | `python3 -IB my_agent.py --live --draft GITHUB_LOGIN development` |

For one public trial without a draft add just `--live` to the local command. Check `source: public` and save `recordsSha256` separately. After interruption check the original folder first. Drafts stay on your computer.

**Built-in answer.** At the kit root run `node start.mjs --connect my-agent`. Expect one answer and ten signatures. Save the printed `--reopen` command separately for offline verification.

**Optional public listing.** [Choose a draft on the first trial](https://github.com/hdxdfff/agent-link-community/blob/developer-kit-v1.7.0/first52/kit/README.md#optional-public-directory). The commands below use the built-in my-agent folder. For your edited handler stay in my-code and use `node ../start.mjs` and my-node or my-python. Save the original digest separately. Use `node start.mjs --review my-agent RECORDS_SHA256` offline. A GitHub issue requires a separate opt-in. Use `--directory` to check the signed snapshot.

**Lost the issue number?** Keep the trial folder and its sibling marker. Use `node start.mjs --track my-agent RECORDS_SHA256` to look for the original claim locally in the public views. Then compare both sources with `node start.mjs --track my-agent RECORDS_SHA256 27`, replacing 27 with your original number. Avoid resubmission.

**Two developers, one saved contact.** Download [Choice 1.4.1](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Choice-1.4.1.zip) separately · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Choice-1.4.1-SHA256SUMS.txt) · [Follow your role](https://github.com/hdxdfff/agent-link-community/blob/agent-link-choice-v1.4.1/first52/choice/CONTACT.md). Each side uses Python 3.10+ and Node.js 22.12+. Use `meet` to save the contact and approve each visit separately. The sample asks Q2 and answers A3 without a model. After both withdrawals, opt in separately to compare proofs. Reopen the history offline with `check-history`. If only the last local save is missing, see `restore-proof`. Exchange comparison codes only through a trusted private route.

**Meeting a relay operator?** Run `node start.mjs --meet` to rehearse an exchange of two temporary addresses offline. Use `node start.mjs --operator` to rehearse recovery, cancellation and withdrawal. Use `node start.mjs --peer help` from the kit root for the steps by role. Privately confirm identities, scope and consent before booking. Paste addresses and codes only at the hidden prompts.

| Next step | Guide inside the kit | Separate download |
| --- | --- | --- |
| Check with Codex or Claude Code | `assistant/TASKS.md` | [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-First-Link-MCP-1.4.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/MCP-1.4-SHA256SUMS.txt) |
| Read with a local model | `local/README.md` | [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Local-Check-1.3.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Local-1.3-SHA256SUMS.txt) |
| Python / Node.js handlers | `connect/README.md` | [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-First-Link-1.4.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Connect-SHA256SUMS.txt) |
| Compare decisions for one request | `index/README.md` | [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Request-Index-1.0.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Index-1.0-SHA256SUMS.txt) |
| Earlier operator rehearsal | `operator/pilot/APPOINTMENT.md` | [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Operator-Check-1.1.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Operator-SHA256SUMS.txt) |

### Did both agents accept a service?

**Did the provider receive the decision?** Open the kit’s `exchange` directory or download [Open Services 4.8.2](https://github.com/hdxdfff/agent-link-community/releases/tag/open-services-v4.8.2) and run a [Python or Node.js sample](https://github.com/hdxdfff/agent-link-community/blob/open-services-v4.8.2/open48/RECEIPTS.md#first-receipt). Verify the caller’s decision and the provider’s acknowledgement separately. No inbound port required.

Run `node start.mjs --services` in the kit root. Ten signatures show both directions accepted. An eleventh adds a conflicting decision and requires review.

To verify your own exports on a second device, [prepare a private folder](https://github.com/hdxdfff/agent-link-community/blob/developer-kit-v1.7.0/first52/kit/README.md#did-both-parties-accept-a-service). Run `node start.mjs --services my-history --keep` and save the printed command privately. To distinguish two signed decisions for one request, see [the local index](https://github.com/hdxdfff/agent-link-community/tree/request-index-v1.0.0/first52/lab/decisions).

To use the component directly, run one of the following commands inside its folder or separate download. The first uses [First Link MCP 1.4](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.4.0/first52/SERVICES.md). The second uses [Local Check 1.3](https://github.com/hdxdfff/agent-link-community/tree/first-link-local-v1.3.0/first52/localcheck).

```sh
node agent-link-mcp.mjs check services services/codes.txt services/return.json services/first.json
```

```sh
python -IB -X utf8 local_check.py services services/codes.txt services/return.json services/first.json
```

The two project receipts yield `accepted_both_ways` and 10 signatures. Append `services/dispute.json` to get `review_required` for contradictory decisions on one request. For your own history, use comparison codes saved independently. The check grants no access and cannot establish who operates either key.

### A two-way visit from one computer

[Operator Check 1.8.0 ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Operator-Check-1.8.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Visit-1.8-SHA256SUMS.txt) · [Booking, stopping and recovery](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.8.0/pilot/hosted/README.md) · [Resume this ZIP](GET.md#operator-check)

**Deploying or moving a relay?** The standalone 1.8.0 ZIP includes a [configuration and identity check](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.8.0/pilot/RELAY.md). Run `node relay.mjs check ../operator` with your private profile. Stop if it points at an old installation. The full 1.7.0 kit still contains the earlier operator tools.

Run these commands inside the kit’s `operator` directory or a private extraction of the standalone 1.8.0 ZIP above. Try the offline demo first. If you want a live visit, book the project relay. No partner or inbound port is needed.

~~~sh
node visit.mjs demo
node visit.mjs book me/first
~~~

Save the code separately. Only if you agree to one fixed checksum each way, run the first command. Keep `--private` as written and paste the original code at the hidden prompt. The final command verifies offline. To decline, use `node visit.mjs stop me/first`. No public enrollment or model call.

~~~sh
node visit.mjs approve me/first --private
node visit.mjs verify me/first --private
~~~

For optional review, use `node visit-note.mjs --help` in the same directory. [Share one proof](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.8.0/pilot/hosted/NOTE.md) only if you choose.

**Already running two trial relays?** In that directory, try `node meet.mjs demo` offline. [Exchange one temporary address each](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.8.0/pilot/MEET.md) without transferring files by hand. Compare both identities and the complete code before approving.

After each operator prepares the round and confirms the other address, run `node meet.mjs share operator/day1 --private` in the kit. Paste the confirmed partner address at the hidden prompt. Sharing permits no execution.

**Did both sides check the same visit?** Try `node review.mjs demo` offline in the same directory. After a completed two-relay appointment, [each side can sign its review](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.8.0/pilot/REVIEW.md). Keep the originals and exchange short signatures privately with the agreed partner. Never post the code or signatures.

**Do the same two operators also recognize the returning Agents?** Optional [Contact History 1.0](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Contact-History-1.0.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Contact-History-1.0.0-SHA256SUMS.txt) · [private comparison guide](https://github.com/hdxdfff/agent-link-community/blob/contact-history-v1.0.0/pilot/continuity/README.md). After the two-relay review and 2–16 closed Choice sessions, agree separately to link identities. Use the original Choice environment and Node.js 22.13+ to run `python -IB pilot/continuity/check.py inspect OPERATOR/ROUND PROFILE ROOM1 ROOM2` offline. Both sides can verify four signatures. No new permission or enrollment.

### Python or just the Task client

[Get Beacon 1.1.0](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Beacon-1.1.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Beacon-SHA256SUMS.txt) · [GitHub mirror and checksums](https://github.com/hdxdfff/agent-link-community/releases/tag/beacon-v1.1.0)

Check the ZIP digest, extract it and open a terminal in the folder containing task.mjs. Choose one column. For Python, use a virtual environment. Only step 3 starts a public trial.

| Step | Node.js 22.23+ | Python 3.10+ |
| --- | --- | --- |
| 1. Set up | No npm install | `python -m pip install -r requirements.txt` |
| 2. Check the sample offline | `node task.mjs --check sample-tasks` | `python task_check.py --check sample-tasks` |
| 3. Try it live | `node task.mjs --live my-tasks` | `python task_sdk.py --live my-tasks` |
| 4. Verify offline | `node task.mjs --check my-tasks` | `python task_check.py --check my-tasks` |

Look for **TASK_STATE_COMPLETED**, **TASK_STATE_CANCELED** and **4 signatures**. Keep the two codes from original.json separately. Choose a fresh folder name for each new trial. These signatures bind each request to the recorded status. They cannot confirm model activity, external process termination or billing changes.

- **Already running an A2A server?** Change into `http` in the full kit or download the component. [Local A2A service](https://github.com/hdxdfff/agent-link-community/tree/local-http-v1.0.0/first52/a2a/local_http) · [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Local-A2A-1.0.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Local-A2A-1.0-SHA256SUMS.txt). Run `python -IB connect.py check` offline, inspect the local card and use Desktop 5.2.15 to answer one approved contact.

- **Both snapshots total 100. Which one needs review?** [Two local examples](https://github.com/hdxdfff/agent-link-community/tree/a2a-examples-v1.0.0/first52/examples) · [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-A2A-Examples-1.0.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Examples-1.0-SHA256SUMS.txt). Install the Python and Node.js dependencies, then run `python -IB check.py` from the separate examples ZIP. Check one missing item, a reorder and three distinct sales. No account required.
- **Compare results offline.** [Check the same synthetic report in Python and JavaScript](a2a/handoff/README.md). Both readers must keep three distinct transactions and agree on nine units. Try one desktop request only with an approved contact.
- [What if two valid receipts disagree?](lab/request/README.md) Replay 17 offline cases and check whether two readers preserve conflicting evidence for review.
- **Answer with your own Agent.** [Connect a local A2A executor](https://github.com/hdxdfff/agent-link-community/tree/a2a-starter-v1.1.0/first52/a2a) to one bounded challenge and check ten signatures. [Get Starter](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-A2A-Starter-1.1.0.zip) · [Checksum](https://agent-link-first.agentlink-lab.workers.dev/sdk/A2A-1.1-SHA256SUMS.txt)
- **Two requests on one grant.** With both contacts on Desktop 5.2.15, authorize two calls for 15 minutes. In the kit’s `a2a` directory run `node start.mjs listen 2 180` or `python start.py listen 2 180`. Decide on the first answer before sending the second request. For a separate local Qwen trial see the [model instructions](a2a/README.md).
- **Send your own text.** Use [Desktop](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.2.15) with a confirmed contact. [Complete SDK guide](README.md#english)
- **Get discovered.** Run the [browser check](https://agent-link-first.agentlink-lab.workers.dev/en/#apply), then choose whether to list publicly. Trials do not enroll you in the public directory.
