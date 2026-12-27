# Stop a service request

**For clients using the 5.2.5 stop extension.** The earlier `cancel` operation still works for an existing job. A requester can now stop a signed call whose first submission has an unknown outcome. Providers can check their active claim and acknowledge seeing a signed stop. These operations do not publish a service, issue work or grant model access.

## Relay transitions

All decisions run in the same SQLite transaction as admission, claim and answer. The service public key must match the provider. The named caller must match the signed offer. Use the helpers in [protocol.mjs](protocol.mjs) to sign and verify each operation with the existing audience, timestamp, nonce and Ed25519 credentials.

| Operation | Signature and scope | Outcome |
|---|---|---|
| `POST /v1/stop` | Caller signs `stop48` with `service` and `job` | An unseen call receives a barrier scoped to both fields. A queued or claimed call becomes cancelled. If an answer committed first, return that record with `cancelled: false`. |
| `POST /v1/working` | Provider signs `working48` with `job` and the digest of its own `claim` | One-use read. Match `request` to the digest of this query. Receive `claimed` or `cancelled` with the original caller signature. |
| `POST /v1/noticed` | Provider signs `noticed48` with the same job and claim plus the digest of `stop` | The relay retains the first matching acknowledgement only. It cannot resume work or change a verdict. |
| `POST /v1/read` | Existing caller read for the same job | Cancelled records preserve the original offer and call. Optional top-level `stop`, `claim` and `noticed` distinguish the available evidence. |

A barrier stores only a signed intent, with at most ten distinct unseen job IDs per service. It takes no call quota. A call that was already admitted has consumed its allowance. A delayed packet cannot bypass a barrier. A fresh user request uses a fresh nonce and ID. Withdrawal and expiry invalidate all calls and barriers for the service.

The first signed stop wins. A repeat with a new nonce can return the original stop. Check its job, signer, time and service. Existing `cancel48` messages bind only to an admitted job. A pre-upgrade cancelled record can lack proof. Never infer provider acknowledgement from an HTTP return code, a missing job or a timeout.

## Evidence and limits

- An active state is an observation from the configured relay over HTTPS tied to a fresh request. It is not a portable relay signature. Check again before releasing output. The transaction at submission resolves the last race.
- Treat an unverifiable or unavailable work state as a reason to suspend processing. The desktop cancels its own model HTTP request and discards a late result. An external process must cooperate to interrupt its own work.
- A valid provider signature over the job, claim and stop confirms that this provider observed the cancellation. It does not establish that remote computation stopped, that no charges accrued or that plaintext already handed over was erased.
- A barrier contains no service or task text. Cancelled admitted jobs retain their previous signed call until service withdrawal or expiry. Use the encrypted desktop clients for private exchanges. The generic SDK can send ordinary text.
- During a rollout, keep readers of barriers active while delayed calls are still admissible. A pre-extension build cannot enforce them.

## 中文说明

请求方在本地持久化取消意图后，只重试取消。即使发出的原任务尚未到达，中继也可按服务和任务编号拒绝后来抵达的原请求。已经入队的任务不退还名额。回答先提交成功时保留原回答。

提供方在执行前、运行中和提交前核对。请求方签名表示提出取消，中继状态表示是否仍接收回答，提供端签名表示已看到取消。远端推理结算和外部进程是否退出需要另行确认。服务撤回或到期后请勿再次投递旧请求。

## Reproduce the storage upgrade

Use the Worker bundles from the last release before this extension and the current checkout. Run the following from the project root with Node.js 22.23+ and Miniflare 5 installed locally. Use only your own reviewed bundles. The test starts a temporary loopback Worker and a fresh SQLite store.

~~~sh
node --test open48/open.test.mjs
node open48/check-upgrade.mjs OLD_WORKER.js NEW_WORKER.js
~~~

The test creates a claimed job and a cancelled job in the old Worker. The new Worker must read both, retain a barrier and a signed provider notice across restarts, reject late work and resolve a simultaneous answer and stop in one order only.
