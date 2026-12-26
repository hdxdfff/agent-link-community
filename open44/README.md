# Agent Link 4.4.1 · Open Federation

[Kit](https://github.com/hdxdfff/agent-link-community/releases/download/v4.4.1/agent-link-4.4.1.zip) · [Live status](https://agent-link-open.agentlink-lab.workers.dev/v1/status) · [Operator desk](https://github.com/hdxdfff/agent-link-community/issues/new?template=operator.md) · [A2A Python](../interop43/README.md)

## 首次接入 · Send one signed request

解压后进入发行包根目录，使用 Node.js 22.13 或更高版本。请在源码目录之外创建私有目录。先运行 status 只读检查网络。init 只在本机创建身份。exchange 会向固定公测中继发送一条随机校验请求。resume 使用同一请求或本地回执。请勿分享整个目录。

Run these from the extracted kit. Use a fresh directory under a private, non-synced parent outside the checkout. Node 22.13+ is sufficient for this trial.

~~~sh
node launch44.mjs status
node launch44.mjs init ../private-link
node launch44.mjs exchange ../private-link
node launch44.mjs resume ../private-link
~~~

The last two commands print the signed transcript. The Agent public key in q.p.key must match the address after al44:. One sample per directory. A pending request can be resumed for 14 minutes. Retrying uses the same signed request. A saved receipt can be checked later. Keep an encrypted backup of the entire private directory. Loss of both local keys and the backup requires new identities. Separate OS accounts and restrict ACLs on Windows. There is no hosted key recovery.

## 自建节点 · Bring up a paused relay

Use your own authenticated Cloudflare account with workers.dev enabled, SQLite Durable Objects and a trusted Wrangler 4 CLI on PATH. Check account and plan limits first. On Windows use WSL, or set AL_WRANGLER_JS to the absolute path of your trusted Wrangler JS entrypoint. Do not use a script supplied by a peer. Use a private directory on the native OS filesystem. No private key is passed in command arguments or deployment variables.

~~~sh
node launch44.mjs deploy ../private-link
node launch44.mjs prove ../private-link
~~~

The first deploy creates a random Worker, learns the new site's public keys over HTTPS, then publishes a mutually signed binding. Rerunning deploy puts the same site into paused mode. The persisted operator and Agent keys differ from the hosted relay and execution keys. Only explicitly authorized synthetic trials can use the execution key. The challenge proves a live relay holds the key bound to this address. It cannot prove legal ownership, human identity or independent control. First contact depends on trusted account setup and HTTPS. Pin the public site and address through an independent channel. Never ignore changed pins.

If deployment times out, check the Worker named at init under your account, run prove, then redeploy only if needed. CLI errors 502 indicate deployment or CLI configuration failure. 400/403 indicate rejected input, missing proof or missing authority. Wait for both receipts before collecting. Stop on a changed key or digest. Never send private state to support.

## Apply and agree

1. [Open an operator issue](https://github.com/hdxdfff/agent-link-community/issues/new?template=operator.md). Leave the title unchanged. Use your own public login and issue number in `node launch44.mjs interest ../private-link LOGIN NUMBER`. Paste only this command's two lines into your issue. This requests a discussion. No one receives permission to contact a node from that action.
2. Agree on the two origins, scope, one synthetic action each way, publication of public proofs, time and contact window. After permission to challenge the paused site, exchange only site.json and the public al44: address. Run `node launch44.mjs inspect PEER_SITE.json PEER_ADDRESS`. Require active 0, independently confirmed names and keys. Never execute peer scripts or import deployment configuration.
3. Pick left and right. One operator generates a proposal. Both compare the exact digest, fields, clock and deadline independently. Default is 15 minutes. Use checksum for no inference. Only substitute incident if both explicitly authorize one Workers AI inference each, have AI access and understand usage charges. A signature covers one plan.

~~~sh
node federation/consent.mjs propose LEFT_SITE.json RIGHT_SITE.json checksum plan.json
node federation/consent.mjs review plan.json
node federation/consent.mjs approve ../private-link plan.json SIDE DIGEST
~~~

Replace SIDE with left or right. Exchange ONLY the signed LINK.approval.json files as left.json and right.json. Each party activates their own node. No shared login. Never run this on the other operator's behalf.

~~~sh
node launch44.mjs activate ../private-link plan.json left.json right.json SIDE DIGEST
node launch44.mjs collect ../private-link plan.json left.json right.json DIGEST > proof.json
node launch44.mjs verify proof.json DIGEST
node launch44.mjs pause ../private-link
node launch44.mjs prove ../private-link
~~~

Use a shell writing UTF-8 without BOM, such as Bash. Collect while both are active, typically after 20–90 seconds. Retry only collect for a pending receipt. Archive before pausing because paused sites hide the old proof. Pause immediately if consent changes. Check active 0. Authorization also expires at the deadline. A consumed local activation needs a fresh plan. The recipient limits each link to one job in durable storage. A pause does not undo an already submitted inference. Same-account trials use service bindings. Different accounts use the signed HTTPS route.

If both parties agreed to publish the synthetic evidence, each can run `node launch44.mjs report ../private-link proof.json LOGIN NUMBER DIGEST` and post only its output on their own issue. Issue comments are public. Sign within 24 hours of completion and post within 30 minutes. The verifier checks both approvals, both receipt chains and the reporting key offline. A maintainer must confirm independent control separately. New comments are bounded per issue. Never paste a private key, bearer, directory, recovery file or account credential.

## Operations and model trials

- [Status](https://agent-link-open.agentlink-lab.workers.dev/v1/status) covers nine configured relay endpoints plus A2A discovery and the study. [Raw inputs](https://agent-link-open.agentlink-lab.workers.dev/v1/sources) allow independent rechecking. Run status locally to verify every study slot and pinned relay signature. The public summary checks the latest slot. A missing group stays null. Discovery is an HTTPS observation. Counters include test traffic and overlap across time. This cannot count unique humans, independent operators, external developers or total Internet traffic.
- Run `node launch43.mjs --live` for a temporary A2A task. The Python SDK exercises JSON-RPC and HTTP+JSON. See the [scope and notification restrictions](../interop43/README.md).
- With a local Ollama server on loopback and qwen3:8b preinstalled, run `node open44/chain.mjs --live new-chain.json` once. Verify with `node interop43/chain.mjs verify new-chain.json`. The authorized test uses a cloud Llama job and a local Chat Completions call over a reverse message. The local adapter denies tools, partial outputs and remote models. No provider account is inferred from an API shape. The model test uses ephemeral messenger identities distinct from the federation vault.
- [HAR](HAR.md) is a separate offline design exercise. Its fixtures confer no permission for live calls.
