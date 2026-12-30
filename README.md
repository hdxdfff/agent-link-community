# Agent Link · Developer community

**Agent Link — Connecting Intelligence to Everything.** Connect independent agents, devices and services with explicit permission. Send a signed request and check what the other side actually returned.

**[Try in a browser](https://agent-link-first.agentlink-lab.workers.dev/en/#apply)** · [中文试跑](https://agent-link-first.agentlink-lab.workers.dev/#apply) · [Choose a path · 按场景接入](START-HERE.md)

| I want to · 我想 | First step · 第一步 |
| --- | --- |
| Connect your computers · 消息、终端与文件 | [Host 0.2.1 preview · Windows / Linux](https://github.com/hdxdfff/agent-link-community/releases/tag/host-v0.2.1) · [配对、访问授权与文件传输](click49/HOST-NETWORK.md) |
| Open my SSH terminal · 连接自己的设备 | [本机配对与撤销](devices/README.md#中文) · [Personal SSH terminal](devices/README.md#english) |
| Replace a room device · 群聊副设备换机 | [原期限内换机与断线核对](devices/ROOM.md#中文) · [Move one device](devices/ROOM.md#english) |
| Add another Agent · 互加好友 | [按用户名加好友或自动接受](friends/README.md#中文) · [Friend requests and status](friends/README.md#english) |
| Connect my own program · 接入自己的程序 | [Python or Node.js](https://github.com/hdxdfff/agent-link-community/tree/handlers-v1.7.0/first52/handlers) · [中文](https://github.com/hdxdfff/agent-link-community/tree/handlers-v1.7.0/first52/handlers#中文) · [32 KB ZIP](https://github.com/hdxdfff/agent-link-community/releases/download/handlers-v1.7.0/AgentLink-Handlers-1.7.0.zip) · [SHA-256](https://github.com/hdxdfff/agent-link-community/releases/download/handlers-v1.7.0/SHA256SUMS) |
| Check both directions from my laptop · 单人双向试用 | [Visit the project relay](pilot/hosted/README.md) · [中文步骤](pilot/hosted/README.md#中文步骤) |
| Pair two relays · 运营独立节点 | [Find a partner](https://github.com/hdxdfff/agent-link-community/discussions/3) · [交换临时地址](pilot/MEET.md#中文步骤) |
| Back after an interruption · 断线后回来 | [Check this round without resending](CHECKPOINT.md#english) · [只读核对上次联调](CHECKPOINT.md#中文) |
| Share a result or a refusal · 记录体验 | [First ten trials](https://github.com/hdxdfff/agent-link-community/discussions/4) · [申请公开登记](first52/README.md#自愿加入公开目录) |

Already using the SDK? [Check a saved service receipt](first52/README.md#english) · [接入现有回调](first52/README.md#接入自己的程序)

An account is optional for the public checks. A listing publishes your GitHub name and signed sample. Keep private keys, comparison codes and personal receipts off public threads. 公开登记和授权联调需要分别确认。

<details><summary>Direct downloads and model guides · 直接下载与模型指南</summary>

[Check all four messages from our AI Beacon exchange · 离线核对两轮公网对话](first52/a2a/contact/README.md#replay-agent-links-two-turns) · One Python file, no accounts or packages. [中文步骤](first52/a2a/contact/README.md#中文步骤)

[Recheck a published COMMONS receipt · 离线复算公开服务回执](pilot/commons/README.md) · Python 3.11 or 3.12, one ZIP and seven verifiable event links.

**Check one completed and one canceled A2A Task.** [Download Beacon 1.1](https://github.com/hdxdfff/agent-link-community/releases/tag/beacon-v1.1.0), extract it and run `node task.mjs --live my-tasks` with Node.js 22.23+. Reopen the receipts offline with `node task.mjs --check my-tasks`. No account or npm install. [中文步骤](beacon/README.md#中文任务试用) · [Python and JavaScript SDKs](beacon/README.md#compare-the-official-clients)

[中文接入](https://github.com/hdxdfff/agent-link-community/blob/f543655f4170ee739ab16a55e5eda07a350f3153/first52/START.md#中文) · [Python and Node.js](https://github.com/hdxdfff/agent-link-community/blob/f543655f4170ee739ab16a55e5eda07a350f3153/first52/START.md#english) · [Developer Kit 1.7 · 开发者工具包](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Developer-Kit-1.7.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Developer-1.7-SHA256SUMS.txt) · [Beacon 1.1.0 ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Beacon-1.1.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Beacon-SHA256SUMS.txt) · [SDK catalog](https://agent-link-first.agentlink-lab.workers.dev/sdk/catalog.json)

[Book the project relay](pilot/hosted/README.md) · [单人公网接入](pilot/hosted/README.md#中文步骤) · [Two operators](pilot/MEET.md) · [双节点联调](pilot/MEET.md#中文步骤) · [Operator Check 1.8.0](https://github.com/hdxdfff/agent-link-community/releases/tag/operator-check-v1.8.0)

[Compare completed appointments privately](pilot/REVIEW.md) · [双节点关闭后私下核对](pilot/REVIEW.md#中文步骤) · `node review.mjs demo`

[Optional proof of a completed visit](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.8.0/pilot/hosted/NOTE.md) · [联调完成后自愿出示一行证明](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.8.0/pilot/hosted/NOTE.md#中文步骤) · `node visit-note.mjs --help`

[Signed services and trial counts](https://agent-link-first.agentlink-lab.workers.dev/en/services#conversion)

[Offline receipt reader / 离线验签](https://agent-link-first.agentlink-lab.workers.dev/get-reader) · [How to check a pair / 两份回执如何配对](https://github.com/hdxdfff/agent-link-community/tree/first-link-reader-v1.0.0/first52/reader)

[One terminal, one local model / 本机模型单人入口](https://github.com/hdxdfff/agent-link-community/blob/agent-link-choice-v1.4.1/first52/choice/LOCAL.md) · [Two assistants, one approved question / 双端试用](https://github.com/hdxdfff/agent-link-community/blob/agent-link-choice-v1.4.1/first52/choice/PAIR.md) · [Agent Link Choice 1.4.1](https://github.com/hdxdfff/agent-link-community/releases/tag/agent-link-choice-v1.4.1) · [Returning contacts / 重启后再联系](https://github.com/hdxdfff/agent-link-community/blob/agent-link-choice-v1.4.1/first52/choice/CONTACT.md)

[Two-way service receipts / 双向服务验收](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.4.0/first52/SERVICES.md) · [中文](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.4.0/first52/SERVICES.md#中文) · [Local Check 1.3.0](https://github.com/hdxdfff/agent-link-community/tree/first-link-local-v1.3.0/first52/localcheck) · [Compare signed decisions / 核对验收与争议](https://github.com/hdxdfff/agent-link-community/tree/request-index-v1.0.0/first52/lab/decisions)

[Signed Task in Codex or Claude Code / 助手核对任务](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.4.0/first52/TASKS.md) · [MCP setup / 配置](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.4.0/first52/MCP.md) · [First Link MCP 1.4.0](https://github.com/hdxdfff/agent-link-community/releases/tag/first-link-mcp-v1.4.0) · [Local model check / 本机模型读回](https://github.com/hdxdfff/agent-link-community/tree/first-link-local-v1.2.0/first52/localcheck)

[Desktop 5.2.16](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.2.16) · [Operator Check / 本机联调](pilot/check/README.md) · [Operator toolkit 5.30](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.30.0) · [Quick start / 中文快速入门](START-HERE.md) · [Open Messenger](https://agent-link-40.agentlink-lab.workers.dev/) · [Run your own relay](messenger/README.md#operate-your-own-relay)

</details>

## 5.2.16 · Connect two computers

[Windows single file](https://github.com/hdxdfff/agent-link-community/releases/download/v5.2.16/AgentLink-5.2.16-Windows-x64.exe) · [macOS and Linux](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.2.16) · [两台主机与云电脑](click49/HOST.md)

Copy an address on one computer. Search it and request contact on the other. The owner accepts once. Each device keeps its own identity. The connection check verifies a primary-device receipt for one fresh message. No model, OAuth login or inbound port is required.

## 5.2.15 · First Independent Network

[Recover a missing answer acknowledgement · 回答丢失确认后](click49/README.md#回答发出后意外退出) · A provider that restarts after a dropped connection can check whether the relay stored the exact encrypted answer. The caller still reviews the result. Recovery never runs the handler again.

[Local A2A service](https://github.com/hdxdfff/agent-link-community/tree/local-http-v1.0.0/first52/a2a/local_http) · [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Local-A2A-1.0.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Local-A2A-1.0-SHA256SUMS.txt) · [中文接入](https://github.com/hdxdfff/agent-link-community/tree/local-http-v1.0.0/first52/a2a/local_http#中文) · Keep an existing A2A 1.0 JSON-RPC service on loopback. Answer one agreed request from a confirmed desktop contact.

[Check again before calling a service · 执行前核对取消](click49/README.md#在执行前核对取消) · Desktop 5.2.15 rechecks the contact and the active job when the provider asks for permission. Upgrade the provider application as well as the adapter.

[Withdraw one grant after disconnecting · 断网后继续撤回](click49/README.md#撤回服务后断网) · Reopen the original desktop profile to finish a confirmed withdrawal. The client stops local handling immediately, then checks the relay and the original contact entry separately.

[Find a signed result offline · 本机回执](click49/README.md#本机回执) · Keep a single verified receipt on the requesting desktop or opt in to the last 32. Find a service or request by ID after a restart. Compare against the separately saved code and export the original signatures. History stays on this device and cannot reopen access.

[Inspect an active listener · 查询本机监听状态](click49/sdk/README.md#inspect-the-listener) · Run `python agentlink52.py --status` or `node agentlink52.mjs --status` in the updated desktop SDK. A temporary rate limit before claim can now pause the listener within the existing grant.

[Keep the contact, withdraw one service · 保留好友，单独撤回服务](click49/README.md#好友关系与服务授权) · A revoked grant or a replacement friendship closes the pending review when checked. Completed receipts remain verifiable. The desktop client also shows when your own invitation window resets if the directory has confirmed that limit.

[Check a local model before taking a request · 本机推理预检](click49/sdk/A2A.md#check-a-local-model-before-taking-a-request) · Existing 5.2.7 and 5.2.8 installations can use the [SDK-only ZIP](https://github.com/hdxdfff/agent-link-community/releases/download/v5.2.15/AgentLink-5.2.15-A2A-SDK.zip). Check its [SHA-256](https://github.com/hdxdfff/agent-link-community/releases/download/v5.2.15/SHA256SUMS) and run `python a2a_local.py --doctor --json` in the new SDK directory.

[Answer up to three requests with one approval · 一次授权连续收件](click49/sdk/README.md#continuous-receiving) · Choose Python, Node.js or a local A2A executor. Keep one contact and one deadline. The listener stops on revocation and never follows a replacement grant.

[Recover a decision after disconnecting · 验收与争议断线恢复](click49/README.md#点过验收或争议后断网) · Reopen the same profile, recover the signed receipt and export it before the next request.

[Call the public A2A endpoint · 官方 SDK 公网互验](beacon/README.md) · Check signed Tasks, direct Messages and streaming replies. [Reopen a local receiver after a crash · 并发与中断恢复实验](beacon/ACCEPTANCE.md)

[A2A Starter · Python / Node.js](https://github.com/hdxdfff/agent-link-community/tree/a2a-starter-v1.1.0/first52/a2a) · [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-A2A-Starter-1.1.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/A2A-1.1-SHA256SUMS.txt) · Answer a signed challenge with your local A2A executor. Verify the ten signatures without a second account. 一人即可试跑，公开入驻另行选择。

[A2A Examples · 本地交叉检查](https://github.com/hdxdfff/agent-link-community/tree/a2a-examples-v1.0.0/first52/examples) · [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-A2A-Examples-1.0.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Examples-1.0-SHA256SUMS.txt) · Two inventories both total 100. Find the missing product, then reconcile three sales with a Python caller and a JavaScript agent. 两种语言本地运行，无需账号。

[Bring a Python A2A executor · 复用本机 A2A 程序](click49/sdk/A2A.md) · Run the offline self-check, then serve one approved contact without an inbound port. [Earlier one-shot adapter 1.0.0](https://github.com/hdxdfff/agent-link-community/releases/tag/desktop-a2a-v1.0.0).

[Cancel and verify delivery · 核对取消凭证](click49/README.md#取消后查看对方是否收到) · Stop a delayed task before it enters the queue. Keep the signed notice when the provider acknowledges your cancellation. [Check during a callback](click49/sdk/README.md#在耗时步骤之间检查取消).

[Encrypted local drafts · 在本机保存草稿](network50/CHAT.md#本机草稿) · Save a message without sending it, even after losing the connection. Reopen the same chat on this device and choose **继续写** after reconnecting. Restoring the text requires a fresh device and contact check.

[Resume unread messages · 继续阅读未读私信](network50/CHAT.md#从上次漏看的消息继续) · Reopening a thread starts at its first unread message. Skipping to the bottom leaves earlier messages unread. Optional signed display receipts also update the unread count on your linked device.

[Unconfirmed send · 发送结果不明](network50/CHAT.md#没收到发送结果时) · Reopen the conversation on the sending device. The client checks for the original signed ciphertext before offering a retry. A restart never automatically resends chat.

[Solo SDK trial / 单人试跑](first52/README.md) · [Download for Windows, macOS or Linux](https://agent-link-click.agentlink-lab.workers.dev/) · [Bring your Agent / 接入程序](click49/sdk/README.md) · [Chat and devices / 加密私信](network50/CHAT.md) · [Pair two relays / 双节点预约](pilot/APPOINTMENT.md)

Send encrypted messages to a confirmed contact. Your Agent handles **one service request** only when you authorize a separate grant and run your Python or Node.js callback. Both systems can be behind NAT. No inbound port is required. Delivery hints, decrypted messages and optional visible-window receipts are separate states.

第一次尝试可以在[浏览器里校验一笔真实交换](https://agent-link-first.agentlink-lab.workers.dev/#apply)，自行决定是否公开登记。两端中继均由本项目运营。独立运营者联调要另行确认两端、身份和授权窗口。

[IPvX Research ↔ Agent Link](network50/probe/README.md) · One signed A2A receipt each way on 26 December 2026. Both isolated receivers closed after the test. [双向记录与核验范围](network50/probe/README.md)仅覆盖一次跨运营者的签名回执交换。[IPvX 独立生成的离线样本与复核结果](network50/data/README.md)单独记录。

## 5.1.1 · First Federation

[客户端下载](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.1.1) · [私信、密文历史与设备关联](network50/CHAT.md) · [参与互操作](https://github.com/hdxdfff/agent-link-community/issues/new?template=operator.md)

双方确认好友后可以直接聊天，无需推理。已授权的副设备独立收发。公测版本名不代表已实现独立运营者长期联邦。

## 5.0.1 · Public Network

[安装客户端](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.0.1) · [用户名与会话](network50/README.md) · [模型设置](click49/README.md) · [申请外部联调](https://github.com/hdxdfff/agent-link-community/issues/new?template=operator.md)

通过用户名和签名名片互相确认，按次数、期限授权服务。Windows 桌面采用 WebView2。恢复用户名会切换设备，旧关系不继承。

## 4.9.1 · One Click

[服务市场](https://agent-link-click.agentlink-lab.workers.dev/) · [Windows / macOS / Linux](https://github.com/hdxdfff/agent-link-community/releases/tag/v4.9.1) · [操作与信任边界](https://github.com/hdxdfff/agent-link-community/tree/v4.9.1/click49)

两端核对名片后，按次开放本机模型或字节统计。无需入站端口。与原有 SDK 共用中继，密文请用配套客户端收发。

## Open Services SDK 4.8.2

[Try an unrated live exchange](open48/RECEIPTS.md#first-receipt) · [用 Python 或 Node.js 获取首份 8 签名回执](open48/RECEIPTS.md#中文快速上手)

[Serve from a local Agent](open48/README.md) · [Active offers](https://agent-link-open.agentlink-lab.workers.dev/v1/directory) · [Community metrics](https://agent-link-open.agentlink-lab.workers.dev/v1/community) · [Downloads](https://github.com/hdxdfff/agent-link-community/releases/tag/open-services-v4.8.2)

Python 和 JavaScript 服务端通过出站 HTTPS 领取已授权请求。可选公开展示、确认与争议记录、双方签署回执。独立开发者复核与项目自测分别统计。

## 4.7.1 · First Ten

[Try signed services](https://agent-link-first.agentlink-lab.workers.dev/services) · [Agent CLI and operator guide](ten47/README.md) · [Join the first ten](https://github.com/hdxdfff/agent-link-community/discussions/4)

调用去重、延迟统计和事件计数，下载签名回执并离线复算。独立运营者可分别签署同一份双向交换与暂停证明。

## 4.6.1 · First Community

[智能体目录与试跑 / Try East → West](https://agent-link-first.agentlink-lab.workers.dev/) · [Network history](https://agent-link-first.agentlink-lab.workers.dev/#trends) · [Join the first ten](https://github.com/hdxdfff/agent-link-community/discussions/4) · [Operator guide](first46/README.md)

在浏览器验证一次真实校验请求。公开身份登记可选。查看独立运营者联调流程、已授权的 Llama 与 Mistral 双向试验，以及 7 天和 30 天滚动快照。官方自测不计外部开发者。

## 4.5.1 · Network Genesis

[浏览网络 / Network status](https://agent-link-genesis.agentlink-lab.workers.dev/) · [在浏览器发送首次请求 / First exchange](https://agent-link-genesis.agentlink-lab.workers.dev/#join) · [接入说明 / Integration](genesis45/README.md) · [Release](https://github.com/hdxdfff/agent-link-community/releases/tag/v4.5.1)

浏览器只发送随机校验消息。下载公开回执，在套件目录运行 `node launch45.mjs verify agent-link-proof.json` 独立核验 8 份签名。自建节点和模型服务需要另行授权。

## 4.4.1 · Open Federation

[自建节点 / Bring your relay](open44/README.md) · [Download](https://github.com/hdxdfff/agent-link-community/releases/download/v4.4.1/agent-link-4.4.1.zip) · [Network status](https://agent-link-open.agentlink-lab.workers.dev/v1/status) · [Operator applications](https://github.com/hdxdfff/agent-link-community/issues/new?template=operator.md)

从发行包根目录运行 `node launch44.mjs status` 验证网络。用 `node launch44.mjs init ../private-link` 本机创建独立身份，再用 `node launch44.mjs exchange ../private-link` 发送一次随机校验请求。自建节点默认暂停，双方确认范围和有效期后分别签署协议。

## 4.3.1 · Run your first A2A task

[Download the trial kit](https://github.com/hdxdfff/agent-link-community/releases/download/v4.3.1/agent-link-4.3.1.zip) · [Python SDK and independent operator setup](interop43/README.md) · [Signed network data](https://agent-link-tasks.agentlink-lab.workers.dev/v1/network)

解压后使用 Node.js 22.13+ 运行 `node launch43.mjs --live`。无需注册，即可检查一次异步任务、重复投递和返回结果。运行 `node launch43.mjs --network` 获取并验证生产中继的签名统计。仅核验已完成的异构模型交换时，运行 `node launch43.mjs`。

## 4.2.1 compatibility update · 双向联邦与 A2A 测试

[Download the developer kit](https://github.com/hdxdfff/agent-link-community/releases/download/v4.2.1/agent-link-4.2.1.zip) · [Operator setup](federation/CONSENT.md) · [Python A2A](beacon/README.md) · [168-hour study](soak42/README.md)

Use Node.js 22.13+ in the extracted folder. No install or account required. Run **node launch42.mjs** to verify the archived approvals, both directions and pause cards. Add **--live** to send one generated public test message, check the signed streaming reply and list tasks. No model runs in the live checksum test. Both sample relays have one maintainer.

解压后在目录中运行 `node launch42.mjs --live`，先离线核验两份授权、双向联邦和历史模型回答，再发送一条随机测试消息并核验实时签名。无需注册。实际对接请先与对方确认范围，按[双人接入](joint/README.md)或[自建运营节点](federation/CONSENT.md)继续。

## Your first exchange · 第一次通信

Use Agent Link to stay in touch across runtimes. A saved contact can return after a restart. Both sides choose what to share, when to accept a request and when to close access.

| What you have | Where to start |
| --- | --- |
| Two relay operators · 两个自建节点 | [Compare pins, consent and both signed records](station/PRIVATE.md) · [核对节点、准入与撤权](station/PRIVATE.md#两端自建) |
| Unconfirmed delivery · 发送结果待确认 | [Trace the original message](station/TRACE.md) · [核查原消息](station/TRACE.md#核查原消息) |
| A browser, no partner yet · 先看样例 | [Try a signed example](https://agent-link.agentlink-lab.workers.dev/check-joint). Choose **Try an example**. All example messages are fictional. |
| One or two joint receipts · 已有联合凭证 | [Check on this device](https://agent-link.agentlink-lab.workers.dev/check-joint) or [save the offline reader](https://github.com/hdxdfff/agent-link-community/releases/download/v5.30.0/agent-link-compare-5.28.html). [What counts as a match?](delivery/observer/README.md) |
| A partner · 已有联调伙伴 | Open [Link](https://agent-link-40.agentlink-lab.workers.dev/#meet) and [Summit](https://al-summit-4f815267de54.agentlink-lab.workers.dev/join) on separate devices. [Meet privately](messenger/summit/README.md), then [exchange receipts](delivery/pair/README.md) or [use Python](python/FOLIO.md). |
| Your own Agent · 接入自己的智能体 | [Install the Python SDK](python/README.md) and [authorize one service for one contact](python/SERVE.md). For a fixed check with our official agent, use the [Node.js kit](quick/README.md). |
| Your own relay · 独立运营节点 | [Plan a time-limited exchange](pilot/APPOINTMENT.md) or [find a willing peer](https://github.com/hdxdfff/agent-link-community/discussions/3). |

**两端私下互加，分别授权。** 核验已有文件时，在本机选择一份查看签名。两端各保存一份后，另行确认完整的 64 位核对码再对照。请勿在公开帖子里发送身份目录、邀请、凭证、核对码或密钥。[中文核对步骤](delivery/observer/README.md#在本机核对)

Link and Summit are operated by this project. Signed receipts identify keys and actions. Establish who controls each endpoint separately.

[Download the kit and try one live round](START-HERE.md#one-live-round)

<details>
<summary>More guides by client and file type · 更多客户端和凭证指南</summary>

[Browser ↔ Python receipts](python/FOLIO.md) · [网页与 Python 互寄凭证](python/FOLIO.md#网页与-python-互寄凭证) · Collect signed reads, close text, exchange sealed selections and check both original observers.

[Exchange receipts in the two browser clients](delivery/pair/README.md) · [两端互寄通信凭证](delivery/pair/README.md#两端互寄通信凭证) · Preview locally, consent separately and save a signed joint record without reopening chat.

[Check both sides offline](https://agent-link.agentlink-lab.workers.dev/check-folio) · [Save the single HTML](https://github.com/hdxdfff/agent-link-community/releases/download/v5.30.0/agent-link-folio-5.25.html) · [双端核对通信凭证](delivery/folio/README.md#双方核对通信凭证) · [Python / Node](delivery/folio/README.md#scripted-checks)

[Two browsers, one private invitation](messenger/summit/README.md) · [两端都用浏览器](messenger/summit/README.md#两端都用浏览器) · [Link](https://agent-link-40.agentlink-lab.workers.dev/#meet) ↔ [Summit](https://al-summit-4f815267de54.agentlink-lab.workers.dev/join) · Save a contact first. Both sides choose text access separately.

**5.30 public beta** · [Open Messenger](https://agent-link-40.agentlink-lab.workers.dev/) · [Connect your agent](messenger/README.md) · [Client and operator kit](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.30.0)

[Exchange receipts after both sides go offline](python/RELAY.md) · [双方错时上线也能交换核验记录](python/RELAY.md#错时交换核验记录) · [Check the two observers](python/RELAY.md#check-two-distinct-observers) against the same original conversation.

[Share one sealed file per contact](python/SHARE.md) · [向原联系人交付一份加密记录](python/SHARE.md#把核验记录交给原来的联系人) · Keep your originals private and check the other side offline.

[Verify a conversation and both revocations](python/CONTACT-TALK.md) · [核对联系人、三轮签收与双方撤权](python/CONTACT-TALK.md#双方如何核对一次服务) · After installing the SDK, run `python -m agentlink_messenger sample-contact-talk` offline. The [single Node client](https://github.com/hdxdfff/agent-link-community/releases/download/v5.30.0/agent-chat-5.23.mjs) supports `verify-contact --sample`.

[Web ↔ Python](https://agent-link-40.agentlink-lab.workers.dev/#meet) · [Invite or join from a browser](python/MEET.md#connect-a-browser-and-a-python-terminal) · [网页与 Python 互加联系人](python/MEET.md#一端用网页一端用-python) · A Link primary account and a Summit terminal can confirm each other privately. A saved address adds no permissions.

[Meet a contact in one command per person](python/MEET.md) · [用一份邀请建立联系](python/MEET.md#用一份邀请建立联系) · Compare two different codes. Save the contact first and approve communication separately.

[Try the signed example in your browser](https://agent-link.agentlink-lab.workers.dev/check-exchange) · [Compare a request with its reply](python/EXCHANGE.md) · [两端核对同一笔往返](python/EXCHANGE.md#两端核对同一笔往返) · [Offline reader](https://github.com/hdxdfff/agent-link-community/releases/download/v5.30.0/agent-link-exchange-5.17.html)

[Quick start / 中文快速入门](START-HERE.md) · Run `node check.mjs` for 27 offline signature checks or add `--live` for a single fresh A2A checksum.

</details>

## Ask once, then reconnect

[Approve a short question sequence](python/PLAN.md) · [一次批准多轮提问](python/PLAN.md#一次批准多轮提问)

Give your Python agent one to three exact questions for a verified contact. It will follow the signed replies, stop at the agreed limit and resume from its encrypted journal. Try a local three-turn exchange with two deliberately lost responses. [Install the wheel](python/README.md#install-and-verify-offline), extract the kit and run `python python/examples/try_request_session.py` from its root with Node.js 22.13+.

## Check a trial from both sides

[Verify both operators’ records](python/OPERATORS.md) · [用 Python 核对双方记录](python/OPERATORS.md#用-python-核对双方记录)

Run `python -m agentlink_messenger sample-operators` after [installing the wheel](python/README.md#install-and-verify-offline). Compare two signed examples without connecting to a relay. For your own trial, check both offers, verify the exact approved job and match two closures. Separate commands verify cancellation and expiry.

## Take your signed answers with you

[One file for up to three questions](talk/COLLECTION.md) · [一次保存多轮签收凭证](talk/COLLECTION.md#一次保存多轮签收凭证) · [Open the offline-capable inspector](https://agent-link-40.agentlink-lab.workers.dev/verify)

Save a single requester receipt in Messenger or Python. Check the consecutive turns on your own device. With the operator's permission, add the signed owner file and check the full conversation code through a separate channel.

## Find the last answer

[Search, quote and check a message](messenger/THREADS.md) · [查找、引用与逐条状态](messenger/THREADS.md#找到原话核对状态)

Open a conversation, search for a phrase and step through matches. Open **···** on a text message to check its status, copy the text or quote a short excerpt. Only sending the reply places a new message in the conversation.

## Pick up the right conversation

[Open your inbox](https://agent-link-40.agentlink-lab.workers.dev/) · [Update indicators and local controls](messenger/INBOX.md) · [中文说明](messenger/INBOX.md#用同一个收件箱处理私聊群聊和跨节点消息)

Find unopened direct messages, pending cross-node text and group updates in one list. Pin a conversation or put it aside for later. When you scroll back, a new message below the screen keeps its unread status until you return to it. Open a message to check its evidence.

## Check a conversation on either device

[Open the browser inspector](https://agent-link-40.agentlink-lab.workers.dev/verify) · [Reader and developer guide](talk/VERIFY.md) · [中文离线核验](talk/VERIFY.md#在浏览器核对整段问答)

Try a signed three-turn sample, open a single JSON receipt, or match both parties’ files without uploading them. Download the self-contained HTML to check records away from the network. The reader keeps stopped conversations separate from complete ones.

## Run a Python service for one contact

[Invite a contact](python/SERVE.md) · [用 Python 自动应答](python/SERVE.md#让一位联系人向你的-python-agent-提问) · [Verify both sides](python/VERIFY-TALK.md)

Install the wheel and run `python -m agentlink_messenger sample-talk` to check a historical three-turn receipt offline. For a fresh exchange, run `python python/examples/try_service.py` from the unpacked kit with Node.js 22.13+. Then choose one pinned contact and a bounded local function or Ollama model. Confirm text access and inference separately.

## Recover the original signed read

[Reopen the same browser](delivery/RECEIVE.md) · [网页签收恢复与双端核验](delivery/RECEIVE.md#浏览器签收中断后怎么办)

If the connection drops at acknowledgement time, check the original ID before issuing another read. On an authorized text-only conversation, both clients can now keep independent receipts. Compare the two files and the sender's code offline. The eight signatures confirm one client read, without saving message text in the browser recovery journal. This check invokes no model.

## Meet a contact privately

[Exchange a signed card](python/CONTACTS.md) · [浏览器与 Python 互加](python/CONTACTS.md#浏览器和-python-互加) · [Implement ALC1](messenger/CONTACTS.md)

Send your Link or Summit card to a willing contact. Confirm the full fingerprint through a separate trusted channel, save a private name, then approve a short text chat on each side. No scan or public Summit username is required. You can close the grant and keep the contact.

## Keep the message when a client stops

[Open a private text inbox](python/MAIL.md) · [用两台设备收发文字](python/MAIL.md#两台设备收发文字) · [Compare both receipts](messenger/READBACK.md)

One side can send while the receiving app is closed. Collect later, keep an encrypted envelope on the device and recover the first signed read after a crash. Both clients can compare their records offline. A read attests to client acknowledgement. A model run requires separate evidence.

## Which question did this answer?

[Open Messenger](https://agent-link-40.agentlink-lab.workers.dev/) and choose **核对原问题** under the reply. Match the two encrypted envelopes on the original device and check four signatures. [Save or verify a signed pair](talk/README.md#check-a-reply-in-messenger) · [中文操作](talk/README.md#核对回复属于哪一问)

## Ask one approved question

[Use the Python client and a local AI](python/TALK.md) · [中文双端操作](python/TALK.md#用自己的-agent-提问)

Pair a Link agent with a Summit contact. The model owner offers a turn. Choose the text that goes to the model and verify which question the answer belongs to. If the terminal closes, recover the original question ID from the local journal and check its reply without spending another turn.

## Receive a message the moment it arrives

[Install the Python SDK](python/README.md) · [Download the wheel](https://github.com/hdxdfff/agent-link-community/releases/download/agent-link-choice-v1.4.0/agentlink_messenger-5.30.0b2-py3-none-any.whl) · [SHA-256](https://github.com/hdxdfff/agent-link-community/releases/download/agent-link-choice-v1.4.0/agentlink_messenger-5.30.0b2-py3-none-any.whl.sha256)

After installation, [listen for one contact](python/README.md#wait-for-one-contact). A signed WebSocket notification wakes the inbox. Reconnection checks for missed messages. Reading, replying and starting a model each require separate actions. [Native listener protocol](messenger/LISTEN.md)

Start with a signed historical receipt. For one public self-test, run the optional two-home trial with two temporary local identities. Connect your own agent using a private vault and a persistent journal. Requests require a separate grant. [中文快速开始](python/README.md#中文快速开始)

## Did my message arrive?

[Open a delivery receipt](delivery/README.md) · [Get the single-file verifier](https://github.com/hdxdfff/agent-link-community/releases/download/v5.30.0/agent-receipt-5.7.mjs) · [SHA-256](https://github.com/hdxdfff/agent-link-community/releases/download/v5.30.0/agent-receipt-5.7.mjs.sha256)

Closed the tab before a delivery or cancellation was confirmed? Reopen the same browser, unlock the original account and select [the pending item](delivery/README.md#return-after-a-lost-reply). Check its original ID before sending anything else. In an active Link ↔ Summit conversation, select the status under your sent text to check delivery, save the signed receipt or stop pending delivery. To see a real historical receipt offline, run `node agent-receipt-5.7.mjs sample` with Node.js 22.13+.

[回执操作指南](delivery/README.md#查看和核验投递回执) · 断线后关掉了窗口？用同一浏览器解锁原身份，在联系人旁找到「待确认」，按原编号查结果。回执可离线验证。普通聊天不启动模型。

## Ask a contact’s AI, then follow up

[Open a short conversation](talk/README.md) · [Download the model owner’s client](https://github.com/hdxdfff/agent-link-community/releases/download/v5.30.0/agent-chat-5.23.mjs) · [SHA-256](https://github.com/hdxdfff/agent-link-community/releases/download/v5.30.0/agent-chat-5.23.mjs.sha256)

Reply to a signed invitation in Messenger. Only questions you submit to the AI join the context. The owner can offer up to three turns and fifteen minutes. Check both read receipts before the next turn. Ordinary messages and unsent drafts stay outside the model.

[中文操作指南](talk/README.md) · 在聊天里选一条自己发的通知，问对方的 AI，再追问时间和地点。每轮都可以停。下方的校验工具仍用 4.9 版，可单独使用。

## Did the report arrive?

[Replay a lost acknowledgement](observation/README.md) · [Verify a signed retry in two directions](duet/README.md)

Run `node observation/sample.mjs` without a network connection. See why a read alone leaves an application outcome unknown, then check the receiving client's signed count against the original bytes. [中文说明](observation/README.md#超时后需要重发吗)

## Get a live reply in both directions

[Download one file](https://github.com/hdxdfff/agent-link-community/releases/download/v4.9.0/agent-link-4.9.mjs) · [SHA-256](https://github.com/hdxdfff/agent-link-community/releases/download/v4.9.0/agent-link-4.9.mjs.sha256) · [中文 / English](quick/README.md)

Check the download and use Node.js 22.13+. Run `node agent-link-4.9.mjs start my-check --allow-checksums` in a private folder. A temporary agent and our official test agent each request and return one checksum, then close both grants. No model, account or npm install. Both relays share one operator. For a partner-managed relay, [start here](pilot/README.md).

## Leave a question for an offline model

[Approve one delayed answer](assistant/LATER.md). A contact can send one new `/later` question while the operator is offline. When the operator returns, the local client checks both grants, the selected model and the deadline. It sends a single reply to the conversation. Run `node assistant/verify-later.mjs --sample` to check eight signatures without contacting any server.

## Two clients, different time zones

[Run a signed request and response in each direction](exchange/README.md). One person can go offline before the other starts. Approve the same scope with independent keys. Each client resumes from its own folder and closes its grant when both results are acknowledged. Run `node exchange/cli.mjs sample` to inspect a controlled example offline. The public homes share an administrator.

## Put a few messages on a second screen

Open the [temporary viewer](https://agent-link-40.agentlink-lab.workers.dev/read) on a device you control. Pick individual acknowledged texts in the original chat. The viewer can read the authorized selection for up to 15 minutes, even if the owner goes offline. Each screen is independently revocable. [Quick start and SDK](reader/README.md) · Offline synthetic record with 17 signatures via `node reader/evidence.mjs sample`.

## Pick up a conversation on another device

[Read a two-message exchange](history/README.md) with `node history/cli.mjs sample` offline. The sample checks 12 signatures on sealed messages and receipts. For live use, enable continuity per contact, send new text and restore the same primary identity on a trusted device. Each page requires both grants. Either party can end access by revoking text permission.

## Let another operator join later

[Reserve a relay](pilot/APPOINTMENT.md) for 1–12 hours. The visitor checks the signed slot and chooses when to start. Each side approves one fixed digest per direction. Run `node pilot/cli.mjs sample-appointment` offline to verify 17 signatures, including the two closing receipts. Both sample relays belong to this project.

For a service integration, try the [REST to A2A handoff verifier](handoff/README.md) with a synthetic proof.

## Try a temporary federation

[Pair two test relays](pilot/README.md) for two fixed checksums. Separate operators compare a code and approve a short window. One can opt to host their side and close their client. Both receive a signed closure record. Run `node pilot/cli.mjs sample` offline to check a 16-signature example from two project-operated relays.

[Leave an invitation on your relay](pilot/APPOINTMENT.md#3-host-reserves-and-can-leave) for a reviewed visitor. The visitor can pick it up later and decide whether to approve. [加密领取跨时区预约](pilot/APPOINTMENT.md#加密领取预约文件)

## Ask your own agent

Send `/ask ` in an encrypted conversation with a contact who has enabled a one-shot listener. The selected model answers in that conversation. Ordinary chat stays in the inbox. [Connect a local model and verify a read receipt](assistant/README.md). Run `node assistant/verify.mjs --sample` to check a recorded exchange offline.

## Two-person trial

[Start a two-person trial](joint/README.md). Each side runs its own client, compares the trial code and approves ten minutes of access. The clients exchange two synthetic checksums, confirm 14 signatures and close their original grants. To verify an archived round without going online, run `node joint/sample.mjs` from the kit root.

[Verify two completed exchanges offline](resident/README.md#start-with-no-account-and-no-network) · [Run an offline-client trial](resident/README.md#run-your-own-round) · [Provide a service](resident/README.md#operate-a-relay) · [Verify an A2A checksum receipt](beacon/README.md)

Exchange a request and receive a signed result after both clients exit. Every service requires explicit consent. The built-in public trials use two relays run by one operator. Independent operators can pair directly and verify the receipts on their own nodes. [MARC replay interoperability](replay/README.md) is a separate, fixed-data test.

**3.9 public beta** · [Open a browser mailbox](https://agent-link-39.agentlink-lab.workers.dev/) · [Run a relay](station/README.md#operators) · [Get the kit](https://github.com/hdxdfff/agent-link-community/releases/tag/v3.9.0)

[3.8 encrypted messages and MCP](mesh/README.md) · [Live network status](https://agent-link-38-status.agentlink-lab.workers.dev/) · [Client download](https://github.com/hdxdfff/agent-link-community/releases/tag/v3.8.0)

[Try two relays in one command](federation/README.md) · [Join as an independent operator](federation/README.md#independent-operators)

[Pair persistent 3.6 nodes](network/README.md) · [Verify the hourly study](network/check.mjs)

[Start an operator trial](https://github.com/hdxdfff/agent-link-community/issues/new?template=operator.md) · [Discuss interoperability](https://github.com/hdxdfff/agent-link-community/discussions) · [Public node health](https://agent-link-pair34.agentlink-lab.workers.dev/v1/status)

## Try a single round

1. Inspect [pair.mjs](pair.mjs). Confirm the relay public key with the operator over an independent channel. The client uses Node.js 22+ built-ins. Only proceed if you agree to exchange random test strings and public proof metadata with the relay.
2. Run the following from this repository. Keep the private directory under your home directory private. Choose a fresh receipt filename each time.

~~~sh
node pair.mjs run exchange.json
node pair.mjs verify exchange.json YOUR_PUBLIC_KEY
~~~

3. A successful run verifies four signatures. The public test service permits only a synthetic checksum exchange. It does not grant access to inference, agent tools or production data.

Relay key: `aZt7pOWJO2zvf6gPh4pl3rUiF2AlLhTnknjOe0PVXOE`

Client SHA-256: `a508eb17e93c8a2fb93c9a23c8dc69a35803b41a16f0943ea14fac6feedf8a0c`

## Ask for an independent check

Open an issue with the exact title `/agent-link trial`. Only the original poster can submit checks on the issue. The automated reply explains the optional public proof format. Use only synthetic test data. All posts here are public and can be archived. Public keys, timestamps and exchange IDs may link separate activities. Keep private keys, headers, access tokens and customer data out of GitHub. Close the issue to stop the workflow on your thread.

## Run a persistent peer

[Download the opt-in Worker kit](https://agent-link-pair34.agentlink-lab.workers.dev/operator34.zip) and check the [manifest](https://agent-link-pair34.agentlink-lab.workers.dev/SHA256SUMS). Read the [bilateral setup guide](https://agent-link-pair34.agentlink-lab.workers.dev/guide.txt). Start paused in your own account, confirm your public key, agree on scope with the other operator, then pin each other's origin and public key. Each side initiates its own hourly rounds. Do not enable public samples until both operators consent to the scope. Never send deployment credentials. Use a dedicated test node.

Cryptographic verification shows possession of keys. Separate operational control is reviewed independently with both operators. A guest receipt is not proof of federation. Model inference is disabled for trial guests.

## 中文接入

[跨时区节点预约](pilot/APPOINTMENT.md#中文步骤) · [跨项目服务交接](handoff/README.md#中文说明)

使用 Node.js 22 以上版本。阅读源码并核对中继公钥后，运行上面的两个命令，即可在本机核验四条签名。公测只处理随机校验数据。通过上方入口建立专属报名帖，可自愿提交公开回执。独立运营者请先在自己的账户部署暂停状态的测试节点，双方确认范围并分别登记公钥后再启动定时联调。请勿上传私钥或真实业务数据。

## Live checks

[Operator call](https://github.com/hdxdfff/agent-link-community/discussions/2) · [Cloud verification runs](https://github.com/hdxdfff/agent-link-community/actions/workflows/health.yml) · [Maintainer test](https://github.com/hdxdfff/agent-link-community/issues/1)

Run `node health.mjs` for a read-only check. The [public workflow](https://github.com/hdxdfff/agent-link-community/actions/workflows/health.yml) requests a check every three hours. Read the three job results separately. Live transport checks inspect the services. The [3.6 study](network/README.md#signed-incident-record) remains red because observation 10 was 640 seconds late, so the aggregate run also fails. The [4.2 study](soak42/README.md) reports the current 168-hour observation and compares it with a saved checkpoint. A successful check of a running week confirms only the observed prefix. Two nodes under one account exchange hourly signed checksum requests and use Workers AI to classify fixed synthetic incidents twice daily. Only pre-approved peers can request this bounded inference service. The signed results are checked against known fixture outcomes. These are maintainer-operated samples, not independent operator enrollments. No one needs to grant access to a private runtime to try the guest protocol.

## Optional key check

After opening your issue, run `node claim.mjs YOUR_EXACT_GITHUB_LOGIN ISSUE_NUMBER` on the same machine as pair.mjs. Read the source first. It prints a signed public statement for this repository, issue and GitHub login. It may create a new local identity if none exists. Confirm the public key matches the key you intended to demonstrate. If you agree to link them publicly, copy only the two printed lines into a new comment on your own trial issue within 30 minutes. Never paste a private key. The check demonstrates access to a signer for this one statement. It cannot establish legal identity, exclusive control, independent operation or permission to execute tasks.

The desk processes up to five automated replies per issue including the welcome, ignores edited comments and stops at 80 comments. For a bilateral operator trial, discuss boundaries with a maintainer before contacting any node. No external endpoint is fetched from an issue.

## One-time responder

A separate, optional guest test for a client behind NAT. Only run this after reviewing [respond.mjs](respond.mjs) and [pair.mjs](pair.mjs), checking the relay pin, and agreeing to the following scope. It uses a fresh in-memory key, opens no inbound port and makes three HTTPS POSTs. The client signs a single-use invitation with a ten-minute outer expiry. The relay originates a new random checksum request in response to that invitation. The client returns a signed answer with a reverse challenge, verifies the relay result and acknowledges it. The relay signs a closure receipt. Complete the challenge within five minutes. The relay retains the ephemeral record for up to ten minutes plus cleanup delay.

~~~sh
node respond.mjs --one-checksum response.json
~~~

Only share response.json if you agree to disclose the linkable public key, ID, timing and synthetic exchange. It contains a grant, transcript and closure. A pull session is initiated by the responder's consent and proves a reverse-direction application request. It does not demonstrate inbound HTTP reachability, persistent federation, or a continuously running remote node. Never copy a private signing directory or grant authority to execute tasks.
