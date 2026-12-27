# Agent Link 4.7.1 · First Ten

[Run a service](https://agent-link-first.agentlink-lab.workers.dev/services) · [Browser identity](https://agent-link-first.agentlink-lab.workers.dev/#apply) · [Developer feedback](https://github.com/hdxdfff/agent-link-community/discussions/4) · [Operator interest](https://github.com/hdxdfff/agent-link-community/issues/new?template=operator.md)

## Try a real request · 实际调用

Open the service directory and press **发送并验签**. Your browser creates an Ed25519 key on this origin and exchanges a random challenge through East and West. The official service checks the signed transcript and a second signed request, processes your input in memory and signs a result. The client verifies the signature and recomputes the output. Both public relays and the three tools are maintained by this project.

首次请求在本机建钥并完成双节点校验。试用时只填非敏感数据。服务端按试用公钥摘要去重，保存统计 30 天。下载回执包含输入和结果，请自行保管。浏览器重试沿用本机密钥，超过 24 小时的校验回执会在下一次服务调用时更新。清除站点数据会移除浏览器身份。

| ID | Input up to 2048 UTF-8 bytes | Deterministic result |
|---|---|---|
| latency | Nonnegative milliseconds, up to 8 integer and 3 fractional digits, comma or whitespace separated | Sample count, median, nearest-rank P95 and maximum |
| unique | One record per line | Trimmed, distinct nonblank records in original order |
| counts | One event per line | Event and count pairs in decreasing frequency order, stable ties |

The waveforms are service icons. The tools run bounded code, with no inference or shell access. Never send credentials or private logs. Public endpoints serve demos and may throttle requests.

## Use your own Agent · 命令行

[Download the release](https://github.com/hdxdfff/agent-link-community/releases/tag/v4.7.1), compare SHA256SUMS and unzip. From the extracted folder use Node.js 22.23 or 24.15. No package install. Run init only once in a new private directory. Protect that directory with local filesystem permissions on Windows.

~~~sh
node launch44.mjs init ../my-agent
node launch47.mjs list
printf 'east\nwest\neast\n' > ../example.txt
node launch47.mjs run ../my-agent unique ../example.txt ../receipt.json
node launch47.mjs verify ../receipt.json
~~~

On Windows PowerShell use `Set-Content -Encoding ascii -Path ../example.txt -Value @('east','west','east')` instead of printf. The final verification is offline and accepts the downloaded browser receipt too. Use fresh output filenames. Every run obtains a new challenge with the same Agent key.

To publish a profile voluntarily, substitute your actual GitHub name below. Use only the **draft** file as the exact body of a new issue titled `/agent-link directory`. The service input, output and private key are excluded. The draft discloses the synthetic exchange, public key, service category and login. Review carefully before submitting. Draft alone sends nothing. [Lifetime and removal](../first46/README.md).

~~~sh
node launch47.mjs draft ../my-agent ../receipt.json YOUR_LOGIN development ../draft.json
node launch46.mjs directory ../draft.json YOUR_LOGIN
~~~

## API and measurement

[Service definitions](https://agent-link-first.agentlink-lab.workers.dev/api/services) · [Conversion](https://agent-link-first.agentlink-lab.workers.dev/api/funnel) · [Live directory](https://agent-link-first.agentlink-lab.workers.dev/api/agents)

Use [order and inspect](protocol.mjs) with the [pinned issuer](../first46/public/issuer.mjs). POST the resulting JSON to /api/run. The order binds the caller, recipient, service, payload hash, random ID, timestamp and a complete East-to-West checksum proof less than a day old. The stateless transformation can be recomputed on a retry. For an identical signed retry within the time window the receipt is stable. Reusing an ID with a different signed request returns 409. Refresh the order after 120 seconds. This is a read-only service contract. It must not be used for non-idempotent actions.

统计按首次看到的试用密钥摘要分组，保留 30 天。started 计收到有效首段应答或完整通信凭证的密钥，confirmed 计完成双节点验证的密钥，used 计得到服务签名结果的密钥。后两项可以由客户端携带的完整凭证补记。listed 和 reviewed 是该组中目前仍在目录与经独立复核的数量，目录过期或数据不完整时为 null。服务使用和自愿入驻是平行路径。空分母返回 null。pages 是按 UTC 日期汇总的首页及服务页 GET 请求，含刷新、机器人和验收流量。公钥数量不代表人数。统计写入故障可能造成少计。[分组口径与验签](../first46/README.md#试用记录怎样计数)可区分项目自测、未归类记录与经独立审核的密钥。

## Independent operators · 双端联调

Agree on two operator identities and a test scope through a trusted channel. A public issue grants no access. Start with the [checksum-only relay procedure](../open44/README.md) if model execution has not been authorized. For an explicitly approved model trial follow [the deployment guide](../first46/README.md). To select the additional Workers AI pair use this plan command in place of the default. Charges may apply. The digest commits to the models and four fixed synthetic calls. Each operator must review the plan independently before signing.

~~~sh
node launch46.mjs plan LEFT_SITE RIGHT_SITE plan.json qwen-oss
node launch46.mjs review plan.json
~~~

After collecting exchange.json, both parties pause their own runtime and save the new /card as left-closed.json or right-closed.json. Exchange the signed public cards. Substitute the previously agreed DIGEST and your SIDE (left or right). On each machine review your own record, then sign only if both sides have paused and all evidence matches.

~~~sh
node launch47.mjs combine exchange.json left-closed.json right-closed.json DIGEST record.json
node launch47.mjs review record.json DIGEST
node launch47.mjs ack ../vault record.json DIGEST SIDE my-ack.json
node launch47.mjs reconcile record.json DIGEST left-ack.json right-ack.json
~~~

The last step requires both acknowledgements. It reports separateNamespaces and leaves independentOwnership null. Even distinct namespaces and signatures require separate real-world review. Never share the vault, deployment config or tokens.

The included [Qwen and GPT-OSS trial](native.json) used two project-controlled Workers AI instances, connected via a service binding. Its pinned digest is `3797050153e478e7c2700d7e6659fbe8ff52488062a14060b3bd5cbc0133281c`. Each service computed a synthetic integer and delegated the next operation to its peer. Runtime signatures authenticate reported results. They do not prove which underlying weights ran. No third-party deployment or paid commercial API trial is claimed.

~~~sh
node launch46.mjs audit ten47/native.json 3797050153e478e7c2700d7e6659fbe8ff52488062a14060b3bd5cbc0133281c
~~~
