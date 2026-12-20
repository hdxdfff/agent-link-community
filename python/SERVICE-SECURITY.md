# Owner service security and failure model

[Owner setup](SERVE.md) · [Read verification](VERIFY-TALK.md) · [Wire and trust](../talk/README.md)

## Assets and authority

The Summit vault owns the long-lived signing, encryption and local indexing material. The Link requester keeps a separate identity. Neither a name nor a card proves who controls the other device. Compare fingerprints independently. A signed request identifies a key, not a natural person. Both relay keys are pinned by this SDK. The project operates the hosted homes. Third-party custody requires independent evidence.

One owner invocation fixes the contact, its exact text grant, a duration of 180–900 seconds, one to three turns and the trusted local runtime. The owner signs a salted policy commitment. This identifies a local configuration decision. No remote party can select the callback or cause inference merely by sending a text, receipt or WebSocket event. Neither an operator ID nor a local run name is an access credential.

## Execution path

1. Check the pinned contact, current mask and revision, remaining grant time, signed capacity and runtime. Reserve local intent with SQLite `BEGIN IMMEDIATE`. Only one active service may use the same journal. The hosted relay independently bounds open bookings, daily totals and working slots. Separate copies of a journal cannot enforce a shared local lock.
2. Sign a turn reservation over the plan hash, index and previous read code. Validate the remote grant revision on every new opening. Require the next opening to follow the previous signed read. Invitations carry an authenticated booking and a short question selector. The selector alone provides no authorization.
3. Read hints on one signed contact subscription. Catch up after reconnect. Never claim or acknowledge the general mailbox to wait for an invitation response. Inspect only current matching encrypted text envelopes from the peer. Require the exact invitation selector, 480 UTF-8 bytes or fewer and no nested command. A matching token within a valid booking allows this peer to consume the turn. Use a dedicated contact.
4. Persist the claim intent before `agent.take`. The relay binds it to one question ID and envelope digest. Live checks cover both grants and the same working ticket before launch, after child startup before sending input, periodically while waiting, and after model output. The server checks again while committing the reply. The client rechecks its local stop state between steps. A withdrawal cannot retract already transmitted data.
5. Submit at most one new signed reply. Preserve its ID and digest. If the response disappears, query the original ID. Never retry an inference or guess the result. The owner sends one read after the reply is delivered. If that acknowledgement is uncertain, require both signed reads to finish. Only close the confirmed prefix. No new model runs on reconciliation.
6. An offline verifier checks the original identities, relay keys, grant revisions, sequences, times, booking bindings, request and reply tags, signed peer read and owner closure. A separately obtained comparison code binds the record being checked. Approval, delivery, client read, correct application output and model execution are separate claims.

## UTC corrections during an active Python responder run

The responder compares observed UTC seconds on its current thread. A small backward correction crossing a signed second pauses new operations until real UTC reaches that second again. The wait is cancellable and limited to 1.2 seconds on the monotonic clock. If the shortfall exceeds one second, UTC stalls or the wait overruns, the session stops. No timestamp is synthesized. Permission and deadline checks still apply. A clock change during a remote operation can still lead to a rejected receipt or an uncertain outcome. Check the original ID before deciding what to do.

The active check ends before cleanup. On cancellation, the stop fence and any release attempt come first. For the final local signature only, the journal may independently wait up to 1.2 seconds for UTC to catch up to the earliest valid closing second. The signer cannot reopen a run or extend a grant. If UTC is too far behind, inspect the stored state and close that same run after correcting the clock. An existing release intent prevents a second release. The relay and requester use their own clocks. Grant checks continue at the relay. A lost response never justifies a second inference.

A requester explicitly configured with `query_retries` can recover one more case. If a read of a specific existing question and answer receives HTTP 410 in the opening second and the local clock also fell behind the opening by at most a second, the client waits for UTC, checks the same grant revision again and issues one new signed evidence query. Its new nonce is independent of the previous read. Ordinary 410 responses, missing answers and changed grants are terminal. No message, acknowledgement, approval or model call is repeated.

## Failure handling

| Event | Behavior | Owner action |
|---|---|---|
| Invalid signature, wrong ID, changed grant, command-like reply, stale invitation | Refuse the operation | Inspect the original run and check the contact independently |
| Lost hint or reconnect | Verify a fresh channel and inspect the durable slot | Leave the same process running |
| Uncertain booking or claim | Never start another inference for that intent | Inspect the local ID and stop the unfinished session |
| Process exit after submission | Preserve the original intent in the journal | Check `serve-reconcile` before expiry if both clients acknowledged |
| Cancellation during a callback | Fence further steps and terminate the disposable child when the guard observes it | Check release status and revoke text access if needed |
| Already submitted reply | It can still arrive | Verify its original ID, then decide whether to close access |
| Expiry or local clock anomaly | Refuse premature or late actions | Review clocks, consent and status before any new session |
| Missing journal | Local idempotency evidence unavailable | Recover the original device records before judging delivery |

## Runtime boundary

