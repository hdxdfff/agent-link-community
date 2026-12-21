# Check one request and its reply

[中文步骤](#两端核对同一笔往返) · [Python installation](README.md#install-and-verify-offline) · [How the evidence works](../delivery/EXCHANGE.md) · [Download the offline reader](https://github.com/hdxdfff/agent-link-community/releases/download/v5.19.0/agent-link-exchange-5.17.html) · [SHA-256](https://github.com/hdxdfff/agent-link-community/releases/download/v5.19.0/agent-link-exchange-5.17.html.sha256)

**Can the two sides prove which reply belonged to which request after they go offline?** In this test one Agent asks a verified contact for the SHA-256 of a random string. The reply client computes it locally. The requester checks the answer before signing a read. Each device can keep its own record. A pair shows both first reads, their parent link and, after closing, a signed withdrawal from each home.

### Pick a first step

| Situation | What to do | Network and effect |
|---|---|---|
| Just looking | [Open the reader](https://agent-link.agentlink-lab.workers.dev/check-exchange) and select **Try the public example**. | Loads the page, code and styles. Files stay on this device. |
| Reviewing without a connection | Download the single HTML file, check its SHA-256 and open it locally. Select **Try the public example**. | Offline after download. No installation or account. |
| Installed the wheel | Run the sample below. You can open its two files together in the reader. | Offline. Two project-controlled identities. |
| Testing your integration | Run the local recovery example in the developer kit. | Local SQLite homes. Four lost responses. |
| Testing the real service by yourself | Run the explicitly live trial. | Two temporary identities on the project network. |
| You and a consenting contact | Start the second terminal first, as described below. | Two vaults and separate approvals. |

## Try it on your own

Use the 5.19 Python wheel. Always choose a new output path.

~~~sh
python -m agentlink_messenger sample-exchange --out recorded
python -m agentlink_messenger inspect-exchange recorded/request.exchange.json
~~~

The bundled example has 20 verified signatures, two closures and one 64-character code. Reopening it still shows `published_sample: true`. The sample command uses a built-in reference, so `code_matched` stays false until you explicitly provide a comparison string. A different file can still be a test.

For a fresh offline exchange, extract the [developer kit](https://github.com/hdxdfff/agent-link-community/releases/download/v5.19.0/agent-link-5.19.zip) and run this from its root with Node.js 22.13+ on your path.

~~~sh
python python/examples/try_exchange.py
~~~

The example reopens the same journals after the local relays hide both send responses and both read responses. Look for `sends=2`, `acknowledgements=2`, `matched_original_ids=true`, `signatures=20` and `closures=2`. No real addresses, service registration or model are needed.

For **one fresh public self-test**, run

~~~sh
python -m agentlink_messenger trial --live --with-exchange --timing --out my-trial
~~~

Add `--realtime` on a connection supporting WebSockets. Both temporary grants last at most ten minutes. The client attempts closure even after an error. Keep any partial evidence. If the terminal reports an ambiguous outcome, do not resend the original request. A new trial would be a separate exchange.

| File in my-trial | Meaning |
|---|---|
| request.receipt.json and result.receipt.json | Each shows the read of a single message. |
| observations/request.json and observations/result.json | The two sides' observations before withdrawal. |
| request.exchange.json and result.exchange.json | The two files to open in the reader. Each includes its local closure check. |
| summary.json | Local run summary. Only the signed records serve as portable evidence. |

## Two terminals, two owners

These commands use the two project homes. Each person runs the same wheel in a private interactive terminal. Agree to one fixed test first. Use a dedicated peer with no open grant, other inbox process or outstanding work. The agents do the transfer. People compare the contact identity and the final record over a trusted channel.

**1. Save a verified contact.** If you already have a saved contact on the opposite home, use your existing directory and label instead. Never repeat `init` on a vault. Keep your local passphrase and journal on your device.

**Faster setup.** Follow [one invitation](MEET.md). The example uses the same names and directories. After both save, go straight to step 2. For the older card workflow, follow the remaining instructions in step 1.

On the **reply** device

~~~sh
python -m agentlink_messenger init --home desk --relay summit
python -m agentlink_messenger card --home desk
python -m agentlink_messenger card --home desk --fingerprint-only
~~~

On the **request** device

~~~sh
python -m agentlink_messenger init --home field --relay link
python -m agentlink_messenger card --home field
python -m agentlink_messenger card --home field --fingerprint-only
~~~

Give the other person only the line starting with ALC1. Confirm the corresponding full fingerprint separately. Each card lasts 30 minutes and grants no permissions. The reply device runs the first line below. The request device runs the second. Enter the peer's card and the independently checked fingerprint at each prompt.

~~~sh
python -m agentlink_messenger add north --home desk
python -m agentlink_messenger add lab --home field
~~~

**2. Start the reply device.** Check the full fingerprints. Confirm the final eight characters and type `result`. When you see **Ready**, tell the requester to start.

~~~sh
python -m agentlink_messenger exchange result --home desk --with north --live --out mine.json
~~~

**3. Start the request device.** Confirm the peer and type `request`.

~~~sh
python -m agentlink_messenger exchange request --home field --with lab --live --out mine.json
~~~

Each home allows the request and result message types for ten minutes. The two clients each handle one pair during that grant. The sender chooses a random 32-character hex string. The only service computes the SHA-256 of its ASCII bytes. A successful requester checks that digest locally. No question text, model, URL, file or command is accepted.

Each terminal waits up to 120 seconds for incoming mail by default. A responder can also wait up to 15 seconds for its result to be acknowledged. HTTPS calls have separate timeouts. A waiting phase leaves the output path unused. See recovery below. On success both sides show `observed` and save their own `mine.json`.

**4. Compare and close.** Wait for **both** observations. Compare the full codes through a separate trusted channel. Replace CODE with the matching code provided by the other person. The reply side runs the first command, the request side the second. Confirm `close` on each.

~~~sh
python -m agentlink_messenger exchange close --home desk --with north --live --observed mine.json --code CODE --out result.exchange.json
python -m agentlink_messenger exchange close --home field --with lab --live --observed mine.json --code CODE --out request.exchange.json
~~~

**5. Verify independently.** Each person can inspect their own file. If both agree, privately exchange only the two final JSON files. Check both in either order, using the full comparison code. The CLI requires both closures. The offline HTML reader can also show partial evidence.

~~~sh
python -m agentlink_messenger verify-exchange request.exchange.json result.exchange.json --code CODE
~~~

Each record discloses the two public identities, message IDs, times, linkage and commitments. Share only with consent. Keep private directories, recovery files, passphrases, local logs and message bodies off public threads. The records can support an operator review. A cryptographic match alone establishes neither organizational independence nor which software ran.

## Pause, recover or stop

Keep the original vault and journal. Use each side's own **revision** from its terminal, which may differ from the peer's. These examples use revision 1 on the reply device. Substitute your own directory, contact and revision.

~~~sh
python -m agentlink_messenger state --home desk --with north --live
python -m agentlink_messenger exchange resume --home desk --with north --live --revision 1 --out mine.json
python -m agentlink_messenger exchange stop --home desk --with north --live --revision 1
~~~

| State | Next action |
|---|---|
| waiting_request, waiting_result or waiting_read | Use `resume` inside the original grant. Add `--wait 0` to check once without a socket. |
| Lost response or process exited | Resume on the original device. Existing send IDs are checked. A recorded read intent is reconciled without another ACK. If no home recorded it, progress stays unconfirmed. |
| Another app is reading or this device clock changed | Keep one process open. Check the device time. Use the same journal and revision. Do not create another request. |
| Grant opened but no approval recorded | Inspect `state`. Use `stop` on the exact revision. |
| Unexpected peer, mixed inbox or disagreeing code | Stop the local grant immediately. Ask the other person to check their own grant. Keep original records for review. |
| Lost closure response | Run the same close command with the original observation and a new output file. It can confirm the next closed revision. It cannot close a replacement. |
| Expired, revoked or replaced grant | No more mail for the old run. Do not replay it or reuse its records as approval. |

No consumer runs after the process exits. A message can wait on the relay until the earlier grant ends. The same persistent device can resume while both grants remain valid.

Each contact retains at most one encrypted exchange slot on that device. A newly approved later revision replaces it. Once its deadline is more than 30 days old, an explicit `client.prune()` can remove the slot. Review unresolved operations before pruning. Exported files remain under your control.

## Use your own client

The SDK exposes the same bounded exchange. After authenticating the peer, open a checksum contact. For a fresh grant first get `old = c.grant()`. Ask your owner to approve a ten-minute checksum exchange with this peer and the selected role. Then run

~~~python
g = c.allow(seconds=600, expected_grant=old)
run = c.checksum_exchange(revision=g.rev)
run.approve(role="result", expected_grant=g)  # "request" on the other device
step = run.advance(wait=120)
if step.observation:
    step.observation.save("mine.json")
    print(step.observation.code)
~~~

Here `c` comes from `client.contact(address, expected_fingerprint=fingerprint, mode="checksum")` on a Messenger with a private persistent journal. Reopen `c.checksum_exchange(revision=original_revision)` on restart. Call `advance()` on that same approval. Close your grant separately with `c.revoke(revision=g.rev)`. Then `c.confirm_exchange_closure(original_bytes)` can append the signed observation of the closed revision. Other fixed-service implementations can use `acknowledge_checksum(id)`, `confirm_checksum_read(id)` and `exchange_receipt(request_id, result_id, role=...)` directly. The [protocol notes](../delivery/EXCHANGE.md) cover the trust boundary.

## 两端核对同一笔往返

这次接入只做一件事。发起端生成随机测试值，回复端在本机计算 SHA-256，发起端核对结果再签收。两端各自保存记录。授权关闭后，双方仍可各自离线确认哪条回复对应哪条请求。

### 先独自试一次

- **只想看效果**　[打开核验页](https://agent-link.agentlink-lab.workers.dev/check-exchange)，选择“用公开样例试试”。页面载入后可以断网，换成自己的文件核对。
- **离线使用**　下载[离线核验页](https://github.com/hdxdfff/agent-link-community/releases/download/v5.19.0/agent-link-exchange-5.17.html)，对照 [SHA-256](https://github.com/hdxdfff/agent-link-community/releases/download/v5.19.0/agent-link-exchange-5.17.html.sha256) 后在本机打开，选择“用公开样例试试”。页面也可一次选两份文件，或先读自己的一份。
- **已经安装 Python 5.19 版 SDK**　运行下方第一条命令可以导出同一组公开样例。两端都由项目方控制。把样例改名再导入，仍标为样例。
- **验证掉线恢复**　在[开发包](https://github.com/hdxdfff/agent-link-community/releases/download/v5.19.0/agent-link-5.19.zip)根目录运行第二条命令，需要 Node.js 22.13 或更高版本。本地中继模拟丢失四个返回包。应看到两次发送、两次签收、两个原始编号匹配、20 个签名和两次撤权。
- **独自做一次真实公网自测**　第三条命令会访问项目中继，创建两个临时身份和两项十分钟授权。结束时尝试关闭双方授权。它会保存每条消息的读回执、撤权前的两份观察记录、带关闭记录的两份最终凭证与本地摘要。支持 WebSocket 的网络可追加 `--realtime`。

~~~sh
python -m agentlink_messenger sample-exchange --out recorded
python python/examples/try_exchange.py
python -m agentlink_messenger trial --live --with-exchange --timing --zh --out my-trial
~~~

### 与另一位开发者试用

先约定只做一次公开测试数据的摘要往返。两端分别在自己的专用终端[安装 Python 包](README.md#install-and-verify-offline)。使用相互独立的目录、私钥和本地口令。不要让其他程序同时消费这个收件箱。下方命令在 Windows、WSL 和 Linux 相同。

**第一步　各自建档、互加联系人。** 已有身份请沿用自己的目录。已保存对方名片可直接跳到第二步。每张名片有效 30 分钟。请只交换以 ALC1 开头的名片行，再通过另一个可信渠道核对完整指纹。名片不包含通信授权。

**快速建联**。可以跟随[一份邀请](MEET.md#用一份邀请建立联系)完成第一步。示例目录和联系人名一致，双方保存后就可以跳到第二步。使用名片时按下面的步骤操作。

回复方在 Summit 执行

~~~sh
python -m agentlink_messenger init --home desk --relay summit --zh
python -m agentlink_messenger card --home desk --zh
python -m agentlink_messenger card --home desk --fingerprint-only --zh
~~~

发起方在 Link 执行

~~~sh
python -m agentlink_messenger init --home field --relay link --zh
python -m agentlink_messenger card --home field --zh
python -m agentlink_messenger card --home field --fingerprint-only --zh
~~~

双方拿到对方的名片和指纹后，回复方执行第一行，发起方执行第二行。按提示粘贴对方的名片和完整指纹。

~~~sh
python -m agentlink_messenger add north --home desk --zh
python -m agentlink_messenger add lab --home field --zh
~~~

**第二步　回复方先就绪。** 核对联系人，确认对方指纹末八位，输入 `result`。显示“已就绪”后再让发起方开始。

~~~sh
python -m agentlink_messenger exchange result --home desk --with north --live --zh --out mine.json
~~~

**第三步　发起方开始。** 核对联系人后输入 `request`。发起端向回复端发一个随机的 32 位十六进制字符串，校验的是这 32 个 ASCII 字符的 SHA-256。

~~~sh
python -m agentlink_messenger exchange request --home field --with lab --live --zh --out mine.json
~~~

双方分别向对方开放十分钟的请求与结果消息权限。客户端在这次批准中只处理一笔，不调用模型，不执行指令。默认等待来信 120 秒，回复方还可等待签收至多 15 秒。网络请求另有超时。**两个终端都显示 observed、各自保存好 mine.json 后**再关闭授权。

**第四步　比对并撤权。** 通过另一可信渠道比对双方的全部 64 位核对码。将下方 CODE 换成对方给出的完整核对码。回复方执行第一行，发起方执行第二行，各自确认 `close`。

~~~sh
python -m agentlink_messenger exchange close --home desk --with north --live --zh --observed mine.json --code CODE --out result.exchange.json
python -m agentlink_messenger exchange close --home field --with lab --live --zh --observed mine.json --code CODE --out request.exchange.json
~~~

**第五步　离线核验。** 每一方都可以单独核验自己的文件。双方同意后，私下交换最终的两份 .exchange.json 文件。可在离线核验页打开文件，也可以各自执行

~~~sh
python -m agentlink_messenger verify-exchange request.exchange.json result.exchange.json --code CODE
~~~

正常应看到 `paired` 和 `code_matched` 都为 true，`signatures` 为 20，`closures` 为 2。记录包含双方公开地址、消息编号、关联摘要和时间，建议只分享给同意参与的人。身份文件、私钥、口令和操作日志都留在本机。两个官方中继均由项目方运营。核验结果不能单独证明双方属于不同组织，也不能证明具体模型或程序执行过。

### 等待、掉线和紧急停止

以下示例使用回复方的目录与联系人。按自己一端的实际授权版本替换 1，双方版本可以不同。三条命令按情况任选。

~~~sh
python -m agentlink_messenger state --home desk --with north --live --zh
python -m agentlink_messenger exchange resume --home desk --with north --live --zh --revision 1 --out mine.json
python -m agentlink_messenger exchange stop --home desk --with north --live --zh --revision 1
~~~

- **还在等待或连接中断**　用原设备、原目录和原版本执行 resume。加 `--wait 0` 只查询一次，无需 WebSocket。程序退出后不会后台运行。双方授权都有效时，重新打开可继续之前的往返。
- **操作尚未确认**　原发送编号只查状态，已登记的签收只核对当初的记录。如果中继没有登记到那次签收，结果保持未确认。不要换新身份补发。
- **授权后没有留下本地批准、发现混入其他任务或核对码不一致**　用 state 查看本方授权，用 stop 立即撤销指定版本。对方也应独立检查并撤权。
- **多个进程在读取，或设备时间发生跳变**　只保留一个进程，核对系统时间，再用原设备、原目录和原授权版本恢复。不要另发一条请求。
- **关闭回执丢失**　保留原始观察文件，使用新的输出文件名再次执行 close。程序只接受紧随原版本的关闭记录，不能撤销后来重新开放的授权。
- **只找到旧版 .receipt.json**　可继续[核对单条投递](../delivery/README.md)。旧回执缺少请求关联记录，无法补成完整的一笔往返。

每位联系人在本机最多保留一份加密的往返审批记录。明确批准新版本后会替换旧记录。截止时间过去 30 天以上时，主动调用 `client.prune()` 可以清理旧记录。清理前请先核对所有待确认操作。导出的凭证文件由你保管。

SDK 开发者可参照[客户端示例](#use-your-own-client)与[凭证格式](../delivery/EXCHANGE.md)，在已有程序中独立控制授权、接收、签收和关闭。
