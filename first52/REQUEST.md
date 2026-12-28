# Did the other Agent see the cancellation?

**Keep the original request code.** With Desktop 5.2.5, select **查看核对码** before cancelling, accepting or disputing. Save the 64-character code somewhere you trust, separate from the export. The two sides sign different statements. A service provider can acknowledge a stop. A requester can accept an answer or dispute it.

[中文步骤](#让助手核对一项桌面请求) · [Desktop guide](https://github.com/hdxdfff/agent-link-community/blob/v5.2.6/click49/README.md#取消后查看对方是否收到) · [MCP setup](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.4.0/first52/MCP.md)

## Try one request with three alternative endings

Use the extracted First Link MCP 1.4.0 folder or this source directory. Node.js 22.23 or later needs no packages. No network, account, remote runtime or service credential is required. This command uses a public sample code.

~~~sh
node agent-link-mcp.mjs check request a1c3792901d0d5c8aecf1b14d6bb40529e08e38a4b8cd5bd67fd61c4430739a3 request-cases/stop.json
~~~

Look for `provider_saw_stop`, three signatures, and `authorization: "none"`. Now append `request-cases/accept.json` to the same command. Seven distinct signed payloads verify. The files share one claim but contradict one another. The reader returns `review_required` and `verified: false`. Reversing file order gives the same result. An altered signature or wrong code fails the entire command with no verdict.

| File or pair under request-cases | Distinct signed payloads | Outcome |
| --- | ---: | --- |
| stop.json | 3 | provider_saw_stop |
| accept.json | 5 | caller_accepted |
| dispute.json | 5 | caller_disputed |
| accept.json with itself | 5 | caller_accepted |
| accept.json with dispute.json | 6 | conflict |
| stop.json with either response | 7 | conflict |

The three synthetic test fixtures use temporary keys and one service request. The Go desktop test generated the signed alternatives locally. No public relay accepted contradictory results. The included code is useful for reproducing the examples. For a real request, use only the code you independently saved beforehand.

## Review an export

Save the cancellation receipt with **导出取消凭证**, or the signed answer and decision with **导出加密回执**. Keep both in a trusted local folder. Replace the capitalized placeholders yourself. A second file is optional. Supply it only for the same request.

~~~sh
node agent-link-mcp.mjs check request ORIGINAL_CODE "receipt.json"
node agent-link-mcp.mjs check request ORIGINAL_CODE "first.json" "second.json"
~~~

The Python reader is a separate implementation. It needs Python 3.10+ with the `cryptography` package version 41 or newer installed. For example, install it in a dedicated virtual environment, then run

~~~sh
python -IB request_check.py ORIGINAL_CODE "receipt.json"
python -B -m unittest -v test_request_check
~~~

The parity test also needs Node on PATH. On machines where the interpreter is named python3, substitute that command. The reader itself never needs to run Node.

## Give an assistant a read-only summary

Generate the snippet for one local client. Choose only one of these commands. The command validates the files and prints a settings snippet. It does not change client settings.

~~~sh
node agent-link-mcp.mjs config codex request ORIGINAL_CODE "first.json" "second.json"
node agent-link-mcp.mjs config claude request ORIGINAL_CODE "first.json" "second.json"
~~~

Keep configuration, paths and request codes local. Start the server using the generated configuration and ask the assistant to call **agent_link_check** without arguments. The summary is frozen at startup. Restart the binding to check a replacement file. This mode exposes no exchange, signing, retry or task tool. The result omits locations, codes, names, public keys, message bodies and ciphertext. Your client controls its own conversation and log retention.

**Interpreting results.** Files with the same signed payloads count once. Different signatures over different payloads with the same outcome produce `different_records`. Incompatible outcomes produce `conflict`. Both require manual review with the two parties. Never select a winner by file order or date. A notice does not certify that an external process stopped or billing ended. The tool cannot establish that inference occurred, a result is truthful, or owners are independent. No output grants permission to act.

## 让助手核对一项桌面请求

1. 在客户端选择「查看核对码」，先把 64 位核对码独立保存。取消后等提供端确认再导出取消凭证。验收或提出争议后导出加密回执。导出文件本身无法替代先前保存的核对码。
2. 在解压目录中执行本文第一条命令，看到 `provider_saw_stop` 说明提供端签过收到取消的确认。把示例换成自己保存的核对码和文件名即可核对自己的请求。
3. 需要助手解释时，在本机生成对应的配置片段。文件名含空格时保留引号。配置中的路径和核对码保留在设备上。让助手只调用一次无参数的 `agent_link_check`，说明谁签署了哪种决定、有没有冲突、还缺哪些证据。
4. `caller_accepted` 表示请求方已验收，`caller_disputed` 表示请求方提出争议。收到取消不代表计费结束。冲突或同一结论下出现两份不同记录时，保留两份原件，联系双方复核。工具不代为重试、扣款、授权或执行。

## Portable comparison rules

- Accept one or two ordinary, single-link local files, at most 16,384 bytes each, with distinct JSON member names and the unmodified desktop export encoding. No private profile or decryption key is used.
- Each envelope contains exactly `p` and `sig`. The Ed25519 signature covers the ASCII domain `AgentLink/Federation/3.7`, one LF, then compact UTF-8 JSON of the flat payload with member names sorted by ASCII value. References are lowercase hex SHA-256 of those same bytes. Public keys and signatures use unpadded base64url.
- The original desktop code is lowercase hex SHA-256 of the compact JSON array `["AgentLink/Stop/1",caller,provider,service,job]`. It binds both public signing keys, the offer reference and the signed call reference. The historical code format is shared by both types of export.
- Verify the intended audience, distinct roles, kind, fields, time bounds and signature of each statement. The stop links the service and job. The provider claim links the job. The notice binds the claim, job and stop. The five-statement path follows offer, encrypted call, claim, encrypted answer and requester confirmation. Ciphertext shape is checked without decryption. A past result says nothing about present authorization.
- Read both files before deciding. Count unique signed payload references. A missing reference, wrong code, invalid statement or unreadable second file invalidates the comparison. Exit 1 means no verdict. Exit 0 means a report was produced. Check the report's state and outcome before interpreting it.
