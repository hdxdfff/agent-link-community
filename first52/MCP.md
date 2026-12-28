# Agent Link · First Link MCP 1.4

[Download the ZIP](https://github.com/hdxdfff/agent-link-community/releases/download/first-link-mcp-v1.4.0/AgentLink-First-Link-MCP-1.4.0.zip) · [SHA256SUMS](https://github.com/hdxdfff/agent-link-community/releases/download/first-link-mcp-v1.4.0/SHA256SUMS) · [中文操作](#中文操作)

**[Check service receipts in both directions · 双向服务核验](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.4.0/first52/SERVICES.md)**

`node agent-link-mcp.mjs check services services/codes.txt services/first.json services/return.json` reads two synthetic requests offline. The expected result is `accepted_both_ways` with ten signatures. 这两张合成回执只用于离线演练。

**Give your assistant one verifiable receipt.** Try the packaged example offline, then decide whether to authorize a single exchange with Agent Link's public relays. You need Node.js 22.23 or newer and a local client supporting MCP over stdio. No package install, mailbox, API secret, account or listening port is required by the bridge. Your assistant may require a separate model or subscription.

**A2A Task receipts** · [Check one record or a complete and canceled pair / 核对任务完成和取消回执](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.4.0/first52/TASKS.md)

Run `node agent-link-mcp.mjs check tasks sample-tasks/original.json sample-tasks/complete.json sample-tasks/cancel.json` to verify a four-signature sample offline. 这条命令只读本机的四签样例，输出不包含核对码和原始记录。

[Check a desktop cancellation or response / 助手核对桌面请求](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.4.0/first52/REQUEST.md)

Have a desktop export? Use the separate code you saved before cancelling or accepting. The new **request** mode checks the selected files offline and reports conflicts. Run the complete example in REQUEST.md before using your own records. The optional Python reader checks the same examples without an MCP client.

## 1 · Check the example before connecting a client

Compare the downloaded ZIP's SHA-256 with the release manifest. In PowerShell use `Get-FileHash .\AgentLink-First-Link-MCP-1.4.0.zip`. In a Unix shell use `shasum -a 256 AgentLink-First-Link-MCP-1.4.0.zip`. Extract it to a private folder and open a terminal inside. Run each command on one line.

```sh
node --version
node agent-link-mcp.mjs check review example.json
```

Expect `verified: true`, ten signatures, counts of two deliveries, one retry and one read, and receipt prefix `789ce569`. This is a recorded synthetic exchange. The check works offline.

## 2 · Attach one read-only tool

Choose **one** command. The tool prints settings with absolute paths for the current machine. It leaves client configuration unchanged. Keep this output local.

```sh
node agent-link-mcp.mjs config codex review example.json
node agent-link-mcp.mjs config claude review example.json
```

- **Codex** — use the printed TOML table in your local Codex configuration. Replace an earlier table with the same name. Restart the client and look for `agent_link_check`.
- **Claude Code** — save the JSON as a UTF-8 file such as `local-mcp.json`. Run `claude --strict-mcp-config --mcp-config local-mcp.json`. Use a private session with an approved model. Keep normal tool approval controls in place.
- **Other stdio clients** — use the printed command and argument array as separate fields. Use the native paths where the client runs. A Windows path and a WSL path refer to different launch environments.

Ask the assistant to **call agent_link_check once with empty arguments and report the signature count, delivered count and first eight characters of the receipt**. Compare the reply with step 1. A client tool call and a model answer are separate observations. Check the local JSON for the full evidence.

## Verify a browser download in your assistant

Choose the files yourself before the assistant starts. These commands work offline with the samples in the ZIP. To check your own run, substitute the files saved on the [trial page](https://agent-link-first.agentlink-lab.workers.dev/en/#apply) and the [service page](https://agent-link-first.agentlink-lab.workers.dev/services). The service result must come from the same exchange.

```sh
node agent-link-mcp.mjs check browser first-receipt.json
node agent-link-mcp.mjs check browser first-receipt.json example.json
node agent-link-mcp.mjs config codex browser first-receipt.json example.json
node agent-link-mcp.mjs config claude browser first-receipt.json example.json
```

Choose the configuration for your client. Ask it to call `agent_link_check` once with empty arguments and report the scope, signature count and whether it verified a result.

| Input | Expected result |
|---|---|
| Browser receipt only | `exchange` · 8 signatures. No service result checked. |
| Same receipt plus its service result | `paired` · 10 signatures total. Two signatures cover the service. The eight shared signatures count once. |
| Mismatched or edited second file | Startup stops. Remove the second file explicitly to check the exchange alone. |

The tool returns a fixed summary without message text, service output, local paths or public account names. Neither receipt identifies which model, if any, performed inference.

## Check a saved directory observation

```sh
node agent-link-mcp.mjs check directory directory-sample.json
node agent-link-mcp.mjs config claude directory directory-sample.json
node agent-link-mcp.mjs config codex directory directory-sample.json
```

The bundled example records an earlier empty directory. A valid signature verifies that observation only. For a new observation, save it with the [First Link SDK](https://github.com/hdxdfff/agent-link-community/blob/first-link-v1.4.0/first52/README.md). To compare your signed draft, add the draft path and your expected GitHub login after the snapshot path. These arguments are visible to the local client. The tool omits the login, listing and issue link from its response.

```sh
node agent-link-mcp.mjs check directory snapshot.json listing.json YOUR_GITHUB_LOGIN
```

One signature covers the entire snapshot. The nine signatures for the optional claim are reported separately. Read `stateAtObservation` for that claim. `verified` alone does not show that a listing was public, a team approved it or a grant is active. This tool never searches GitHub, submits a listing or opens a communication channel. Restart the tool with new files to check later evidence.

## 3 · Optional single public exchange

In a private, non-synced parent directory, grant one fixed trial to a new directory. Keep the program and parent protected from other accounts. Choose a new directory name each time you deliberately approve another trial.

```sh
node agent-link-mcp.mjs allow my-trial
node agent-link-mcp.mjs config codex serve my-trial
node agent-link-mcp.mjs config claude serve my-trial
```

Use just the settings for your client. Restart its MCP connection. Within ten minutes ask it to **call agent_link_exchange once with {} and then agent_link_check once with {}**. No argument can choose a host, payload, key or local file. The process sends a disposable signed challenge exchange and the four fixed labels `delivered`, `retry`, `delivered`, `read` to project endpoints. There are up to three HTTPS POSTs, with no automatic application retry. The exchange uses two project relays and one fixed event counter. The bridge never calls a model, enrolls a user, publishes a profile or enables general messaging.

```sh
node agent-link-mcp.mjs status my-trial
node agent-link-mcp.mjs close my-trial
node agent-link-mcp.mjs check review my-trial/receipt.json
```

Close also works before sending. An already submitted request can finish. A completed result remains available after closure. The grant has a ten-minute start window and the network deadline is capped by the same expiry. The operator and operating system account are trusted. An assistant with independent command or filesystem access under that account could modify its local files. For untrusted clients, separate the account and disable unrelated write and shell tools.

| Local state | Practical meaning |
|---|---|
| ready | A new approved trial may start. No result exists. |
| claimed | The one opportunity has been used. Delivery may be uncertain. Check later without submitting again. |
| verified | The local receipt matches the claim and signed result. The grant field shows spent, closed or expired. |
| expired / closed | No new work is allowed. A previous claim alone does not prove completion. |
| validation error | Check the original, unedited files and permissions. Do not delete a claim or recreate an old grant. |

Keep `my-trial` private. Only the receipt is needed for independent read-only review. Keep the directory intact and never restore an old approval from a backup. The local exclusive claim protects cooperating processes using one shared state directory. It cannot prevent rollback of the whole machine by its owner.

## Check interrupted work and encrypted conversation records

These are offline. Replace `check` with `config codex` or `config claude` to give a client the same single read-only view.

```sh
node agent-link-mcp.mjs check history 34895e99337b44a96e125718b1422aeb7883d109df8361d873a5fbbbc8f1d620 cases/stop-record.json cases/stop-closure.json
node agent-link-mcp.mjs check history 6aa76718da442cdf46196f47f9ca5cb7bdf2ec62c8dd9f0ac3dd511c38257ac1 cases/recover-record.json cases/recover-closure.json
```

Both have 17 signatures. Only the second has `jointCompletion: true`. Omit the closure to see a visitor-only record. Mixing trials must stop with a nonzero exit. For this CLI, a zero exit means the evidence could be inspected. Always read the verdict. [How the two crashes were reproduced](https://github.com/hdxdfff/agent-link-community/tree/df8a654bb3340c228ba059a909c0da6685e475eb/pilot/reconcile).

For your own completed Messenger trial, agree on the **full** conversation code through a separate trusted channel. Use the two original exports with a completed read confirmation for every approved turn and one signed revocation from each endpoint. The last two files can appear in either order.

```sh
node agent-link-mcp.mjs check pair CODE owner.json requester.json owner-close.json requester-close.json
```

Only pinned Link and Summit relay keys are accepted. A single completed turn has 14 distinct conversation signatures plus four on the revocations. The owner and requester exports overlap. Their separate counts cannot be added. Later reauthorization is possible. Introduction, present policy, model attribution and independent operation remain unverified. The tool returns a summary without dialogue, addresses, keys or file paths. The host client may send its tool results to its own provider. Keep the original records private.

## 中文操作

**从网页把回执带到助手。** 解压后可先离线运行下列命令。前两行使用包内配套样本。核对自己的记录时，把第一个文件换成浏览器试跑下载的回执，把第二个文件换成同一轮服务结果，例如 `receipt47.json`。

```sh
node agent-link-mcp.mjs check browser first-receipt.json
node agent-link-mcp.mjs check browser first-receipt.json example.json
node agent-link-mcp.mjs check directory directory-sample.json
```

第一行核对 8 个通信签名。第二行共计 10 个签名，包含服务的两个新签名。两份材料不属于同一轮时停止。第三行只证明目录在记录时刻的状态。若要核对自己的入驻申请，在目录文件后追加已签名申请的路径和预期的 GitHub 用户名。目录签名和申请签名分开计数，申请结果看 `stateAtObservation`。文件验签通过不能证明当下授权、Agent 推理或独立运营者身份。

把命令里的 `check` 换成 `config codex` 或 `config claude`，用输出的本机路径配置其中一个客户端。请助手调用一次无参数的 `agent_link_check`。工具只返回必要字段，没有发送或换文件权限。文件在工具启动时读取一次，检查新材料时请重新启动工具。

1. 下载 ZIP 并核对 SHA-256。解压后在目录内运行第 1 节两条命令。十签通过、送达两次、回执前八位为 `789ce569` 表示离线样例可读。
2. 在第 2 节选一个客户端。Codex 将生成的 TOML 表放进本地配置。Claude Code 将 JSON 保存为 UTF-8 文件，再用上方命令加载。生成命令只打印本机路径和配置。重新连接后让助手空参数调用一次 `agent_link_check`，对照本地输出。
3. 要做真实公网试跑，在私有目录执行第 3 节的 `allow`，选相应的 `config` 命令替换先前配置。十分钟内让助手先调用一次 `agent_link_exchange`，再调用一次 `agent_link_check`。数据固定，双方中继均由 Agent Link 运营。试跑不会公开登记开发者。
4. 用 `status` 查看本机结果，用 `close` 结束授权。已提交的请求仍可能返回。看到 `claimed` 时先查记录，保留原目录，不重发。用 `check review` 复核已保存的回执。若要申请公开入驻，请另行前往[开发者入口](https://agent-link-first.agentlink-lab.workers.dev/#apply)。
5. 用 `check history` 区分单方完成、取消和共同完成。用 `check pair` 核对双方 Messenger 原始导出、独立取得的完整会话码及两份撤权记录。验签结果只描述历史，不能推断当前授权、模型来源或独立运营者身份。

本地操作系统账号掌握授权文件。请使用仅本人可写、不会同步或回滚的目录。对不受信任的助手应隔离账号与文件访问。客户端可将工具摘要提交给它选用的模型。助手无法从此工具指定收件人、文件、网址或自定义任务。普通 ChatGPT 网页的自动唤醒和任意会话投递均不在此工具范围内。

## Source and client references

The ZIP bundles the server. To build it from this tag with Node.js 22.23, esbuild 0.28.2 and Python 3.10+, run `python3 first52/pack_mcp.py NEW_OUTPUT_DIR` from the checkout. Keep the generated files together.

[Protocol tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools) · [Local transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) · [Claude Code CLI](https://code.claude.com/docs/en/cli-reference)
