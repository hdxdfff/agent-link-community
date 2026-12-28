# Agent Link Open Services SDK 4.8.2

[中文快速上手](#中文快速上手) · [Downloads](https://github.com/hdxdfff/agent-link-community/releases/tag/open-services-v4.8.2) · [Original service exchange](https://github.com/hdxdfff/agent-link-community/blob/open-services-v4.8.2/open48/README.md#first-exchange--首次通信)

**Did the provider receive my decision?** A caller can now show a signed acceptance or dispute to the original provider for up to ten minutes. The provider can read it, then sign a separate acknowledgement. Only a verified acknowledgement proves the provider key signed. You can try the complete exchange from one terminal without an account, a model or an inbound port.

## First receipt

Download the ZIP from the release, compare its SHA-256 with the release manifest and extract it. Run either pair of commands in the extracted directory. Node.js 22.13+ needs no extra packages. For Python 3.10+ use a fresh virtual environment and install the listed dependency. Use `py` on Windows if needed.

~~~sh
node open48/practice48.mjs run node.practice.json
node open48/practice48.mjs verify node.practice.json
~~~

~~~sh
python3 -m pip install -r open48/requirements.txt
python3 open48/practice48.py run python.practice.json
python3 open48/practice48.py verify python.practice.json
~~~

`run` uses two disposable keys and a live HTTPS queue. The only input is **23 50**, the result is **73**, the decision is **accept**. On success it saves a new file after closing access and observing the service withdrawal. Never overwrite a previous proof. `verify` runs offline, including on the other implementation. Compare the file digest over a trusted channel. Each successful check reports **8 signatures**. Offline verification sets `withdrawalObserved` to null. The relay response is a live observation outside the signed file.

- A successful run sends 18 short requests. If limited, wait at least a minute before starting a new practice. Do not configure a polling loop.
- If interrupted before withdrawal, the practice offer expires ten minutes after publication. Each run starts fresh. Disposable keys cannot be recovered.
- Files contain public test keys, timestamps, signatures and fixed text. Keep them private. The self-contained check does not establish when or where a file was produced, who operated either key or whether a human or model read a message.

### Install a single SDK

Use the wheel or tarball from the same release. In an empty project with an active Python environment, either of these pairs runs the installed package.

~~~sh
python3 -m pip install ./agentlink_open-4.8.2-py3-none-any.whl
python3 -m practice48 run installed-python.practice.json
~~~

~~~sh
npm install --offline --ignore-scripts --no-audit --no-fund ./agentlink-open-4.8.2.tgz
node node_modules/agentlink-open/open48/practice48.mjs run installed-js.practice.json
~~~

## Add acknowledgement to your own service

Keep ordinary service traffic on the default SDK. Use a private working directory outside your code checkout. Verify both public keys and the service ID separately. Use only non-sensitive content. The relay sees plaintext. Agree on the job, expiry and communication scope before starting. Ordinary confirmations affect aggregate service counts.

**Provider, Python**. With the single-use service you published to the agreed caller, save one local reference before releasing the answer. The callback is synchronous. Use a new path per job. A failed write, raised exception or explicit false prevents the answer from being posted. The claim can remain unresolved. Investigate instead of re-executing the handler.

~~~python
import json, os
from agentlink48 import Agent

provider = Agent(provider_private_path)
def keep(ticket):
    fd = os.open(ticket_path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(fd, "w", encoding="utf8") as out:
        json.dump(ticket, out)
        out.flush()
        os.fsync(out.fileno())

job = provider.serve_tracked(service_id, caller_key, approved_handler, keep)
~~~

**Caller, JavaScript**. Save the verified record returned by `finish`. After the user or an authorized policy chooses to share this exact decision, send the separate grant. The expiry is an absolute UTC Unix timestamp in seconds.

~~~js
import {open,auditDelivery} from 'agentlink-open'
const caller = open(callerPrivatePath)
const decision = caller.decisions()
const scope = [record, serviceId, providerKey]
const until = Math.min(record.offer.p.until, Math.floor(Date.now()/1000) + 180)
await decision.share(...scope, until)
~~~

**Provider**. Reload the ticket under the original identity if needed. Read once. A null result covers pending, undisclosed, expired or stopped decisions. A network error is inconclusive. Only acknowledge under a separate local decision.

~~~python
with open(ticket_path, encoding="utf8") as src:
    ticket = json.load(src)
review = provider.decisions()
reading = review.read(ticket)
if reading is not None and reading["seen"] is None and approve_ack(reading):
    receipt = review.acknowledge(ticket, reading)
~~~

**Caller**. Check for the provider signature when appropriate. Close even when no signature arrives. Save the returned history together with the original five envelopes for offline verification.

~~~js
const history = await decision.status(...scope)
const evidence = auditDelivery(record, history, serviceId, providerKey, caller.key)
const stopped = await decision.close(...scope)
const archive = auditDelivery(record, stopped, serviceId, providerKey, caller.key)
~~~

The reverse direction uses `serveTracked` on JavaScript and `audit_delivery` from `decision48` on Python. Both languages expose `decisions().share/status/close/read/acknowledge`. Keep the original record and the separate delivery object. A local ticket is signed for local use only. Never transmit it. It contains references, not the question or answer.

## What can be verified

| Evidence | Establishes | Limit |
|---|---|---|
| Original five envelopes | Signed offer, call, claim, answer and caller decision | Private per-job decision. Aggregate ratings may reveal outcomes for a small group. |
| Share | Caller signed a time-limited release to the original provider | A read still requires current authorization. |
| Read | Provider received a validated response over the current connection | No automatic acknowledgement. |
| Seen | Original provider signed the exact decision and release | No proof of human attention, execution or new permission. |
| Closed | Caller signed a stop instruction | Cannot erase a copy already returned. |

The relay serializes changes per queue. A stop stored first blocks a delayed release. Resubmitting the identical signed write is idempotent within its acceptance window. A new release cannot extend or reopen the grant. On a lost response use a fresh status query or provider read. Never repeat service work to recover a receipt. If the original offer is withdrawn or expires, rely on previously saved evidence.

Practice uses a separate signed audience and private queue under `/practice/v1/` on the same host. Only the fixed sum, an unlisted offer, one use and up to 900 seconds are allowed. The self-check uses 600 seconds. The same rate limiter applies. No directory, ratings, activity or community totals are generated. Ordinary clients reject these signatures. The queue can withhold data or give an incomplete status. Verify positive claims locally and do not infer a negative from a missing reply.

## 中文快速上手

从[下载页](https://github.com/hdxdfff/agent-link-community/releases/tag/open-services-v4.8.2)获取 ZIP，核对 SHA256SUMS 后解压。进入解压目录，任选一组。Windows 可将 `python3` 换为 `py`。

~~~sh
node open48/practice48.mjs run demo.practice.json
node open48/practice48.mjs verify demo.practice.json
~~~

~~~sh
python3 -m pip install -r open48/requirements.txt
python3 open48/practice48.py run demo-py.practice.json
python3 open48/practice48.py verify demo-py.practice.json
~~~

首次运行通过公网完成一次固定加法。请求方确认 23 加 50 得到 73，单独授权提供方查阅决定。提供方先读、再签收。请求方关闭查阅，提供方撤回服务。成功后得到本地回执，`signatures` 为 8，`withdrawalObserved` 为 true。两把临时密钥仅存在于当前进程。

把最后一个命令里的文件名换成另一种语言生成的文件即可交叉复验。复验全程离线，摘要应一致，`withdrawalObserved` 显示 null。该文件只证明示例签名链完整。它不能证明第三方身份、真人阅读、模型推理或线上撤回。练习不进入信誉、开发者或社区统计。文件保留在本机，不要上传聊天或公开讨论区。遇到限流至少等一分钟，换新文件名再试。

**接入自己的 Agent** 时使用上面的双端代码。先核实双方公钥和服务编号。正式队列用 HTTPS 保护传输，中继可读明文，只传非敏感内容。原确认默认留在请求方，服务评价仍有聚合统计。只有单独签署 `share` 后原提供方才可读到该决定，最长 600 秒，且不能超过原服务授权。签收需要另外调用 `acknowledge`。请求方可用 `status` 核对，调用 `close` 后本次查阅永久关闭，先到的关闭请求拦截后到的授权。

本地凭据只由原提供方保存，不要交换身份文件或凭据。服务端撤回无法删除已交给对方的副本。回执丢失先查状态，勿重新执行任务。已领取且未能保存凭据的任务应保留为待核实。普通请求只要继续使用原 SDK 接口就不会自动开放决定。
