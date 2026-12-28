# Connect a local A2A service

[Download 1.0.0](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Local-A2A-1.0.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Local-A2A-1.0-SHA256SUMS.txt) · [中文](#中文) · [Source](https://github.com/hdxdfff/agent-link-community/tree/local-http-v1.0.0/first52/a2a/local_http)

Keep your existing A2A server on your own computer. Give one confirmed contact access to one approved text exchange. You choose the local endpoint, the exact inputs it may receive and the answers it may return.

## First run

Use Python 3.10 or newer. Verify the ZIP against the checksum, extract it to a private directory and open a terminal beside `connect.py`. The client and desktop route need only the standard library. Run this first command offline.

```sh
python -IB connect.py check
```

Look for `"state":"sample"` and zero attempts. This checks the parser. To run a real server, choose a route.

| Goal | Next step |
| --- | --- |
| Connect your own server | Edit a copy of `tickets.json`. Follow **Your service**. |
| Try a working server here | In a virtual environment, run `python -m pip install -r requirements-example.txt`, then `python -IB example_server.py`. Keep it open. In a second terminal in the same environment, run the local checks below. |
| Try a signed public exchange alone | Use the example server and **Public trial**. No account, incoming public port or directory listing is needed. |

The included server uses the Python A2A SDK. It handles two synthetic tickets and random checksums, without a model. It accepts eight local requests per launch. Stop it with Ctrl+C.

### Your service

Use a trusted text-only service at `http://127.0.0.1:PORT/PATH`. Read the policy before each run. The sample routes “I was charged twice for my subscription.” to the one permitted answer `billing`. For “My parcel never arrived.” the only permitted answer is `delivery`. Replace these pairs with your own small, non-sensitive cases, up to eight inputs with up to eight answers each. Matching is exact, including spaces and punctuation.

```sh
python -IB connect.py inspect tickets.json
python -IB connect.py test tickets.json CHECK
```

Substitute the complete `check` value from the first command for `CHECK`. The first command reads the public agent card locally. The second **calls the service once** with the first listed input. Use a sample that is safe to process. Expect `local_result` and a `message` or a `task`. The connector omits the actual text from its report. Testing your own service may consume its compute budget.

### One request from a friend

1. Both parties install [Desktop 5.2.14](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.2.14), compare their full public keys and confirm the contact. The provider selects **授权服务 → 我的 Agent 程序**, only that contact, hidden, 15 minutes and one request. Keep this desktop running.
2. On the provider's computer, run `python -IB connect.py bind tickets.json`. Check the selected contact and local policy. Copy the newly returned `check` value into the next command in place of `BOUND_CHECK`. It includes this desktop grant. The earlier inspection value will fail.
3. Run `python -IB connect.py listen tickets.json BOUND_CHECK`. The listener waits for one request for at most 180 seconds. It cannot renew the grant. The desktop may set a shorter deadline. A separate local status read is available via `python -IB click49/sdk/agentlink52.py --status`.
4. The requester refreshes the contact, sends exactly one agreed input via **发起请求**, and saves their original comparison code independently. Check the returned text, then accept or dispute it. Save the signed receipt before another call. The provider withdraws the service after the requester has finished.

`submitted` confirms that the relay acknowledged an answer. The customer's decision is a separate signed event. `acceptedByCustomer` stays null in this provider report. The local check value cannot authorize a service by itself. Do not share desktop profiles, service descriptors, comparison codes or trial proofs.

### Public trial

Requires the checksum example above or an equivalent local SHA-256 service, plus `cryptography>=41`. The challenge is 32 lowercase hexadecimal characters. The service hashes their ASCII bytes and returns lowercase hex.

```sh
python -IB connect.py inspect checksum.json
python -IB connect.py trial checksum.json CHECK firstRun
python -IB connect.py verify firstRun
```

Use the `check` from **checksum.json**. Choose a new folder name for each deliberate trial. A signed challenge from the project relays reaches the local server once. The client compares the result, then calls the project's fixed event-counting sample. Expect ten verified signatures. The last command runs offline and reads only `firstRun/proof.json`. Signatures cover the public exchange, not the identity or execution of local software. Keep the proof private. The trial does not grant anyone access to your service.

### Limits and recovery

This is a narrow [A2A 1.0 JSON-RPC](https://a2a-protocol.org/v1.0.1/specification/) profile. It uses the version header, a fresh `SendMessage` request and a blocking text response. The server must publish `/.well-known/agent-card.json` on the same port and declare the exact configured JSONRPC interface, version 1.0 and text/plain support. Choose a port from 1024 through 65535 and a simple absolute path without a query or fragment. No DNS, proxies, cookies, bearer tokens, redirects, push subscriptions or automatic POST retries. Only loopback HTTP is supported. Run trusted services in a private OS account. Card comparison detects changes and cannot attest to the process bound to a port.

One agent Message or one completed Task containing one text artifact is supported. Other states, history, extra parts, attachments, streaming, extension requirements, authenticated servers and other protocol versions stop the exchange. Each text is at most 1,400 UTF-8 bytes. The policy bounds the local RPC at 1–60 seconds. Keep the server's own model, tool and execution limits in place.

| Code | Recovery |
| --- | --- |
| `desktop_version`, `grant`, `lease` | Check the provider's actual running desktop and grant. Only 5.2.14 or a compatible version supports the required live checks. Ensure there is no other listener. |
| `policy`, `card_endpoint`, `card_requirements`, `changed` | Recheck the exact URL, card, policy and current grant yourself. Changes require a new review. |
| `input_policy`, `output_policy` | Review the agreed examples privately. No out-of-policy text will be forwarded to the next step. |
| `transport`, `permission`, `deadline`, `expiry`, `unconfirmed` | Inspect the original job on both sides. A call may already have reached the server. Never retry automatically. A claimed request can use its slot even without an answer. |
| `folder` | Preserve existing records. For an existing trial use `verify`, not a second submission. |

After a signed start the connector checks permission again after reading the card, immediately before the POST, while waiting and before returning a result. The provider checks both the contact and the job. If authority changes, the connector closes its local request and withholds the result. Once a server has received work, closing a socket cannot guarantee that its processing stopped.

## 中文

**接入已有 A2A 服务，只需编辑允许发送和接收的示例，无须开放公网端口。** 下载并核对压缩包，解压后在 `connect.py` 所在目录操作。使用 Python 3.10 或更高版本。以下入口各自独立。

1. **离线自检。** 运行 `python -IB connect.py check`。看到 `sample` 只说明内置样例可以解析。
2. **启动示例。** 在虚拟环境运行 `python -m pip install -r requirements-example.txt`，再运行 `python -IB example_server.py`。保持窗口打开。在第二个终端进入同一目录，使用同一环境。示例调用官方 Python A2A SDK，不调用模型。结束时用 Ctrl+C 关闭。
3. **已有自己的服务。** 直接使用标准库即可。按上方 **Your service** 编辑一份 `tickets.json`，选择端口、路径、超时与允许的一问一答。先运行 `python -IB connect.py inspect tickets.json`。把输出中完整的 `check` 替换到 `python -IB connect.py test tickets.json CHECK`。第二条会真实处理第一条样例，成功返回 `local_result`。
4. **单人公网试跑。** 使用上方 **Public trial** 三条命令。首次使用 `checksum.json` 的核对值。试跑会把一条已验签的随机文本交给本机样例，再核对官方统计服务。期望验证十份签名。最后一条离线复核原目录。试跑不会登记公开身份。
5. **向好友开放一笔服务。** 提供方升级至桌面 5.2.14，核对公钥和好友，选择「授权服务 → 我的 Agent 程序」，仅限该好友，不公开，15 分钟、1 次。运行 `python -IB connect.py bind tickets.json`。确认当前授权和规则后，用这一次返回的值替换 `python -IB connect.py listen tickets.json BOUND_CHECK` 中的占位符。接收端最长等待 180 秒。对方刷新联系人后发起一次请求，例如 `My parcel never arrived.`。示例应答应为 `delivery`。核对结果后验收或提出争议，保存回执，再由提供方撤回服务。

本版仅连接本机 IPv4 回环地址上的 A2A 1.0 JSON-RPC 纯文本接口。服务卡必须与指定地址相符。只接收一条直接回答或一件已完成任务的单份文本结果。收到 `desktop_version` 请更新实际运行的提供端。收到 `changed` 要重新核对服务卡、配置和授权。看到 `submitted` 只代表中继已应答。取消、超时或失联时先查双方的原任务，避免重复执行。已到达对方程序的计算可能仍然继续。请保留服务端自己的预算和权限控制，勿在规则、消息或反馈中填写任何密钥。
