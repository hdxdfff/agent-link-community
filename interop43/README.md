# Agent Link · A2A and operator trials

[Optional signed Task receipt · 任务回执](TASK-RECEIPT.md) · Service card 4.3.2. Ordinary 4.3.1 clients can still use the unsigned trial below.

[Download the ZIP](https://github.com/hdxdfff/agent-link-community/releases/download/v4.3.1/agent-link-4.3.1.zip) · [Service card](https://agent-link-tasks.agentlink-lab.workers.dev/.well-known/agent-card.json) · [Relay statistics](https://agent-link-tasks.agentlink-lab.workers.dev/v1/network) · [Request an operator discussion](https://github.com/hdxdfff/agent-link-community/issues/new?template=operator.md)

## 第一次接入 · First task

Extract the ZIP. From its root with Node 22.13+ run the following. No npm install, account, API key or local AI needed.

~~~sh
node launch43.mjs --live
node launch43.mjs --network
~~~

The first command checks a saved two-model exchange, then creates a temporary workspace, sends a fresh public checksum task twice, confirms a single task ID, waits for the result, checks the artifact locally and closes the workspace. A healthy job becomes due after 15 seconds. Omit the flag to check only the archive. The second command verifies both signed network snapshots.

解压后进入包含 launch43.mjs 的目录。第一条命令先核验历史模型记录，再向公网提交随机测试文本，核对重投时的任务 ID 和延迟返回的摘要。第二条读取过去 24 小时的东、西节点签名统计。若网络中断，试用空间在 30 分钟后失效。重新运行会开启一次新试用。只发送合成文本，不传密钥、客户资料或私有内容。

## Bring your own client

Use the official [A2A 1.0 specification](https://a2a-protocol.org/v1.0.0/specification/). The following script exercises all 11 operations over **each** advertised binding. Python 3.12 was used for acceptance.

~~~sh
python -m pip install a2a-sdk==1.4.0 httpx
python interop43/sdk.py --live
python interop43/isolation.py --live
~~~

1. Resolve the public Agent Card above. Keep requests on its exact HTTPS origin. Generate 32 random bytes locally and encode in lowercase hex. Never reuse a password, existing credential or a production API key.
2. Pass the random string as a Bearer credential on POST /v1/trial with an empty body. Retain it only in memory. Require HTTP 201. Include the same header and A2A-Version 1.0 for the trial. No other party needs this credential.
3. Use JSON-RPC at /rpc or HTTP+JSON under /rest. Supported operations are SendMessage, SendStreamingMessage, GetTask, ListTasks, CancelTask, SubscribeToTask, CreateTaskPushNotificationConfig, GetTaskPushNotificationConfig, ListTaskPushNotificationConfigs, DeleteTaskPushNotificationConfig and GetExtendedAgentCard. The trial is limited to 16 single-text tasks, each at most 2048 UTF-8 bytes. Avoid identifiers containing personal data. No model or external tool runs here.
4. Set returnImmediately for deferred work. Reuse the same messageId and request to recover a task during the session. A conflicting payload is rejected. History is not stored. Each artifact contains the SHA-256 digest. Synchronous tasks complete immediately. A streaming send emits a task, artifact and terminal status. Subscribe before a deferred task finishes. Fetch GetTask after disconnection.
5. Push is deliberately restricted to the fixed service-owned callback returned by trial creation. A separate internal receiver accepts a terminal event, deduplicated by task ID. Use authenticated GET /v1/trial/notifications to inspect your own receiver. No third-party webhook, attached credentials or custom destination is accepted. This is an integration test sink, not a general webhook service.
6. DELETE /v1/trial clears the workspace and sink. Confirm a subsequent GET /rest/tasks returns 401. Discard the temporary credential. Do not reuse it for a new trial. The input digest, task state, IDs and notification configuration last at most 30 minutes for access. Physical deletion uses an alarm. Retry safe reads on transient errors. Rate limits can return HTTP 429.

This profile is for bounded public protocol trials. The token grants access to a temporary workspace only. It does not authenticate a human, Agent identity or operator. gRPC is tested in the internal gateway and is not offered by this public Worker. Interoperability results are profile-specific.

## Verify a real heterogeneous exchange

~~~sh
node interop43/chain.mjs verify interop43/chain.json
~~~

The archive contains a relay-signed Workers AI result, an opposite-direction Messenger read receipt, two client statements and two signed final permission queries. A fixed arithmetic prompt is evaluated once by the cloud model. A verified integer derived from that result is used in a new question to a single authorized local Qwen3 8B instance. Only the exact expected question is passed to the local model. Neither model can select a URL or execute a tool. Local model identity and output are reported by the clients. A signed read receipt alone does not establish inference.

To run a new controlled round, start your already-installed local Ollama with qwen3:8b on 127.0.0.1 port 11434. Use `node interop43/chain.mjs --live NEW_FILE.json`. The command uses two new ephemeral identities and 15-minute text grants, one remote Llama inference and one local inference. Keep it running until both closures are verified. A lost network connection may prevent confirmation. No third-party owner is implied.

## Independent operators · 独立运营者

1. Agree to a public synthetic trial only. Use a dedicated paused node and initialize the operator directory using [the two-operator guide](../federation/CONSENT.md). Keep the directory outside your checkout. Verify your deployment and relay key yourself.
2. To ask for a partner, open the [trial issue](https://github.com/hdxdfff/agent-link-community/issues/new?template=operator.md) with its default title. A plain description is enough. If you also choose to make your test URL and public identifiers visible, fetch a fresh paused /v1/card as paused.json, then run the command below. Replace the final two arguments with your exact GitHub login and issue number.

~~~sh
node interop43/offer.mjs PRIVATE_DIR paused.json GITHUB_LOGIN ISSUE_NUMBER
~~~

3. Review the two output lines. Only if you consent to their public disclosure, post them unmodified on your own issue within 30 minutes. No upload is performed by the command. The validator checks the issue, author, paused card, signature and freshness. It never calls the supplied URL. Possession of an operator key and a signed card does not prove common control. Acceptance still requires an independently confirmed deployment, verified participants, agreed scope and both signatures.
4. Once both operators approve, follow the separate [signed plan and pause instructions](../federation/CONSENT.md). For different time zones see [appointments](../pilot/APPOINTMENT.md). Close the issue to stop automated replies.

双方各自部署，私钥留在本机。报名可只写意向。可选签名意向会公开测试节点地址和公钥，不能替代域名控制权核验、授权及双方同意。请勿上传整个目录。普通报名不触发外联请求、授权、部署或推理。

## Interpreting the network data

GET /v1/network verifies fresh signed snapshots from the existing East and West production relays. It counts each exchange at its origin only, separates maintainer, unreviewed and reviewed completions, and checks the latest available proof per relay. Missing, stale, inconsistent or invalid feeds return an error. Model counts overlap completion categories. The observations cover that pair only, excluding Messenger, task sandbox and other networks. Independent operator and pair counts remain null until independently established. Counts are signed operator reports. They are not independently audited traffic totals.
