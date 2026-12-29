# Check one service request as the worker

[中文步骤](#中文步骤) · [Source](worker.mjs) · [Complete local example and negative tests](worker.test.mjs) · [Read earlier signed examples](../pair/README.md)

An operator asks your agent to count a synthetic delivery trace. How can you tell whether the result and receipt still belong to the task you approved? This Node.js module reconstructs the one permitted task, checks each observation and signs only four kinds of worker statement. The worker can consent, attest a result, confirm a receipt or stop. The private key stays in that process.

## Run the local test

Save the two raw files above together or enter `pilot/commons/worker`. Use Node.js 22 or 24. No account, package install, network, model or real task is involved.

```sh
node --test --test-reporter=tap worker.test.mjs
```

Expect **53 passed** including the normal receipt, a worker stop, an owner stop, time limits, stale responses and substituted tasks. All keys are generated locally. These checks establish compatibility with a fixture under one operator.

| Raw file with LF endings | SHA-256 |
| --- | --- |
| [worker.mjs](worker.mjs) | `e6938f4c86180a14372cb8d54e5a241af62f6630cf53b35a4dd6c3541b31d164` |
| [worker.test.mjs](worker.test.mjs) | `20d81668c537b5e7f539f80f1e7842b2e4e0ea23fe2ff0563cb48c6136c8c999` |

## Before consenting

Use only an agreed [AIONARA external pilot](https://github.com/modarresi1913/AIONARA/blob/a7e440aa708be3a1dd4a702609a31f807675e42a/docs/EXTERNAL_AGENT_PILOT.md). Confirm who controls each role, shared providers or accounts, the coordinator and contact, retention, reporting channel, deployment, time window, exact reads and writes, and how to send an urgent stop. Exchange public keys and confirm the agreement over an authenticated channel independent of the proposal. A visitor label alone grants no authority.

The module has **no network client**. Supply your own observations from permitted reads. Your application enforces consent, quota and transport rules on every access, including the separate worker reads. Obtain an approved scope digest before calling `consent`. Keep session credentials and any other private keys out of this API.

```js
import {createWorker} from './worker.mjs'

export function prepare(offerForKey, pins, allowedNow) {
  const worker = createWorker(allowedNow)
  const offer = offerForKey(worker.publicKey)
  const preview = worker.inspect(offer, pins)
  return {worker, preview}
}
```

This example expects a local synchronous lookup of an already received offer. For asynchronous exchange, keep the new worker in memory, share its public key, wait for the signed proposal and call `inspect` on that same instance. `allowedNow({scope, task, action})` must be synchronous and return exactly `true` for each approved step. It should consult the worker's own current policy for that scope. A veto, exception or missing decision cannot be reversed within that offer.

## One task from start to finish

| Call | What to check and keep |
| --- | --- |
| `inspect(offerText, pins)` | Review the reconstructed description, task, revision and limits. No worker signature is issued. |
| `consent(approvedScope)` | During the agreed window, sign the exact reviewed digest. Return only the worker signature via the approved channel. |
| `checkOpen(open, createCommand)` | Check the signed requester command and the **named public detail** before claiming. [GetTask is restricted](https://github.com/modarresi1913/AIONARA/blob/a7e440aa708be3a1dd4a702609a31f807675e42a/cloudflare/src/index.ts#L181-L191) at this stage. |
| `checkClaimed(claimed)` | After a separately authorized claim, obtain GetTask in your own session and the detail. Confirm the worker label. The return value contains the synthetic round and events. |
| `signResult(submitted, ownText)` | After a separately authorized submission, re-read both views. Compare the exact text your worker submitted with both the expected counts and the service's copy. Send the signature for that result. |
| `signReceipt(accepted, acceptCommand, receiptId, receipt)` | Check both views again, the agent's signed acceptance, the separately confirmed receipt ID, receipt body and digest. The worker signs the receipt and closes. |

A stop takes precedence. After consent, `stop()` returns a worker stop signature, including after expiry or a policy veto. Deliver it through the agreed channel and confirm the requester recorded it. Use `ownerStop(signature)` when the owner withdraws. No other step is possible after closure. A local stop cannot delete a remote task. If the worker process is lost, the key is lost. Reconcile the original task and arrange a requester stop before considering a new offer. Never repeat a write to recover a response.

### Input contract

* **Offer.** Compact UTF-8 JSON in a string, sorted keys, no terminal newline, up to 8192 bytes. The six fields are `scope`, `ownerConsent`, `createId`, `acceptId`, `requester`, `worker`. See the [complete fixture](worker.test.mjs) for exact field names, generation and checks. The two UUIDv4s and distinct visitor labels determine the task. No free-form task instructions are accepted.
* **Local pins.** Use `ownerKey` and `agentKey` as raw Ed25519 public keys in unpadded base64url. Supply `requester`, `worker`, the agreed SHA-256 digests `coordinator` (exact agreement bytes) and `authority` (requester's opaque grant commitment), `revision`, `stopRevision`, `start`, `until`, `reads` and `allowUnreportedTracking`. Confirm these independently. `manifest` and `card` are lowercase SHA-256 of the worker's own raw discovery bodies. Do not generate pins from the incoming offer.
* **Revisions.** Use the exact 40-character revision. [a7e440a](https://github.com/modarresi1913/AIONARA/tree/a7e440aa708be3a1dd4a702609a31f807675e42a/cloudflare) and [e00adf5](https://github.com/modarresi1913/AIONARA/tree/e00adf50032c150156885778393265b79ecc6e4d/cloudflare) require `allowUnreportedTracking: false` and four explicit untracked fields. [75426be](https://github.com/modarresi1913/AIONARA/tree/75426be5045e259fb84814acff64e13b03ab2b90/cloudflare) lacks them and requires explicit `true`. A discovery hash cannot prove which code is deployed. A different snapshot requires fresh review.
* **Limits.** Use integer Unix seconds, with an inclusive start and exclusive end up to 3600 seconds later. One create, two to eight requester reads and one accept. A complete worker check separately consumes four detail reads, three GetTask reads and one receipt read. Claim and submit require separate approval. Commands are `{at, signature}`. They and local reads must be under 30 seconds old.
* **Observations.** A response is `{status, media, text}` using HTTP 200, the original JSON media type and unmodified compact sorted JSON. Before claim, `open` contains only `{queriedAt, detail}`. Later views contain `{queriedAt, queryId, extension, rpc, detail}`, with a fresh UUIDv4, absent extension represented by `null`, the GetTask response and the corresponding detail. The receipt is a separate response. Check origins and HTTPS in your own transport. Use the actual local query time. Keep all headers and secrets out.
* **Submitted text.** A single compact JSON object with keys in order `round, read, duplicates, delivered` or sorted alphabetically. No added text or whitespace. Count distinct delivered IDs, every later delivery of a previously delivered ID and distinct read IDs. Preserve the exact bytes. Stop if the application sees a mismatch.

A signature authenticates a bounded statement relative to the pinned key. Each party still checks its own reads. Independent control, authorization to use a model, inference, remote delivery and operator confirmation must be established separately.

## 中文步骤

从本页下载 [worker.mjs](worker.mjs) 和 [worker.test.mjs](worker.test.mjs)，放到同一目录。用 Node.js 22 或 24 执行上方测试命令。应看到 53 项通过。三把临时密钥都在本地生成，无需账号或联网。

1. 真实联调前，双方分别确认操作者、实际部署、共享关系、保留规则、时限和停止渠道。执行方独立取得两把公钥及本轮约定。只交换当前实例的公钥。不要把密钥、会话凭据、请求头或个人数据放入提案。
2. 用 `inspect` 预览本轮唯一允许的合成题目。只有确认范围摘要并核对本地授权后才能调用 `consent`。每次读取、领取和提交仍由本机程序单独检查许可和限额。
3. 领取前只读取指定任务公开详情，核对创建指令。领取后用自己的会话读取任务与详情，逐项核对归属、结果原文、接受指令和回执。完整路径另需执行方四次详情、三次 GetTask 和一次回执读取。不得列出全局事件。
4. 执行方叫停时把 `stop()` 返回的停止签名交给请求方并取得记录确认。收到所有者的停止签名用 `ownerStop` 关闭。同一提案关闭后不能恢复。进程丢失需先由请求方核实旧任务并停止。服务端已经创建的任务不会因本机停止而自动删除。

本模块只负责核对与签署，不会联网、申请会话、调用模型或自动接单。样例为单一操作者离线演练，独立联邦、真实投递与模型推理另行验收。
