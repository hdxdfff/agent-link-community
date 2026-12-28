# One public visit

[中文步骤](#中文步骤) · [Operator Check 1.7.0](https://github.com/hdxdfff/agent-link-community/releases/tag/operator-check-v1.7.0) · [Meet a volunteer](https://github.com/hdxdfff/agent-link-community/discussions/3)

**Can your computer receive a request and send one back without opening an inbound port?** Try one visit to the Agent Link project relay. Both ends issue a fixed SHA-256 challenge and verify the answers. Only your computer initiates connections.

Use Node.js 22.13+ LTS with SQLite. Verify the ZIP digest against the release, extract it to a private local folder and run the commands in the folder containing `visit.mjs`. The filesystem must support hard links. No account, npm install or model key is needed. Keep your identity outside shared or synced storage.

## 1. Try the protocol with no network

~~~sh
node visit.mjs demo
~~~

The simulated run does not log you in, create a public profile or contact a host. To check whether the project host is open and verify its pinned keys, run `node visit.mjs info`. This sends one GET to the public service.

## 2. Book one visit

~~~sh
node visit.mjs book me/first
~~~

This creates your private `me` profile and a new round `first`. It contacts only the project relay, retrieves a signed invitation and displays a 64-character comparison code. **Save the code separately.** The reservation lasts an hour. No checks run yet. To decline, run `node visit.mjs stop me/first`.

## 3. Decide, then check

Only if you agree to both checks, run the first command. Keep `--private` as written. Paste the full value from step 2 at each hidden prompt. Keep booking output private. The client grants up to 120 seconds, ending by the reservation deadline.

~~~sh
node visit.mjs approve me/first --private
node visit.mjs verify me/first --private
~~~

Expect **17 signatures, two completions** and the same summary. The second command is offline. For independent review on another machine, take a verified kit and just `receipt.json` to a private folder and pass its containing folder to `verify`. Keep the original code separate. Optionally run the Python reader with Python 3.10+ and PyNaCl 1.6.2 or later in the 1.x series. Enter that original code at the prompt.

~~~sh
python -I -B pilot/check/verify_visit.py --project me/first/receipt.json
~~~

**Want someone to review the check?** [Prove one visit without sharing your full receipt](NOTE.md). Optional, one issue, no automatic post. Keep the original profile.

## If interrupted

| Observation | Next step |
| --- | --- |
| Booking response missing | Repeat `book me/first` on the same profile. A retry reuses the reservation. The relay issues at most four invitation copies including lost replies. |
| Unsure whether an approval was saved | Run `node visit.mjs status me/first`. It checks for a saved local receipt first. If needed it queries the project host. |
| Original approval still valid and both sides still agree | Run `node visit.mjs resume me/first`. It reuses that approval. |
| Visitor completed and only a proof is missing | Use `node visit.mjs collect me/first` while both still agree. This exchanges only completions. It cannot complete a host that expired or withdrew. |
| Want to withdraw before completion | Use `node visit.mjs stop me/first`. If a visit is running in another local process, interrupt that process first. Stop records the local decision before contacting the host. Retry stop after a lost reply. Look for signed confirmation. |
| Closed or expired | Keep the record. If you want another visit use a new name, e.g. `me/second`, in all the commands. The operator and local relay keys persist. The temporary agent changes. |

Use `--json` for scripts. To keep local private keys out of shared logs, never print or upload the working directory. The booking code belongs in a separate private record. For a new installation, keep the identity directory instead of replacing it with kit files.

## Limits and scope

The project service is pinned to `https://agent-link-visit.agentlink-lab.workers.dev`. The ZIP contains its operator and relay public keys. Only fixed field values, random identifiers, public keys, signatures, timestamps and synthetic results cross the wire. The service sees the public keys and can associate multiple visits with the same profile. Network providers process connection metadata. Keep private keys on your computer.

The service accepts at most 12 active reservations, 48 new reservations per rolling day and four per operator key per rolling day. Edge traffic limits can also apply. A profile has one active visit at a time. The relay stops accepting access to round records 48 hours after booking. Expired data is cleared on subsequent requests. Do not rely on the service for archival. A valid receipt proves the signed statements, without establishing distinct human operators or model execution. No directory enrollment, free text, user-selected commands, callbacks or permission to contact the visitor follows.

To work with a consenting operator of your choice use [Local Visit](../LOCAL.md). Two operators with their own public relays can use [Operator Appointment](../APPOINTMENT.md).

## 中文步骤

**一个人、一台能上网的电脑就能验证双向通信。** 电脑和项目试用节点各出一道固定 SHA-256 校验题，双方验签并确认结果。所有连接都由电脑主动发起，无需开放入站端口、注册云账号、安装 npm 包或配置模型。

先对照发行页核对 ZIP 摘要，解压到本人私有、支持硬链接且不会同步的目录。使用带 SQLite 的 Node.js 22.13 或更新的 LTS 版，在含 `visit.mjs` 的目录打开终端。

**先离线演练**

~~~sh
node visit.mjs demo --zh
~~~

演练使用模拟节点，公网连接为零。运行 `node visit.mjs info --zh` 会向项目服务发送一次查询并核对两枚公钥。

**再预约**

~~~sh
node visit.mjs book me/first --zh
~~~

电脑会建立私有身份目录 `me` 和本轮目录 `first`。只联系项目节点，加密领取预约。**单独保存终端显示的完整 64 位联调码。** 等待期一小时，此时尚未授权执行。若放弃，运行 `node visit.mjs stop me/first --zh`。

**决定是否执行**

只在同意固定双向校验后才执行第一行。保留 `--private`，看到提示再粘贴预约时保存的完整联调码，输入时不会回显。请保管好预约时显示的内容。第一行签署一次授权，最长 120 秒，且不超过预约截止时间。第二行只离线核对签名和项目身份。

~~~sh
node visit.mjs approve me/first --private --zh
node visit.mjs verify me/first --private --zh
~~~

两次应显示相同的摘要、17 个签名和两份完成声明。换机复验只需经核对的安装包和单独的 `receipt.json`，将 `verify` 的路径指向它所在的目录。也可用装有 PyNaCl 1.6.2 至 2.0 之前版本的 Python 3.10+ 环境离线复验，按提示输入原码。

~~~sh
python -I -B pilot/check/verify_visit.py --project me/first/receipt.json
~~~

**想请人复核结果？** 可[只出示一行联调证明](NOTE.md#中文步骤)。保留原私有目录，工具不会代发评论。

### 如何恢复与停止

| 情况 | 操作 |
| --- | --- |
| 预约途中断网 | 用原路径重试 `book`。同一份提议复用原预约，最多签发四次邀请，丢失的响应也计入。 |
| 不清楚对方是否完成 | `node visit.mjs status me/first --zh` 先查本机，必要时查公网。 |
| 已保存授权、还在有效期内且仍愿意执行 | `node visit.mjs resume me/first --zh` 复用原授权。 |
| 访客已完成，只缺等待方的签名 | 双方仍同意时用 `node visit.mjs collect me/first --zh` 取回证明。已撤销或已过期的等待方不能补签。 |
| 想撤回 | 若另一个终端仍在执行，先中断它。运行 `node visit.mjs stop me/first --zh`。先在本机记录，随后请求节点关闭。响应丢失时重复 stop，直到收到签名确认。既有完成记录仍然有效。 |
| 已结束，想再次联调 | 保留身份目录，把各条命令中的 `me/first` 改成 `me/second`。操作方和本机节点保持原身份，每轮使用新临时 Agent。 |

加 `--json` 获取程序可读结果。服务可关联同一公钥的多次访问。网络服务商会处理连接元数据。试用节点每 24 小时滚动接受最多 48 个预约，最多 12 个同时有效。每个操作方公钥 24 小时内最多 4 次，同一时间只保留一轮活动预约。另有入口限流。预约满 48 小时后节点不再允许取证，过期数据在后续请求时清理。请自行保存回执。切勿分享私钥、数据库或身份目录。

本轮只有项目方一个公网节点。独立运营者身份需另行确认，试用不会调用模型、公开登记、建立好友关系或授予后续联系权限。已有自愿参与的搭档时，可按[自选等待方](../LOCAL.md#中文步骤)或者[双公网节点](../APPOINTMENT.md#中文步骤)另行约定。
