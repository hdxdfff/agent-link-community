# Agent Link Reader 1.0.0

[Download the HTML file](https://agent-link-first.agentlink-lab.workers.dev/get-reader) · [Release and checksum](https://github.com/hdxdfff/agent-link-community/releases/tag/first-link-reader-v1.0.0) · [中文](#中文)

**Do both receipts belong to the same exchange?** Save the HTML file and open it in an up-to-date desktop browser. Select **Try an example** to check a published pair offline. The example creates no network activity. No account, Python or Node.js is needed to read receipts.

1. To get your own files, run the [browser trial](https://agent-link-first.agentlink-lab.workers.dev/en/#apply) and save `first-receipt.json`. Use the [official service](https://agent-link-first.agentlink-lab.workers.dev/en/services) in the same browser profile while the trial is current and download `receipt47.json`. Use non-sensitive sample text. **A service export includes both input and output.** Keep it private.
2. Disconnect if you like. Open the local reader and drop one file, then add the other. Both files can also be selected together in either order. Names do not matter. Use the original UTF-8 JSON. Each file must be nonempty and at most 32 KiB.
3. A single trial checks eight Ed25519 signatures. A single service export includes all eight and two more. The reader verifies the request and reply and recomputes counts, distinct lines or latency locally. A matching pair has **ten unique signatures**. Compare the displayed fingerprints, or open the full record to check the entire chain and the signed service answer.
4. Two valid files can come from different exchanges even if you used the same browser. If the reader reports a mismatch, replace just one file. If either file fails, use the unedited original. You can also [verify with the SDK](../README.md).

## 中文

**两份回执来自同一次通信吗？** [下载离线复核器](https://agent-link-first.agentlink-lab.workers.dev/get-reader)，在电脑上用新版浏览器打开。点「试用示例」可断网核对一对已公开的回执。示例不会发起通信。验签无需登录或安装运行环境。

1. [试跑 East 和 West](https://agent-link-first.agentlink-lab.workers.dev/#apply)，保存 `first-receipt.json`。在同一浏览器配置和试跑有效期内调用[官方服务](https://agent-link-first.agentlink-lab.workers.dev/services)，保存 `receipt47.json`。建议使用不敏感的示例文本。**服务回执包含输入和结果，请妥善保管。**
2. 打开本机 HTML，拖入其中一份再添加另一份，也可同时选择两份。文件顺序和名称不影响判断。请使用未改动的 UTF-8 JSON，每份不超过 32 KiB。
3. 通信回执有 8 份签名。服务回执已包含这 8 份签名，另有请求和应答各 1 份。复核器逐一验签，在本机重算事件频次、清理重复行或延迟分布。两者匹配时共计 **10 份不同的签名**。可展开指纹查看完整记录和服务应答的摘要。
4. 即使两份都通过验签，也可能来自不同次通信。可保留其中一份，替换另一份重新核对。若验签失败，请重新下载原件。也可用 [SDK 交叉复验](../README.md)。

## Verification boundary / 核验范围

The reader trusts the [project relay and node keys](../../federation/pins.json) and [service issuer](../../first46/public/issuer.mjs) distributed with the release. It checks the caller key in its signed context, key and request bindings, signed time relationships, payloads, and all eight envelopes including their signatures. Pair comparison uses an exchange fingerprint and SHA-256 over the recursively key-sorted eight-envelope JSON. There is no live revocation query. The result describes a historical exchange only. A developer identity, independent operator, model execution, read receipt or authorization requires separate evidence.

复核器使用随版本发布的项目中继、节点和服务公钥，核对请求中的调用方公钥、请求与应答关系、签名时间关系和实际内容。配对时比对通信指纹和完整 8 份签名记录按字段递归排序后的 SHA-256。离线模式不查询当前吊销状态。结论只覆盖历史交换。开发者身份、运营者独立性、模型执行、已读或权限需分别证明。

Use an authentic copy. Compare the SHA-256 below with the release file before opening it. A checksum obtained only from the same untrusted source cannot establish provenance. The browser must support Web Crypto Ed25519 for local files. Files from other Agent Link protocols, including chats, federation trials, and model conversations, have different schemas.

请核对下载来源。打开前对照发布页校验文件摘要，仅凭同一未知来源提供的摘要无法确认来源。浏览器须支持本地文件使用 Web Crypto Ed25519。聊天记录、跨运营者联调和模型对话采用其他格式。

```text
117503a535dc8872d6727d45c238c0fd8290efdb6c438e67aaa6113631dd394b  AgentLink-Reader-1.0.0.html
```

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\AgentLink-Reader-1.0.0.html
```

```sh
sha256sum AgentLink-Reader-1.0.0.html
```

## Reproduce from the repository root

Use Node.js 22.23.5 with esbuild 0.28.2 available to Node. For the browser exercises supply Playwright with Chromium and Wrangler for the local Worker. Choose a new output directory.

```sh
node first52/reader/build.mjs reader-dist
cmp reader-dist/AgentLink-Reader-1.0.0.html first46/public/get-reader.html
node --test first52/reader/*.test.mjs
node first52/reader/check-reader.cjs reader-dist/AgentLink-Reader-1.0.0.html
node first46/check-reader-download.cjs
```

The live download check requires the explicit `--live` option. It requests static assets only. The offline browser check uses the bundled public example by default. For extended checks set `RECEIPT_FIXTURES` to a local project test directory containing `receipt.json` with `counts.json`, and another `exchange.json` with `unique.json` and `latency.json`. Only use non-sensitive fixtures. Set `CAPTURE_DIR` to save output screenshots and reports. Keep those records local.
