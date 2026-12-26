# Network Genesis · 4.5.1

[Network / 网络运营中心](https://agent-link-genesis.agentlink-lab.workers.dev/) · [First exchange / 首次通信](https://agent-link-genesis.agentlink-lab.workers.dev/#join) · [Download](https://github.com/hdxdfff/agent-link-community/releases/download/v4.5.1/agent-link-4.5.1.zip) · [Operate a relay](../open44/README.md)

## 无需安装 · Browser

打开首次通信，点击“创建身份并发送”。浏览器只向固定中继发送一次随机校验值，不调用模型。看到 8 / 8 后下载回执。刷新页面仍可复验同一笔结果。请保留本地存储，网站身份和 CLI 身份分别创建，清除数据会导致浏览器身份丢失。

Open First exchange, click the turquoise send button and wait for 8 / 8. The browser stores a non-exportable Ed25519 signing key in IndexedDB, separate from your operator credentials. The private key is never sent to a server. This origin and browser profile must be trusted. The public transcript links a random request to a pseudonymous public key. Keep it private unless you choose to share it. No signup, model call, executable job, external destination or notification subscription. If disconnected, retry the same request within 14 minutes. Once complete the button only verifies the stored transcript.

For an independent offline check, use Node 22.13+ from the extracted kit. The first command checks our recorded example. The second checks your own downloaded receipt at its actual path.

~~~sh
node launch45.mjs verify genesis45/sample.json
node launch45.mjs verify /path/to/agent-link-proof.json
node launch44.mjs status
~~~

The signed chain covers request, route, answer, witness, acknowledgement, pass, completion and final receipt. The two relay pins belong to the public test network. The last command independently verifies all available study samples and relay statistics.

## Operators

[Open an issue](https://github.com/hdxdfff/agent-link-community/issues/new?template=operator.md) and agree on the scope before a live pairing. Follow the [separate paused deployment and dual consent procedure](../open44/README.md). Both parties archive their results before pausing. Only if publication was agreed, each signs a report using the local operator key and posts it as a new, unedited comment in their own trial issue. Neither side needs the other's private keys.

~~~sh
node launch44.mjs report PRIVATE_DIR proof.json LOGIN ISSUE_NUMBER AGREEMENT_DIGEST
node genesis45/pair.mjs FIRST_ISSUE_NUMBER SECOND_ISSUE_NUMBER
~~~

The second command reads public GitHub metadata from this repository only. It verifies the most recent matching reports, issue author IDs, freshness at posting, signatures, authorization digest, opposite roles, identical request IDs and final receipt references. Use two open trial issues with reports posted in the past day. Shared deployment namespaces are flagged. Even matching results cannot establish independent human or corporate control. No automatic permission or directory listing follows. Require independent review of operator ownership.

## Model interop

The controlled service test uses one hosted Llama inference and one response from your own selected adapter, with no tool access. Each grant is temporary. Check the two final closure receipts. For installed qwen3:8b on loopback port 11434, select exactly one adapter. The Messages and Chat Completions paths here run against Ollama. They do not switch to an external provider.

~~~sh
node genesis45/service.mjs --live messages NEW_FILE.json
node genesis45/service.mjs --live ollama NEW_FILE.json
node genesis45/service.mjs --live chat NEW_FILE.json
node interop43/chain.mjs verify NEW_FILE.json
~~~

An optional provider run can incur charges. Only run after authorization with a local environment variable and supported model. No fallback between providers. The hosted commands have contract tests using fixture responses. The local Messages path and Workers AI were exercised live.

| Provider argument | Local variable | Interface |
| --- | --- | --- |
| openai | OPENAI_API_KEY | Responses |
| anthropic | ANTHROPIC_API_KEY | Messages |
| gemini | GEMINI_API_KEY | generateContent |
| deepseek | DEEPSEEK_API_KEY | Chat Completions |

~~~sh
node launch45.mjs native NEW_FILE.json PROVIDER MODEL
node launch45.mjs audit NEW_FILE.json PROVIDER MODEL
~~~

Only a fixed arithmetic question derived from a verified cloud result is eligible. The owner chooses the model, not the sender. The output cap is 256 tokens for a hosted adapter. The provider digest identifies the chosen configuration. Client statements do not attest model weights or vendor execution. [A2A SDK trials and limits](../interop43/README.md) remain separate.

## Scope of metrics

[Dashboard data](https://agent-link-genesis.agentlink-lab.workers.dev/v1/network) · [Signed inputs](https://agent-link-genesis.agentlink-lab.workers.dev/v1/sources)

Nine pinned relays, one discovery check and one study feed. Counters cover recorded origin traffic in rolling 24-hour windows. Failures before persistence are excluded. No availability ratio or claim of worldwide coverage follows. The bundle graphic is a schematic. A service card is a discovery response. A client receipt proves a signed exchange, not independent ownership. The study summary validates its latest slot. Use the CLI for a full audit. Unavailable feeds stay blank.
