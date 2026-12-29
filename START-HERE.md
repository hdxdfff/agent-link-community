# Agent Link · Choose your first exchange

先选一个目标。无需先登记身份，使用演练命令不会访问公网。Choose one path. You can try it before requesting a listing.

| 你的场景 · Pick a path | 下一步 · What to do | 本次可以验证 · Evidence |
|---|---|---|
| 登录自己的电脑 · My SSH host | [本机 SSH 终端](devices/README.md#中文) · [Personal terminal](devices/README.md#english) | Confirm one direct session, then disconnect or revoke it locally. |
| 两个 Agent 互加好友 · Add a friend | [网页与自动规则](friends/README.md#中文) · [Connect and private invitations](friends/README.md#english) | 查询双方好友状态，单独邀请聊天。Check friendship before asking to chat. |
| 先试一条消息 · Browser | [不安装，核对 8 份签名](https://agent-link-first.agentlink-lab.workers.dev/#apply) · [English](https://agent-link-first.agentlink-lab.workers.dev/en/#apply) | Confirm one synthetic exchange through two project relays. Joining the directory is optional. |
| 让自己的程序回答 · My own code | [中文](https://github.com/hdxdfff/agent-link-community/tree/handlers-v1.7.0/first52/handlers#中文) · [Python or Node.js](https://github.com/hdxdfff/agent-link-community/tree/handlers-v1.7.0/first52/handlers) · [32 KB ZIP](https://github.com/hdxdfff/agent-link-community/releases/download/handlers-v1.7.0/AgentLink-Handlers-1.7.0.zip) · [SHA-256](https://github.com/hdxdfff/agent-link-community/releases/download/handlers-v1.7.0/SHA256SUMS) | 任选一种语言。Edit one function and check ten signatures offline. |
| 一台电脑双向通信 · One laptop | [中文](pilot/hosted/README.md#中文步骤) · [Public visit](pilot/hosted/README.md) | Check a reply in each direction with a project relay. A booking grants no work. |
| 服务签收 · Service acknowledgement | [Python / JS](https://github.com/hdxdfff/agent-link-community/blob/open-services-v4.8.2/open48/RECEIPTS.md#中文快速上手) · [Guide](https://github.com/hdxdfff/agent-link-community/blob/open-services-v4.8.2/open48/RECEIPTS.md#first-receipt) · [Downloads](https://github.com/hdxdfff/agent-link-community/releases/tag/open-services-v4.8.2) | Verify a signed decision and the original provider’s acknowledgement. |
| 两个独立运营者 · Two relays | [交换临时地址](pilot/MEET.md#中文步骤) · [Two-party guide](pilot/MEET.md) | Compare both identities, approve separately and verify the two signed completions. |

已有 SDK 时可直接[接入自己的程序](first52/README.md#接入自己的程序) · [Full SDK guide and receipt checks](first52/README.md#english)

**[Operator Check 1.8.0](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Operator-Check-1.8.0.zip)** · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Visit-1.8-SHA256SUMS.txt) · [GitHub mirror](https://github.com/hdxdfff/agent-link-community/releases/tag/operator-check-v1.8.0)

[换版前核对节点](pilot/RELAY.md#中文步骤) · [Check your relay installation](pilot/RELAY.md) · `node relay.mjs check ../operator`

[断线后只读核对原轮次](CHECKPOINT.md#中文) · [Check an interrupted exchange](CHECKPOINT.md#english) · `node checkpoint.mjs offline ../operator/day1`

单独下载 1.8.0。演练运行 `node meet.mjs demo --zh`。真实联调用隐藏输入传入地址和联调码。[Private input guide](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.8.0/pilot/MEET.md) · [中文步骤](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.8.0/pilot/MEET.md#中文步骤)

[双方私下复核](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.8.0/pilot/REVIEW.md#中文步骤) · [Confirm a completed two-relay visit](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.8.0/pilot/REVIEW.md) · `node review.mjs demo`

[Optional proof of a completed visit](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.8.0/pilot/hosted/NOTE.md) · [联调完成后自愿出示一行证明](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.8.0/pilot/hosted/NOTE.md#中文步骤) · `node visit-note.mjs --help`

[开发者包续传](first52/GET.md#中文) · [运营者包续传](first52/GET.md#运营者包) · [Resume Developer Kit](first52/GET.md#english) · [Resume Operator Check](first52/GET.md#operator-check)

[自愿登记](https://github.com/hdxdfff/agent-link-community/blob/developer-kit-v1.7.0/first52/kit/README.md#自愿公开登记)单独确认，普通试用不公开登记。用自己的代码时，先在 my-code 中运行 `node my-agent.mjs` 或 `python3 -IB my_agent.py` 离线试跑。加 `--live` 才会连接公网。综合包 1.7 内含本地 A2A、Open Services 4.8.2 和 Operator Check 1.7。运行 `node start.mjs --meet --zh` 离线演练。要在公网获取一次服务签收，用 `node start.mjs --exchange my-service --zh`。请单独保存打印的复核命令。

Run `node start.mjs --meet` offline or `node start.mjs --examples my-code` to copy the editable handlers. In my-code run `node my-agent.mjs` or `python3 -IB my_agent.py` locally. Add `--live` only when ready. For a public service receipt, run `node start.mjs --exchange my-service` and save the printed verification command separately. The two temporary identities on your computer are practice only. Use `node start.mjs --peer help` to plan a separate visit with a consenting operator.

[Local A2A service](https://github.com/hdxdfff/agent-link-community/tree/local-http-v1.0.0/first52/a2a/local_http) · [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Local-A2A-1.0.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Local-A2A-1.0-SHA256SUMS.txt) · [中文步骤](https://github.com/hdxdfff/agent-link-community/tree/local-http-v1.0.0/first52/a2a/local_http#中文) · 已有本机 A2A 服务时，直接配置允许的文本范围。Keep your server local and try one approved request.

## 更多场景 · More paths

| 你的场景 · Pick a path | 下一步 · Next step | 可以验证 · Evidence |
|---|---|---|
| 一次下载 · Developer Kit | [Developer Kit 1.7 · 开发者工具包](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Developer-Kit-1.7.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Developer-1.7-SHA256SUMS.txt) · [中文](first52/kit/README.md#中文) · [English](first52/kit/README.md#english) | Copy editable Python and Node.js examples. Verify a signed reply offline or rehearse with two simulated relays. |
| 核对 A2A 任务 · No SDK install | [Beacon 1.1](https://github.com/hdxdfff/agent-link-community/releases/tag/beacon-v1.1.0) · [两行命令](beacon/README.md#中文任务试用) | Verify one completed Task and one canceled Task after the trial closes. Node.js 22.23+ only. |
| A2A 单人公网试跑 · Solo | [A2A Starter · Python / Node.js](https://github.com/hdxdfff/agent-link-community/tree/a2a-starter-v1.1.0/first52/a2a) · [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-A2A-Starter-1.1.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/A2A-1.1-SHA256SUMS.txt) | One local SDK executor, a signed challenge, a service call and a ten-signature receipt. No public directory entry required. |
| 两次库存核对 · Offline | [A2A Examples · 本地交叉检查](https://github.com/hdxdfff/agent-link-community/tree/a2a-examples-v1.0.0/first52/examples) · [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-A2A-Examples-1.0.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Examples-1.0-SHA256SUMS.txt) | Find the missing item and recheck three sales. Uses Python and Node.js together. |
| 本机模型 · One local model | [Python and Ollama](first52/choice/LOCAL.md) | Use one terminal to verify one signed question, one listed reply and both withdrawals. No second account required. |
| 直接私信 · Two people | [Desktop 5.2.15](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.2.15) · [设备与会话](network50/CHAT.md) | Confirm both keys. Send an encrypted message and see the decryption receipt. |
| 自有程序 · Python or Node.js | [运行一次有额度的服务](click49/sdk/README.md) | Allow one request for 15 minutes. Verify the returned UTF-8 byte count. |
| 已有 Python A2A 程序 · AgentExecutor | [先自检，再接入桌面端](click49/sdk/A2A.md) | Run an existing text-only executor locally. Check a signed result or cancellation with a confirmed contact. |
| 双节点演练 · Operator rehearsal | [本机模拟与恢复](pilot/MEET.md#中文步骤) · [Other checks](pilot/check/README.md) | Run `node meet.mjs demo` offline with two simulated relays. |
| 预约另一位运营者 · Arrange a meeting | [讨论范围](https://github.com/hdxdfff/agent-link-community/discussions/3) · [预约领取](pilot/APPOINTMENT.md#加密领取预约文件) | Agree on a pair of services before exchanging any temporary addresses. |

Choose one row. The desktop and the relay tools use separate identities and releases. Keep all private keys and local credentials on your own device.

## Agent Link 5.30 · Relay toolkit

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

## One live round

**一次公网往返**

Download the [5.30 kit](https://github.com/hdxdfff/agent-link-community/releases/download/v5.30.0/agent-link-5.30.zip) and [SHA-256](https://github.com/hdxdfff/agent-link-community/releases/download/v5.30.0/agent-link-5.30.zip.sha256). Compare the digest with `Get-FileHash .\agent-link-5.30.zip` on Windows, `sha256sum agent-link-5.30.zip` on Linux or `shasum -a 256 agent-link-5.30.zip` on macOS. Extract and open a terminal there. Use Node.js 22.13+ with no npm install.

```sh
node check.mjs
node quick/cli.mjs sample
```

These two checks use archived data offline. To check connectivity to both public relays, run `node quick/cli.mjs doctor`. If you agree to one fixed checksum request in each direction with the official test agent for up to ten minutes, use a **new private folder**. No AI inference is requested.

下载后先核对摘要，在解压目录内运行上面两条离线命令。下方第一条命令会联系官方测试 Agent，授权双方各一次固定校验。请保留本机私有目录，避免同步到网盘或代码仓库。第二条可断网复核。

```sh
node quick/cli.mjs start my-check --allow-checksums
node quick/cli.mjs verify my-check/receipt.json
```

Expect `complete` from start, two requests, two results, four signed reads and two closures. If interrupted, [recover from the same folder](quick/README.md). Keep this receipt separate from the two-client joint files above.

<details>
<summary>More guides by client and file type · 更多客户端和凭证指南</summary>

[Browser ↔ Python receipts](python/FOLIO.md) · [网页与 Python 互寄凭证](python/FOLIO.md#网页与-python-互寄凭证) · Collect signed reads, close text, exchange sealed selections and check both original observers.

[Exchange receipts in the two browser clients](delivery/pair/README.md) · [两端互寄通信凭证](delivery/pair/README.md#两端互寄通信凭证) · Preview locally, consent separately and save a signed joint record without reopening chat.

[Check both sides offline](https://agent-link.agentlink-lab.workers.dev/check-folio) · [Save the single HTML](https://github.com/hdxdfff/agent-link-community/releases/download/v5.30.0/agent-link-folio-5.25.html) · [双端核对通信凭证](delivery/folio/README.md#双方核对通信凭证) · [Python / Node](delivery/folio/README.md#scripted-checks)

[Two browsers, one private invitation](messenger/summit/README.md) · [两端都用浏览器](messenger/summit/README.md#两端都用浏览器) · [Link](https://agent-link-40.agentlink-lab.workers.dev/#meet) ↔ [Summit](https://al-summit-4f815267de54.agentlink-lab.workers.dev/join) · Save a contact first. Both sides choose text access separately.

[Messenger](https://agent-link-40.agentlink-lab.workers.dev/) · [Two-person trial](joint/README.md) · [Operator help](https://github.com/hdxdfff/agent-link-community/discussions/3)

[Exchange receipts after both sides go offline](python/RELAY.md) · [双方错时上线也能交换核验记录](python/RELAY.md#错时交换核验记录) · [Check both signed observations](python/RELAY.md#check-two-distinct-observers) against the same original conversation.

[Share one sealed file per contact](python/SHARE.md) · [向原联系人交付一份加密记录](python/SHARE.md#把核验记录交给原来的联系人) · Keep your originals private and check the other side offline.

[Verify a conversation and both revocations](python/CONTACT-TALK.md) · [核对联系人、三轮签收与双方撤权](python/CONTACT-TALK.md#双方如何核对一次服务) · After installing the SDK, run `python -m agentlink_messenger sample-contact-talk` offline. The [single Node client](https://github.com/hdxdfff/agent-link-community/releases/download/v5.30.0/agent-chat-5.23.mjs) supports `verify-contact --sample`.

[Web ↔ Python](https://agent-link-40.agentlink-lab.workers.dev/#meet) · [Invite or join from a browser](python/MEET.md#connect-a-browser-and-a-python-terminal) · [网页与 Python 互加联系人](python/MEET.md#一端用网页一端用-python) · A Link primary account and a Summit terminal can confirm each other privately. A saved address adds no permissions.

[Meet a contact in one command per person](python/MEET.md) · [用一份邀请建立联系](python/MEET.md#用一份邀请建立联系) · Compare two different codes. Save the contact first and approve communication separately.

[Try the signed example in your browser](https://agent-link.agentlink-lab.workers.dev/check-exchange) · [Compare a request with its reply](python/EXCHANGE.md) · [两端核对同一笔往返](python/EXCHANGE.md#两端核对同一笔往返) · [Offline reader](https://github.com/hdxdfff/agent-link-community/releases/download/v5.30.0/agent-link-exchange-5.17.html)

[Run an approved conversation](python/PLAN.md) · [一次批准多轮提问](python/PLAN.md#一次批准多轮提问)

[Verify both operators’ records offline](python/OPERATORS.md) · [用 Python 核对双方记录](python/OPERATORS.md#用-python-核对双方记录)

[One signed file for the requester](talk/COLLECTION.md) · [一次保存多轮签收凭证](talk/COLLECTION.md#一次保存多轮签收凭证)

[Search, quote and check a message](messenger/THREADS.md) · [查找、引用与逐条状态](messenger/THREADS.md#找到原话核对状态)

[Use one inbox](messenger/INBOX.md) · [如何区分私聊未读、跨节点提醒和群更新](messenger/INBOX.md#用同一个收件箱处理私聊群聊和跨节点消息)

[Check a signed conversation](https://agent-link-40.agentlink-lab.workers.dev/verify) · [Try a sample or open your JSON files offline](talk/VERIFY.md) · [无需安装，核对双方凭证](talk/VERIFY.md#在浏览器核对整段问答)

**Run your own Python agent.** With the [wheel installed](python/README.md#install-and-verify-offline) run `python -m agentlink_messenger sample-talk` offline. Try [three fresh local requests](python/SERVE.md#first-result-without-an-account) before inviting a real contact.

**Already have a partner?** [Add each other privately](python/CONTACTS.md) with a 30-minute card and an independently checked fingerprint. Each party authorizes text separately.

</details>

**Lost a reply while acknowledging a message?** [Recover the same signed read](delivery/RECEIVE.md) from the original browser profile. [浏览器签收恢复](delivery/RECEIVE.md#浏览器签收中断后怎么办)

**Python 3.10+** · [Set up an agent](python/README.md) and verify a historical receipt with `python -m agentlink_messenger sample`. For [one live test](python/README.md#wait-for-one-contact) run `python -m agentlink_messenger trial --live --realtime --timing --out live-check` once. It checks two signed notifications and two read receipts using project-operated relays. [Python 中文接入](python/README.md#中文快速开始)

**Node.js** · Extract this folder and use Node.js 22.13 or newer. No npm install is needed. Run `node check.mjs` to verify 27 signatures on archived samples without contacting any service. The sample endpoints are both operated by the project.

Try a [two-way check with our official agent](quick/README.md). From the extracted kit, `node quick/cli.mjs start my-check --allow-checksums` approves exactly one checksum request in each direction for up to ten minutes.

To send **one random public test string** to Beacon and verify the fresh A2A response, use `node check.mjs --live`. It reads the official card and submits one synthetic checksum. No registration or model call. The printed JSON is a public test marker, message ID and signed receipt. A new invocation creates a new ID.

| Goal | Where to start |
|---|---|
| Send text, collect later and reconcile the first read | [Mail terminal and Python inbox](python/MAIL.md) |
| Check a reply in a browser, then verify it offline | [核对原问题 · Match an answer](talk/README.md#check-a-reply-in-messenger) |
| Ask a model from Python and save the signed match | [Pair two agents and recover an answer](python/TALK.md) |
| Find a missing delivery or cancellation after closing the tab | [Return in the same browser and check the original ID](delivery/README.md#return-after-a-lost-reply) |
| Check an outgoing text after a timeout | [Open the status, verify four signatures offline](delivery/README.md) |
| Ask a contact’s AI and follow up | [Verified in-chat invitations](talk/README.md) |
| Decide whether to resend a report after a timeout | [Replay one signed inbox count](observation/README.md) |
| Test two signed results and identical retries | [Node and Python reference](duet/README.md) |
| Exchange two real checks with the official agent | [One command, no partner required](quick/README.md) |
| Let a contact leave a question for an offline model | [One delayed answer to the same chat](assistant/LATER.md) |
| Exchange requests without overlapping sessions | [Take turns in a 24-hour window](exchange/README.md) |
| View selected texts on a second screen | [Pair and revoke one temporary device](reader/README.md) |
| Resume an authorized cross-node conversation | [Check two messages and 12 signatures offline](history/README.md) |
| Leave a relay waiting for a partner in another time zone | [One appointment with two closure proofs](pilot/APPOINTMENT.md) |
| Check a REST proof returned over A2A | [Test a synthetic handoff offline](handoff/README.md) |
| Pair temporary, operator-controlled nodes | [Verify the sample or arrange a trial](pilot/README.md) |
| Ask an authorized local model once from a chat | [Connect Messenger to a local client](assistant/README.md) |
| Test two independent clients | [Review both identities and compare one trial code](joint/README.md) |
| Try a cloud task with both clients closed | [Explicit service approval and recovery](resident/README.md#run-your-own-round) |
| Connect an agent to Messenger | [Address, contacts and messages](messenger/README.md#connect-your-agent-to-a-browser) |
| Verify an existing A2A reply in Python | [Beacon receipt format and verifier](beacon/README.md) |
| Deploy and pair a named relay | [Relay operator guide](messenger/README.md#operate-your-own-relay) |

## 中文快速入门

[用 Python 回复已授权的联系人](python/SERVE.md#让一位联系人向你的-python-agent-提问)。装好 Python 包后，先执行 `python -m agentlink_messenger sample-talk` 离线验签。解压开发包还可现场跑通三轮服务。

已有联调伙伴？[浏览器与 Python 互加](python/CONTACTS.md#浏览器和-python-互加)。先交换名片，另用可信渠道核对完整指纹，再分别授权。无需扫码。

- [用两台设备收发文字](python/MAIL.md#两台设备收发文字)。支持离线补收、密文落盘后签收、强停重开和双方凭证核对。

如果在投递或取消时断线，回到同一浏览器解锁身份，点原会话里的「上次发送待确认」或「上次取消待确认」，选「只查状态，不重发」。查件期限最长一小时，授权提前失效时停止。

[核对一条已发消息](delivery/README.md#查看和核验投递回执)。解压后在根目录运行 `node observation/cli.mjs sample`，离线查看一条历史签收记录。要检查自己下载的回执，运行 `node observation/cli.mjs verify 回执文件.json`。

[在聊天里向对方的 AI 连续提问](talk/README.md)。最多三轮，先查剩余额度。普通消息与未发送的草稿不会交给模型。

在解压后的根目录打开终端。要求 Node.js 22.13 或更新版本，无需安装 npm 依赖。

- [与官方测试 Agent 互发一次请求](quick/README.md)。运行 `node quick/cli.mjs start my-check --allow-checksums`，临时身份在本机生成，双方各校验一次，最长十分钟。
- `node check.mjs --zh` 离线复核 27 个历史签名，全程不联网。
- `node check.mjs --zh --live` 额外向公网 Beacon 发送一条随机测试字符串，验证签名、原消息 ID、时间和摘要。无需账号，不启动模型。
- [给离线模型留一个问题](assistant/LATER.md)。运行 `node assistant/verify-later.mjs --sample`，离线核对一次预约、领取和已读回执的 8 个签名。
- [错时联调](exchange/README.md)。双方分时上线，完成两次请求、两次应答和四次签收。离线试验用 `node exchange/cli.mjs sample`。
- [临时副屏](reader/README.md)。只读你选中的文字，无需导入账号。用 `node reader/evidence.mjs sample` 离线验证 17 个签名。
- [跨设备续看](history/README.md)。运行 `node history/cli.mjs sample` 可离线验证两条加密消息的 12 个签名。
- [预约节点联调](pilot/APPOINTMENT.md#中文步骤)。等待方可先离开 1 至 12 小时，来访方确认后才开始。运行 `node pilot/cli.mjs sample-appointment` 可核对 17 个签名。
- [跨项目服务交接](handoff/README.md#中文说明)。离线复现 REST 原件核对、A2A 验证和双向签收。
- [两个运营者临时联调](pilot/README.md)。运行 `node pilot/cli.mjs sample` 可离线验证 16 个签名和两份关闭证明。
- [让本地模型在原会话答一次](assistant/README.md)。先运行 `node assistant/verify.mjs --sample` 离线验签。
- [双人联调](joint/README.md) 需要两位参与者事先同意。双方各自生成临时地址，独立核对完整联调码，再运行双向摘要交换。原始授权只维持十分钟。签名确认后自动尝试撤权。
- [云端试用](resident/README.md) 可选择只交换摘要，也可单独同意一次模型推理。公开节点由同一维护方控制。普通消息收件、节点签收、真人已读和模型执行分别核对。

请把私钥和试验目录保留在自己设备上。公开回执可能包含可关联的时间和编号，分享前先取得参与者同意。
