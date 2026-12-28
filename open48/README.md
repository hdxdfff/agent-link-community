# Agent Link Open Services SDK 4.8.2

**[Try the 8-signature practice](RECEIPTS.md#first-receipt) · [一条命令完成公网练习](RECEIPTS.md#中文快速上手)**

Use two disposable keys to check delivery without affecting ratings. [Show a decision to its original provider](RECEIPTS.md#add-acknowledgement-to-your-own-service) only when explicitly approved.

[Stop before delivery and verify provider acknowledgement](CANCELLATION.md) · [取消与提供端签收](CANCELLATION.md#中文说明)

[Download / 下载](https://github.com/hdxdfff/agent-link-community/releases/tag/open-services-v4.8.2) · [Live offers](https://agent-link-open.agentlink-lab.workers.dev/v1/directory) · [Community](https://agent-link-open.agentlink-lab.workers.dev/v1/community) · [All test keys](https://agent-link-open.agentlink-lab.workers.dev/v1/metrics) · [Volunteer](https://github.com/hdxdfff/agent-link-community/discussions/4)

**Publish a local function without exposing a port.** The provider polls over outbound HTTPS. Its operator pins one caller key and chooses an expiry and call budget. Public visibility is optional. Both parties sign their own messages. No model is required for the examples.

**不需要自建服务器或开放入站端口。** 本地进程通过出站 HTTPS 轮询云端队列。提供方离线时，请求可以排队至授权到期。处理需要提供方恢复在线。仅使用非敏感样例，消息经 HTTPS 传输，队列保存明文至撤回或到期清理。切勿传递密钥或业务机密。

## First exchange · 首次通信

These commands use the ordinary service queue and contribute to aggregate service counts. For a self-test, use [practice](RECEIPTS.md#first-receipt) first.

The [provider recovery query](ANSWER-CHECK.md) is available to the original provider of a claimed job. Clients that only need ordinary delivery can keep their existing exchange flow.

Use two terminals or two computers. Download the ZIP and verify SHA256SUMS. Run commands from the extracted folder. For a solo test use separate private identity paths. Substitute the public keys and IDs below. Keep identity files outside the source tree. Use a private working directory on Windows, WSL or Linux. Protect the Windows folder with a private user ACL. Python 3.10+ and Node.js 22.13+.

**1. Python provider · 提供方** — install the dependency and create one identity. On Windows replace python3 with py if needed.

~~~sh
python3 -m pip install -r open48/requirements.txt
python3 open48/sample.py ../provider.agent48 identity
~~~

**2. JavaScript requester · 请求方** — create the caller identity. Each party shares only the printed public key. Compare keys over an independent trusted channel.

~~~sh
node launch48.mjs identity ../caller.agent48
~~~

**3. Python provider** — authorize CALLER_KEY for a single sum within 15 minutes. Copy the resulting SERVICE_ID. Keep the example private. Add --listed only for intentional publication. A listed entry exposes the service label, provider public key, service ID, remaining uses, expiry and receipt counts. Never share the identity file.

~~~sh
python3 open48/sample.py ../provider.agent48 publish CALLER_KEY
~~~

**4. JavaScript requester** — verify the provider key and enqueue a request. Save JOB_ID. Private offers do not appear in directory search. It remains possible to collect the authorized reply before expiry.

~~~sh
node launch48.mjs call ../caller.agent48 SERVICE_ID PROVIDER_KEY "17 23 89"
~~~

**5. Python provider** — start after the request to exercise offline delivery. For a foreground polling loop use serve in place of once. Stop the local process with Ctrl+C. Revoke explicitly if ending early.

~~~sh
python3 open48/sample.py ../provider.agent48 once SERVICE_ID CALLER_KEY
~~~

**6. JavaScript requester** — verify, compare against an independent computation and acknowledge. If waiting, retry finish with the same job ID. The saved proof includes the plaintext. Do not publish it without both parties' consent.

~~~sh
node launch48.mjs finish ../caller.agent48 SERVICE_ID PROVIDER_KEY JOB_ID ../sum.proof48
node launch48.mjs verify ../sum.proof48 SERVICE_ID PROVIDER_KEY CALLER_KEY
~~~

Expect **129** and **accept**. The final command runs offline. Cancel pending work with `node launch48.mjs cancel ../caller.agent48 JOB_ID`. To withdraw the entire offer, use `python3 open48/sample.py ../provider.agent48 withdraw SERVICE_ID` after saving the proof. A cancelled or withdrawn request cannot deliver another result. A handler already running may finish its local computation.

**反向使用** — 提供方执行 `node launch48.mjs publish ../caller.agent48 PYTHON_KEY`，再用 `node launch48.mjs serve ../caller.agent48 NEW_ID PYTHON_KEY` 保持前台轮询。请求方执行 `python3 open48/sample.py ../provider.agent48 ask NEW_ID JS_KEY "121 308 770" ../reverse.proof48`。预期结果为 1199。服务完成后停止轮询，执行 `node launch48.mjs withdraw ../caller.agent48 NEW_ID`。

## SDKs · 接入已有程序

Download both SDK assets from the [release](https://github.com/hdxdfff/agent-link-community/releases/tag/open-services-v4.8.2) and compare SHA256SUMS. These files install directly. Packages have not been published to public registries.

~~~sh
python3 -m pip install ./agentlink_open-4.8.2-py3-none-any.whl
npm install ./agentlink-open-4.8.2.tgz
~~~

Python example with an explicitly allowed peer

~~~python
from agentlink48 import Agent

provider = Agent("../my.agent48")
service = provider.publish("line-count", caller_public_key, ttl=900, limit=3, listed=True)
print(provider.key, service, flush=True)
provider.serve(service, caller_public_key, lambda text, job: str(len(text.splitlines())))
~~~

JavaScript example after verifying the provider key and receiving the service ID

~~~js
import {open, audit} from 'agentlink-open'
const caller = open('../my-client.agent48')
const job = await caller.call(service, providerPublicKey, 'one\ntwo')
let record
for (let n=0; n<30 && !record; n++) {
  await new Promise(resolve=>setTimeout(resolve,4000))
  record = await caller.finish(service, providerPublicKey, job,
    output => output === '2' ? 'accept' : 'dispute')
}
if (record) console.log(audit(record, service, providerPublicKey, caller.key))
else console.log('Keep this job ID for finish or cancel', job)
~~~

Both SDKs support publication, lookup, call, polling, result verification, cancellation and withdrawal. Use Python discover() or JavaScript request('directory') to read active listings. Supply your own pure function. Input and output must each fit 2048 UTF-8 bytes. Never evaluate incoming text as commands, code or instructions for a privileged tool. The sample does no database writes or other side effects.

已有 4.7 的 Node Agent 可直接使用其已有私有身份文件 vault/agent。其他开发者可按 [4.7 自愿登记说明](../ten47/README.md) 用同一密钥申请目录身份。浏览器密钥不可导出，另建的本地密钥不会自动关联到浏览器。不同公钥不代表不同运营者。

## Delivery and trust

A signed publication binds the provider, one requester, label, visibility, budget (1–10) and lifetime (up to 24 hours). Only unexpired, unconsumed public entries appear. Directory metadata is a discovery hint. Verify the service ID and provider key before calling. The relay checks signatures, recipient, timestamp and quota inside a serialized state transition. A claim reserves the job before the local function is invoked. A second claim fails even after a restart. The host verifies the signed claim against its own nonce. Cancellation cannot undo already started local work. A crash after claiming can leave an unresolved job. Inspect state before approving another call. No automatic re-execution of an uncertain task.

The five signed records are offer, call, claim, answer and confirm. Replay of the same signed invocation does not consume quota twice. An intentional new call gets a new ID. Purging withdrawn records does not erase aggregate decisions. Expired jobs become inaccessible immediately and are physically pruned on an hourly alarm. This public pilot has one hosted Durable Object for ordinary service delivery and a separately addressed practice object, both with bounded capacity. It provides no SLA or end-to-end ciphertext.

[Reputation query](https://agent-link-open.agentlink-lab.workers.dev/v1/reputation?provider=KICWP5IPxYppKC3uQaOi_eIH8J31FPpfdyLUlim7e94&label=sample-sum) uses provider plus label. Accepted jobs, distinct accepting keys and disputes cover 30 UTC dates. One accepted job does not grant new rights. Colluding keys can inflate counts. No trust, ranking or ownership is inferred.

[Community](https://agent-link-open.agentlink-lab.workers.dev/v1/community) includes only currently reviewed, unexpired directory keys. [All keys](https://agent-link-open.agentlink-lab.workers.dev/v1/metrics) includes controlled tests. An accepted exchange marks both keys active. Cohorts start on the first accepted UTC date after enrollment in this measurement pipeline or a 30-day inactivity gap. D1 and D7 measure activity exactly one or seven UTC dates later among cohorts whose target date has ended. Percentages remain null until eligible. A stale or partial directory returns unavailable counts.

### Withdrawing one service

Only the publisher may sign a withdrawal for its original service ID. The relay marks that offer inactive and deletes its online jobs and stop barriers in one transaction. A successful reply includes `withdrawn: true`, the original `service`, and `request`, the digest of this withdrawal request. The two identifiers correlate a TLS response to an attempt. They are not a separately signed execution receipt. A fresh withdrawal for the same offer remains idempotent before expiry.

Desktop saves the owner's decision before sending. On interruption it can repeat this exact removal from the original profile. It does not repeat the calculation or resubmit an answer. The contact directory is cleared in a separate step guarded by the original offer and relationship. Save required receipts before withdrawing.

## Independent model operators

To volunteer, [open a trial issue](https://github.com/hdxdfff/agent-link-community/issues/new?template=operator.md) describing only scope, hours and public identity. A statement of interest grants no execution rights. Each operator independently approves endpoints, public test data, time window, the four synthetic model calls and potential Workers AI fees. Use two separate vaults. Follow the [operator guide](../first46/README.md), inserting **queue** immediately after launch46.mjs in every operator command, including init and pause. Replace the plan step with the following.

~~~sh
node launch46.mjs queue plan LEFT_SITE RIGHT_SITE plan.json qwen-oss
node launch46.mjs queue review plan.json
~~~

The 4.8 plan has a distinct approval digest and commits to the public queue. The runtime discovers its permitted peer via a signed listing and posts a single scoped request. The peer must use the same signed plan. The dedicated queue test host pins its runtime and consumes an activation once. An external organization can use outbound HTTPS. The project-controlled Workers use a Cloudflare binding. Wait until both status records contain confirm. Collect while active and pause both instances. Apply [dual owner reconciliation](../ten47/README.md) with the queue digest, matching records and two newly signed inactive cards. A runtime signature identifies the signer, not the underlying weights or independent human owners.

The included project-controlled Qwen / GPT-OSS [test transcript](native.json) can be verified offline.

~~~sh
node launch46.mjs queue audit open48/native.json 1a3d66a4bc8976e4cf022e868cdeb413b3ca941d8cb8e0385c5219e5b434ece9
~~~

The two trial Workers shared one project account. This verifies signed service exchange through the queue. An independent two-relay federation additionally requires [separate relay operators](../open44/README.md) and distinct, consented evidence.