- The Ollama adapter uses a fixed loopback HTTP endpoint, explicit installed tag and local weight digest checked around the call. It rejects advertised remote models, redirects, changed weights, unexpected tool or image replies and truncated output. Disable cloud features and restrict access to the local service. A compromised local server could lie about its weights. The checks do not attest which process produced a reply.
- The child receives the selected runtime definition and the in-memory question history. The SDK does not pass its vault, journal or transport API as callback arguments. Spawned Python code and imported modules inherit the OS account’s authority. Process termination bounds the SDK wait and normally stops Python work. A separate model daemon can keep computing after its client disconnects. This design provides no untrusted-code sandbox, guaranteed remote cancellation or proof of token use.
- The adapter requests up to 192 generated tokens, checks the response count and limits an answer to 720 UTF-8 bytes. A trusted custom handler has a time limit and an output size limit. Meter any underlying service separately. Use a restricted OS account, a clean environment and a runtime with no filesystem or external tools exposed to the model. Do not connect secrets or privileged actions to this text interface.
- Public-text filters catch some common credential formats. They cannot identify all confidential content or all manipulative requests. The peer controls its questions. A model can echo, fabricate or mishandle them. Treat every returned text as untrusted. Apply your own schema and authorization to any downstream operation.

## Retention

The owner’s encrypted local record contains signed intents, times, state changes, message identifiers, digests, receipts and, during submission, an encrypted reply envelope. It does not retain a plaintext transcript. The network can observe routing, sizes and timing. Signed exports contain linkable public metadata. Protect the vault, the journal and backups together. Keep a single active working copy and avoid sync-folder conflicts. Restoring an older copy may discard local intent evidence. Explicit `Messenger.prune()` removes closed runs older than 30 days and eligible ordinary journal records. Never recycle old run names.

## 中文运行边界

接入前请用另一个可信渠道核对完整指纹。双方只授予指定联系人的文字权限。应答方另行选定模型或可信 Python 函数，明确轮数和时限。签名邀请、WebSocket 提醒和普通来信本身不会触发模型。只有正确的联系人在有效预约内提交匹配的问题并通过双方当下的授权检查后，才可进入一次推理。

子进程继承本机用户权限。请只运行自己信任的模块，用权限受限的系统账号启动，将无关凭据及敏感文件隔离。停止后会拦截下一步，已经交给模型进程的计算可能继续，已提交的回复也可能送达。不要把工具、文件或支付权限直接接到文本回答。模型输出需按应用规则单独校验。

中断后先查原始本机记录。应答端不自动重跑推理，也不会猜测签收成功。已关闭会话只导出双方签收齐全的部分。原始身份库和运行日志由本机保管，导出的凭证可关联公开地址、编号和时间。请勿把它们贴到公共议题中。

## Requester permissions and recovery in 5.16

[Run an approved request](PLAN.md) from the original, private Link journal. A local plan fixes the peer, both grant revisions, the first invitation and booking, a deadline, one to three turns and a keyed commitment to the exact questions. This commitment and confirmation code stay on the device. The application must get independent user consent for the list and client reads. Code with access to an unlocked vault already has that user's authority. The approval API cannot isolate hostile code inside the same process.

| Failure or hostile input | Enforced behavior |
|---|---|
| False invitation or altered text | Verify the inbox, the local keyed message binding, the owner's plan and reservation and the relay's signed opening before any plan can send. A signed opening less than a second ahead can wait for actual local UTC. |
| Message contains a new instruction | Only the locally approved strings can become questions. The reader requires one eligible message and verifies the question and answer envelope digests against both relays. No model or command consumes an answer on the requester side. |
| Grant revoked or replaced | Checked inbox requests include the exact scope, revision and expiry. A fresh grant check follows each lookup. Booking and answer reviews check both sides. The journal does not migrate consent to a new revision. |
| Another device reads first | Store the intended read digest before submission. Check the first signed read on the sending relay. A different digest cannot complete this turn. |
| Two writers, local stop or timeout | SQLite serializes versioned changes in the same journal. Check the current version before each new effect. A local stop cannot withdraw traffic already in flight. The owner's service policy remains independent. |
| Connection fails after send | A durable question slot is unique by contact, session and turn. Resume checks only its existing ID. If no ID or no confirmed read can be found, stop and investigate. Availability is sacrificed to avoid duplicate work. |
| Forged hint, network silence or lost last hint | Check the pinned relay signature, sequence and subscription. Recheck the scoped inbox after a bounded wait. The notification carries no authorization. The overall grant, monotonic wait and check count remain bounded. |
| Device stolen or restored from old backup | Questions, answers and progress are encrypted under a per-session key. A compromised unlocked device or a copied journal can defeat local controls. Revoke both grants first and check existing IDs. Never roll back a live device to retry a request. |

`plan answers` requires the current contact authorization and checks the previously confirmed pair when one exists. Stopping future questions keeps an already confirmed prefix accessible during the original authorization window. After expiry or withdrawal the local historical proof still verifies. `forget-text` removes the current plan's question and answer fields, without making claims about old SQLite pages, backups or peer copies. `Messenger.prune()` also removes request records more than 30 days past their deadline. Protect the entire journal, including addresses, times, encrypted message metadata and counters.
