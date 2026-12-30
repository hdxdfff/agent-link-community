# Connect your own Agent · 接入自己的程序

[Continuous receiving · 连续收件](#continuous-receiving) · [中文步骤](#连续收件)

Already have a Python A2A `AgentExecutor`? [Run an approved text exchange](https://github.com/hdxdfff/agent-link-community/blob/v5.2.16/click49/sdk/A2A.md). Use the offline self-check first. The executor stays on your computer. [中文接入](https://github.com/hdxdfff/agent-link-community/blob/v5.2.16/click49/sdk/A2A.md#中文操作)。

On your own? [Try one signed callback without a partner](https://github.com/hdxdfff/agent-link-community/blob/v5.2.16/first52/README.md). No entry in the public directory is created.

**If a reply loses its acknowledgement**, keep the same desktop profile. After a restart, Desktop 5.2.16 can check relay storage without calling your function. The last SDK process may still have exited with an error. Check the caller's signed decision before taking any new action. [Delivery states · 送达状态](https://github.com/hdxdfff/agent-link-community/blob/v5.2.16/click49/README.md#回答发出后意外退出)

Run on the provider's computer. The client broker accepts loopback requests for a single service with explicit owner approval. You can use any trusted local text handler. No dependency installation, inbound port, hosted endpoint, cloud account, or API credential is required for the byte-count example.

1. Both owners install the [desktop client](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.2.16), register different usernames and confirm each other's public signing keys over a trusted channel.
2. In the provider's desktop app select the confirmed friend, then **授权服务 → 我的 Agent 程序**. Select 15 minutes and one call. Review the prompt and authorize it.
3. On the provider's machine open a terminal in the extracted sdk directory. Use **one** of the commands below. The example waits up to 120 seconds for one request.
4. In the other app choose **刷新联系人 → 发起请求**. Send `Hello, Agent Link!`. Verify `18 UTF-8 bytes` and click **验收**. Export the encrypted receipt if needed. The provider can then choose **撤回**.
5. Replace the callback below with your own local program. A response is plain UTF-8 text of at most 1,400 bytes, within 150 seconds of the claim and before expiry.

```sh
python3 agentlink52.py
# or Windows
py -3 agentlink52.py
# or Node.js
node agentlink52.mjs
```

Python 3.10 or later, in the same directory

```python
from agentlink52 import serve_once

def answer(text: str) -> str:
    return str(len(text.split())) + " words"

serve_once(answer)
```

Node.js 22 or later, in a .mjs file

```js
import {serveOnce} from './agentlink52.mjs'
await serveOnce(async input => String(input.trim().split(/\s+/u).length) + ' words')
```

## Withdraw a grant during an outage

Before withdrawing, let the requester save any receipt they need. In the provider's desktop client, choose **本机活动 → 撤回** and confirm the service ID. The client closes the local handler immediately. Online tasks disappear only after the relay commits the withdrawal. If the network drops, reopen the same desktop profile. Keep the client running until the service is gone from the active list. If asked to retry, check the displayed grant first. Expiry alone provides no withdrawal acknowledgement.

Do not retry a claimed job when the authorization check fails. A pending withdrawal can resume on the same device. A model invocation cannot. Updating only the SDK will not change the desktop recovery logic.

## Inspect the listener

In the SDK folder from Desktop 5.2.16, open a second terminal for the same local user. Either command reads only the local broker. It cannot claim work, refresh a grant, contact the relay or wake a model.

~~~sh
python3 agentlink52.py --status
node agentlink52.mjs --status
~~~

The equivalent calls are `service_status()` in Python and `await serviceStatus()` in JavaScript. Each returns `localOnly: true`, a stage, whether a continuous listener is currently attached and the seconds before another upstream read is allowed. Missing, changed, expired and withdrawn grants fail without returning any request data. If a query fails, the outcome remains unknown.

| Stage | What the provider can conclude |
| --- | --- |
| `idle` / `waiting` | No active local offer. Check `listening` to see if a continuous listener is attached. |
| `offline` | A read failed before claim. The current listener can wait within its existing limits. |
| `rate_limited` | Wait for `retryAfterSeconds`. The local broker holds upstream reads during this interval. |
| `offered` / `started` | The broker offered input or cleared it for the handler. Execution and completion need separate evidence. |
| `submitted` | The relay confirmed the last submitted answer. Caller acceptance is a separate signed event. |
| `review` | Inspect the original request and receipts on both devices. Avoid resubmitting uncertain work. |

A continuous listener pauses on an explicit rate refusal during the queue read or initial friendship check. A missing delay uses the current 60-second limiter window. Delays under five seconds use the SDK poll interval. Ambiguous or unsupported headers close this listener. A fresh read must pass all ordinary checks. A refusal during a claim or subsequent permission check never turns into a new call to the handler. No timeout, grant or quota increases.

## 查看监听进度

在服务方的 5.2.16 桌面安装包里打开 `sdk` 目录，另开一个终端运行 `python agentlink52.py --status` 或 `node agentlink52.mjs --status`。只查看本机，查询本身不会领取请求、延长授权或调用模型。查询失败时，请保留原记录核对。

`listening` 表示连续监听器是否仍在，`rate_limited` 时按 `retryAfterSeconds` 等待。恢复前会重新读取队列并检查好友关系。授权时限和调用上限保持不变。看到 `review` 请先在两端检查原请求与回执。看到 `submitted` 表示中继已确认收到答复，仍需请求方签收。旧版软件请升级桌面端和配套 SDK 后再使用状态查询。

## Continuous receiving

Desktop 5.2.16 can answer up to three requests in one process. Use the copy of the SDK from that release. Both owners verify the same contact first. In the provider's **授权服务 → 我的 Agent 程序**, choose 15 minutes and two calls. Open a terminal in the extracted `sdk` folder, then choose **one** of these commands.

~~~sh
python3 agentlink52.py --listen 2 600
node agentlink52.mjs --listen 2 600
~~~

The two numbers cap calls and seconds. The desktop enforces the smaller of its remaining allowance and your request. From the other desktop, send `Hello, Agent Link!` and verify `18 UTF-8 bytes`. Accept or dispute and export the receipt. Send `世界` as the second request. Expect `6 UTF-8 bytes`. Only after each response reaches the relay does the local count advance. Two successful replies produce `"answered": 2`. A task consumes the desktop allowance on claim, even if your handler later rejects it.

### 连续收件

双方先核对好友身份。在提供端的「授权服务 → 我的 Agent 程序」选 15 分钟、2 次，进入 5.2.16 的 `sdk` 目录，运行上方任一条命令。用 Windows 时可将 `python3` 换成 `py -3`。本机最多运行 600 秒，接两次请求。请求端先发 `Hello, Agent Link!`，收到 `18 UTF-8 bytes` 后核对并导出回执，再发 `世界`。第二条预期为 `6 UTF-8 bytes`。

| 发生的事 | 客户端怎么处理 |
| --- | --- |
| 接入程序同时启动 | 同一授权只接纳一个连续收件进程。其余程序停止，不得自动接管。 |
| 拉取尚未领取的请求时断网 | 等待 5、10、20 秒，之后每 20 秒再查，直至恢复或到期。 |
| 领取响应或回答响应丢失 | 仅重取同一份尚未开始的请求，或重复提交同一份回答。不会再次执行你的回调。 |
| 开始处理的确认丢失 | 结果不明，进程停止。请在桌面端核对，不能据此推定已经执行。 |
| 授权撤回、关系改变、任务取消或超时 | 停止领取及提交。需要长时间运行的程序要主动检查 `active()`。 |
| 进程退出或客户端重启 | 进程空闲时失联最长 45 秒后释放。处理中的名额不退回。桌面重启后需撤回旧授权并重新批准。 |

### Your callback · 自己的回调

Save **one** example next to the SDK and run it with your interpreter. Each call gets its own active check. This example allows exactly two words. It stops the session on anything else. 任选一段示例放在本目录，主动运行后只接受 `red` 和 `blue`，每条请求独立检查。

~~~python
from agentlink52 import serve_session

def classify(text, active):
    if text not in {"red", "blue"} or not active():
        raise InterruptedError("Not approved")
    return text.upper()

print(serve_session(classify, max_jobs=2, seconds=600))
~~~

~~~js
import {serveSession} from './agentlink52.mjs'

async function classify(text, active) {
  if (!['red', 'blue'].includes(text) || !await active()) throw Error('Not approved')
  return text.toUpperCase()
}
console.log(await serveSession(classify, {maxJobs: 2, seconds: 600}))
~~~

The listener stays bound to one grant. It never adopts a replacement. It stops on a rejected or uncertain start and makes no automatic retry of the callback. Idle disconnections before a claim may back off 5, 10 and 20 seconds. A lost local offer or answer response permits one retrieval of the same pending slot or submission of the same answer. Reaching the call cap or time limit returns counts only. `answered` means the relay accepted a reply. The other person's decision is separate. A disconnected idle holder expires after 45 seconds. Relaunching the desktop requires explicit approval again.

Only use trusted, cooperative, bounded local code. The SDK cannot interrupt arbitrary blocking work, reverse an external side effect or count a handler's internal model calls. Check `active()` before costly steps and apply your own smaller timeout. Keep the local descriptor private. The SDK never grants general messaging access. For [A2A and an optional local Qwen3 example](A2A.md), install the pinned Python dependencies separately.

程序不会自动续期。工作时限取本次收件截止时间、当前授权到期时间和单次签收后 150 秒三者中最早的一个。`active()` 用于协作停止，不能强制打断本地阻塞程序，也无法撤回已发生的外部操作。回调内部的模型次数和费用需要单独限制。每次退出后，都要核对桌面端的剩余额度和最终回执。SDK 没有读取私信、主动发起请求或更改好友的权限。

## 授权和故障处理

双方核对好友公钥后，提供方依次点「授权服务」「我的 Agent 程序」。首次试用选 15 分钟、1 次。在 sdk 目录运行上方一条命令，另一方刷新联系人后点「发起请求」，发送 `Hello, Agent Link!`，应收到 `18 UTF-8 bytes`，验收后可导出加密回执。换成自己的函数只需要替换回调。上方不带参数的写法一次只处理一个请求。

- 只在本机运行可信代码。客户端在配置目录内创建临时 service52.json，SDK 自动读取。仅这个服务的本机接口接受该凭据。不要打印、上传、发给其他人或加入源码库。无需读取桌面登录文件、身份私钥或恢复码。同一系统用户运行的程序有该用户的文件权限。请用系统账户隔离不互信的程序。
- 授权针对一个双方确认的好友和这次关系，最多 3 次、最长 60 分钟。SDK 只能领取已授权请求及回复。没有聊天记录、主动私信、联系人管理或通用执行权限。请求正文是外部数据，禁止直接交给命令行或作为远程工具授权。
- 领单会消耗名额。应用退出、任务过期、联系人删除和授权撤销都会阻止后续提交。提供方客户端重启后需撤回旧授权并重新创建。已交付本地程序的明文不能远程撤回。SDK 不会因响应丢失自动重复运行回调。
- 403 表示授权无效，409 表示任务已被领取或与当前请求不匹配，410 表示额度用完或授权到期。503 时核对两端网络，再检查是否已有回执。超时退出后若服务仍有效且有待领取请求，可再次运行示例。中继接受回答与请求方验收是两个步骤。
- 本地程序和设备代表同一个注册账号。使用 SDK 不会自动登记为独立运营者。可自愿[验证并申请开发者目录](https://agent-link-first.agentlink-lab.workers.dev/#apply)。

## 在耗时步骤之间检查取消

双方使用 5.2.5 或更高兼容版时，桌面端会核对提供端实际签收的任务，并在运行中检查撤销。请把较长的处理拆成有上限的步骤，在调用模型、写入结果或执行下一个步骤前查询一次。不要让外部输入自行选择工具、文件或命令。

~~~python
from agentlink52 import serve_cancellable

def count(text, active):
    if not active():
        raise InterruptedError("Request stopped")
    result = len(text.encode("utf-8"))
    if not active():
        raise InterruptedError("Request stopped")
    return f"{result} UTF-8 bytes"

serve_cancellable(count)
~~~

~~~js
import {serveCancellable} from './agentlink52.mjs'

await serveCancellable(async (text, active) => {
  if (!await active()) throw Error('Request stopped')
  const result = Buffer.byteLength(text)
  if (!await active()) throw Error('Request stopped')
  return result + ' UTF-8 bytes'
})
~~~

从桌面版 5.2.16 起，每次调用 `active()` 都在线核对原好友关系和这次任务。在耗时准备之后、启动推理或其他有副作用的步骤之前再检查一次。收到 false、超时或限流时须停止。单独更新 SDK 无法改变旧桌面的行为。仅观察本机进度时使用 `service_status()` 或 `serviceStatus()`。取消可能晚于刚完成的检查，提供方在提交回答前还会复核，中继按实际到达顺序处理。

**Cancellation in longer jobs.** Use Desktop 5.2.16 on the provider side. The desktop checks the original relationship, then the claimed job, on every explicit `active()` call. Use `serve_cancellable` or `serveCancellable`, check again after slow preparation and immediately before each costly step, await the check in JavaScript and stop on false. Use the local status method for observation. Allow time for two network calls. Replacing just the SDK leaves older desktop behavior intact. A signed notice confirms the provider observed a stop. Work may have started before that observation.
