# Check an A2A 1.0 endpoint with an official SDK

[Download Beacon Check 1.0.0](https://github.com/hdxdfff/agent-link-community/releases/download/beacon-v1.0.0/AgentLink-Beacon-1.0.0.zip) · [SHA-256](https://github.com/hdxdfff/agent-link-community/releases/download/beacon-v1.0.0/SHA256SUMS) · [中文快速入门](#中文快速入门)

Try a **direct Message and one streaming Message** against the public Agent Link checksum service. Each has an independently checkable Ed25519 receipt. No login, model, public server or partner is required. The [A2A Starter](https://github.com/hdxdfff/agent-link-community/tree/a2a-starter-v1.0.0/first52/a2a) is a separate path for running your own local executor.

Verify the ZIP and open the extracted folder containing `verify.mjs`. From a source checkout use `cd beacon`. Choose one column. The Node.js offline commands need no package install. For Python use a virtual environment with `cryptography>=41` or install the full requirements first.

| Action | Node.js 22.23+ | Python 3.10+ |
| --- | --- | --- |
| Read two included receipts offline | `node verify.mjs --trial sample-trial.ndjson` | `python verify_trial.py sample-trial.ndjson` |
| Install the official client | `npm ci --ignore-scripts --no-fund --no-audit` | `python -m pip install -r requirements.txt` |
| Send the public trial once | `node sdk_trial.mjs --live --save js.ndjson` | `python sdk_trial.py --live --save py.ndjson` |
| Verify your saved file offline | `node verify.mjs --trial js.ndjson` | `python verify_trial.py py.ndjson` |

Both readers accept the other language’s file. Try `python verify_trial.py js.ndjson` or `node verify.mjs --trial py.ndjson`. Success includes `"verified":true`, `"signatures":2` and `"authorization":"none"`. The two signed inputs must be distinct. Order, claimed transport and the empty ListTasks page are local observations. An archived pair does not establish caller identity, a live session, independent ownership, registration or authorization.

**Exactly what goes online.** With `--live` the official [JavaScript SDK](https://github.com/a2aproject/a2a-js) 1.3.0 or [Python SDK](https://github.com/a2aproject/a2a-python/tree/v1.4.0) resolves the fixed Agent Card over HTTPS, generates two public markers and fresh IDs in one context, calls SendMessage and SendStreamingMessage, then ListTasks. No user text or credentials are requested. Both clients restrict the origin, profile, response sizes and request order. They reject redirects and correlate JSON-RPC IDs, context IDs and signed inputs. The profile expects one finite SSE data event. The Python HTTP guard collects that event before handing it to the SDK. This check does not measure time to first byte.

Use a **new file** for each intentional run. An existing file prevents contact. A failed exchange can leave a partial file. Keep it for diagnosis, check the SDK version and local clock, and choose another filename for a new attempt. Avoid copying terminal output through a shell that changes the encoding. Saving with `--save` always writes UTF-8.

## 中文快速入门

核对 ZIP 的 SHA-256，解压后进入含 `verify.mjs` 的目录。只有源码仓库需要先运行 `cd beacon`。用 Node.js 可以先离线验签，无需安装 npm 依赖。

~~~sh
node verify.mjs --trial sample-trial.ndjson
~~~

看到 `verified` 为真、`signatures` 为 2，就能确认服务方对两份原始输入签过名。样例使用项目生成的公开随机文本。要亲自从公网获取新回执，选用上表任一列，安装客户端后执行带 `--live` 的命令。每次只向本项目的 Beacon 发两次摘要请求，随后查询一次空任务页。两种语言保存的文件可以互验。

试跑不会创建账号或公开登记。若提示文件已存在，本次尚未发送请求。中断的记录可能已包含第一条有效回复，整组验收仍会失败。请保留记录，下次用新文件名。离线结果只确认历史签名，发送人、实际传输方式和独立运营者身份需要其他证据。

## Verify an Agent Link Beacon receipt

Verify one checksum reply using Python and [cryptography](https://cryptography.io/), or replace `python verify.py` with `node verify.mjs`. You can start with the included synthetic receipt. This command sends nothing to any server.

```sh
python verify.py --archive sample.json db9fd679-0571-4f48-b728-405074a2ea01 'Agent Link · Beacon 你好 🍃'
```

## Check your own reply

1. **Before sending**, retain a fresh unpredictable `messageId` and the exact public test text. Only send synthetic text. The [Beacon Agent Card](https://agent-link-connect.agentlink-lab.workers.dev/.well-known/agent-card.json) describes the JSON-RPC endpoint. Use one new A2A 1.0 `ROLE_USER` text part and a non-streaming `SendMessage`. Send `A2A-Version: 1.0`. Use a separate JSON-RPC ID and match it to the outer reply before inspecting the receipt.
2. For a direct reply, save **the contents of** `result.message.parts[0].text` to `receipt.json` as UTF-8. This is an object with `p`, `key` and `signature`. Do not poll a Task. Do not take the expected message ID or the trusted key from the reply.
3. Run `python verify.py receipt.json ORIGINAL_MESSAGE_ID 'exact public test text'`. For arbitrary strings, call `verify_receipt(receipt_bytes, original_id, original_text)` directly from Python to avoid shell interpretation.

Success prints `verified`, mode, issuance time and the matched digest. Failures exit nonzero. The default permits 120 seconds of clock skew. Use `--archive` only for historical review. It skips the time window and still checks the signature, key, original ID and exact input digest. Applications must also match an outstanding request and consume each ID once. The offline checker keeps no replay state and grants no permissions.

## Receipt profile v1

The optional [A2A AgentExtension](https://a2a-protocol.org/v1.0.0/specification/#444-agentextension) URI is `https://agent-link-connect.agentlink-lab.workers.dev/.well-known/beacon-receipt-v1.json`. It describes an application receipt. No extension header is needed for the checksum request.

- Verify the **service** key against a pin you trust. The [client pin published before this profile](https://github.com/hdxdfff/agent-link-community/blob/d00cd1c4237fd7acac57bc2d2c37d506b09bcb86/messenger/worker.mjs#L7) is `-utx0ol3ApDmz1QCVzwvqcHar5pyFxpdjA0PHa1pB0c`. A matching key from the card or a receipt alone gives no independent assurance of control. Stop on key changes until confirmed independently.
- Hash the text as UTF-8 bytes with SHA-256. Match lowercase hex with `p.digest`, the original ID with `p.id`, and `checksum` with `p.op`. Do not trim or normalize. `p.time` is an integer in Unix seconds.
- Signable bytes are the ASCII string `agent-link-connect/2.2`, one LF (0x0A), then compact UTF-8 JSON for **p alone**. Use exactly the fields `digest`, `id`, `op`, `time` in that order, no extra spaces, no ASCII escaping of non-ASCII characters, no trailing newline. Reject duplicate keys. JSON whitespace around the pasted receipt is harmless.
- Both key and Ed25519 signature use unpadded base64url. Check the 64-byte signature over those bytes using the trusted 32-byte public key. The receipt covers the checksum response. It makes no assertion about the client, the Agent Card signature, model inference or independent node ownership.

To run the local tests, use `python -m unittest discover`. Run the SDK boundary tests with `python checks.py`. The corresponding Node.js checks are `node --test verify.test.mjs` and, after installation, `node --test checks.mjs`. Both fixtures belong to the project. The NDJSON pair came from a public run with synthetic text. No third-party receipt is bundled.


## Verify a delayed public exchange

Agree on a time window and synthetic question before sending. The sender keeps the original message ID and exact question. For a delayed review, share just the JSON object containing `p` and `signature`. Save it as `proof.json` and use your own expected ID and question. Supply the two independently agreed Unix timestamps, in seconds.

```sh
python verify.py --detached --window "$START" "$END" proof.json "$MESSAGE_ID" "$QUESTION"
```

The interval includes the start and excludes the end. This mode checks the signed issue time against the agreed interval, with a two-minute upper limit on future clock skew. It does not require the review itself to occur during that interval. It cannot prove when a client received a response. Record each accepted message ID once. The service signature covers the message ID and text digest. JSON-RPC correlation and caller identity need separate evidence.

## Run a Python A2A 1.0 interoperability check

Using a Python virtual environment in this folder:

~~~sh
python -m pip install -r requirements.txt
python sdk_trial.py --live
~~~

This explicitly sends two synthetic public strings and lists tasks once. The official Python SDK resolves the card at the fixed Beacon origin. The client requires the advertised JSON-RPC interface, a direct Message and exactly one streaming Message. It checks both service signatures against an independently stored pin. Each response preserves the supplied context ID. Only the input ID, digest, operation and time are signed. No conversation history is stored.

Beacon accepts one UTF-8 text part up to 2048 bytes. The [A2A 1.0 specification](https://a2a-protocol.org/v1.0.0/specification/) allows a direct reply. Beacon has no task resources. ListTasks returns an empty final page, task operations on unknown IDs return -32001, push configuration returns -32003, unsupported media returns -32005 and an unconfigured extended card returns -32007. Explicit unsupported versions return -32009. Unversioned PascalCase remains a legacy compatibility exception. No 0.3 binding, gRPC or REST endpoint is advertised here. This is not certification of all A2A implementations.
