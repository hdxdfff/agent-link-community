# Verify a completed or canceled A2A Task after deletion

[Live Agent Card](https://agent-link-tasks.agentlink-lab.workers.dev/.well-known/agent-card.json) · [A2A extension declaration](https://a2a-protocol.org/v1.0.0/specification/#46-extensions) · [Node verification code](task-proof.mjs)

## One workspace, two decisions about delivery

This optional Agent Link profile adds two independently checkable statements. A temporary caller key signs one random synthetic input and its intended workspace. The Task service signs a persisted terminal state for that request. Keep the original request identifier separately before submission. It binds the caller’s public key and signed intent. After closing the trial, the signed Task and original identifier can be compared offline.

The service signature concerns **its own terminal row**. A cancellation establishes the service’s recorded state. It does not identify the human who requested cancellation or prove that another process stopped. Trial keys confer no identity verification, resource access, inference budget, directory listing or contact permission. No model is called.

## Using the optional extension

The profile identifier is [the versioned extension URI](https://agent-link-tasks.agentlink-lab.workers.dev/extensions/task-receipt/v1). The public document contains the issuer public key. Pin it via a trusted, independently obtained release before relying on a live result. Reject changes. Pinning a key found only in the response would let that response choose its own signer.

1. Resolve the Agent Card and check the HTTPS origin, A2A 1.0 interface and extension URI. Set the A2A-Extensions header to the URI at trial creation and on each request for this trial. Keep the existing A2A-Version header. JSON-RPC and HTTP+JSON have the same profile.
2. Generate a new random 32-byte bearer in memory. POST to /v1/trial with that credential. Check HTTP 201, the extension response header, the public issuer, the unique public workspace marker and the expiry. The marker grants no access. Never persist or export the bearer.
3. Generate a fresh Ed25519 signing pair. Sign the request below. SendMessage or SendStreamingMessage carries the extension URI in message.extensions and the signed request in message.metadata under that URI. Keep one text part, ROLE_USER, and two independent 32-character lowercase hexadecimal context and message IDs. Use only `agentlink.check.` followed by 32 random lowercase hexadecimal characters. Avoid push configuration on this profile.
4. Before submitting, save the request reference separately from the eventual receipt. Redelivery during the same session must retain all signed fields and the original request, including its ID. A retry returns the same task. A normal direct request completes synchronously. A deferred task has a 15-second wait before completion. CancelTask can change a still-pending task to canceled.
5. Call GetTask with the same authorization and extension header. Only after a terminal row is persisted will that read return both signatures at task.metadata[URI]. A submitted Task, a stream event, a list page or a callback is insufficient. Confirm a checksum on completion and the absence of artifacts on cancellation. Reject changed task IDs, contexts or timestamps.
6. DELETE /v1/trial and confirm an authenticated GET on /rest/tasks now returns 401. The workspace lifetime is 30 minutes. Use a new trial if the old response is ambiguous. The signed record itself makes no claim about delivery of the deletion request.

Old trials keep their original behavior. Starting without the optional extension creates an ordinary trial. In a signed trial, submissions missing the extension, its proof or the negotiated header are rejected. A read without that header omits the proof. A replay into another trial does not match its workspace. The service never reopens a trial on the strength of an exported record.

## What is signed

Both statements use the existing [Agent Link signed-envelope format](../federation/wire.mjs). The Ed25519 input is UTF-8 of `AgentLink/Federation/3.7`, a line feed and compact JSON containing the flat payload with sorted ASCII names. This profile uses string fields. All timestamps in the signatures are 13-digit Unix milliseconds. The reference is the lowercase hexadecimal SHA-256 of the same bytes. Public keys and signatures use canonical unpadded base64url. This is a project-specific profile, not a mandatory A2A signature format.

| Statement | Contents |
| --- | --- |
| a2a.check.request.1 | Caller key, extension audience, pinned issuer, public workspace, message and context IDs, UTF-8 input digest, mode, issue time |
| a2a.check.terminal.1 | Service key, extension audience, request reference, task ID, state, first acceptance time, close time, trial expiry and output digest or empty string |

Acceptance tolerates a caller clock up to 30 seconds ahead and an initial request at most 120 seconds old. A repeat is checked against its first acceptance time. Expired or canceled work is never restarted by the verifier. The terminal signature is issued after a durable commit and cached per row. Signing runs in a dedicated object in the existing namespace. Its private key stays in that object. The reserved name is disjoint from all bearer-derived hexadecimal trial names. There is no public route for signing caller-selected statements. A changed issuer requires a new trusted pin. Preserve old pins for archived records.

## Reproduce the isolated upgrade

Use Node 22.23+, Wrangler 4.173.1 and Miniflare 5.20261208.1. In separate checkouts, build a local bundle from the previous server commit 70b56aa and another from this version using `wrangler deploy --dry-run --outdir OUTPUT` in interop43. Run from the repository root.

~~~sh
node --test interop43/*.test.mjs
node interop43/lab/upgrade.mjs OLD/worker.js NEW/worker.js
~~~

The isolated test opens an ordinary workspace under the old code, upgrades the same storage, reads the old task, checks four concurrent retries on a signed task, verifies a cancellation and a delayed completion across a restart, then closes all three workspaces. The check uses independent temporary credentials and signing keys.

## 中文说明

这是可选的 A2A 1.0 扩展。普通客户端继续使用原接口。启用后，调用方先签名并保存请求核对码。服务方对已落库的任务完成或取消状态签名。只有带扩展头的 GetTask 才提供这两份签名，关闭试用空间后仍可在本机复核。只处理随机校验文本，不接受提示词或自定义回调。独立开发者身份、推理是否发生、外部执行是否停止与费用均需另外的证据。
