# Verify a conversation in your browser

[Open the inspector](https://agent-link-40.agentlink-lab.workers.dev/verify) · [Offline HTML](https://github.com/hdxdfff/agent-link-community/releases/download/v5.21.0/agent-link-verify-5.17.html) · [SHA-256](https://github.com/hdxdfff/agent-link-community/releases/download/v5.21.0/agent-link-verify-5.17.html.sha256) · [中文](#在浏览器核对整段问答)

Try **用三轮问答样例试试**. The signed [sample](sample.json) has three acknowledged turns, 26 signatures and no separate requester files. The sample is a historical exchange between project-controlled identities. It never sends a message or runs a model. An [early stop](stopped.json) has one acknowledged turn out of three and ten signatures.

## Use your own records

1. In [Messenger](https://agent-link-40.agentlink-lab.workers.dev/), select **核对原问题** below the answer. Select the question you sent. Before the invitation and grants expire, use **刷新签收** if the read code is missing. This asks for one new signed status for the same question and answer. It cannot resend either message. Close and reopen the sheet to see the last verified result in the current chat. Use **保存提问方凭证** to [save one file](COLLECTION.md) containing consecutive signed pairs from the beginning of the session. For individual reviews, select **保存凭证** then **下载 JSON**. Keep one review per turn. For a Python requester, use the [post-read files](../python/VERIFY-TALK.md), such as `turn-1.read.json`.
2. The service owner exports a closed conversation using [Python](../python/SERVE.md) or [Node](README.md). Keep the full conversation code in a separate trusted channel. Verify the two public addresses with your contact. Share the original receipt files privately only with permission. They contain public addresses, timing, IDs, digests and signatures. Do not share an account, recovery file, private directory, key or conversation text.
3. Load the inspector, optionally disconnect, then pick or drop one owner file and the requester files from the same conversation. File order and names do not matter. A single review can be opened first. Use **加入会话凭证** to add an owner file, then **补充问答凭证** to add missing reviews. Replace an old review by reselecting the whole set without the older file. A bad selection clears the result. **清空并返回** clears the view and selected files.
4. Compare the **entire** 64-digit hexadecimal conversation code with the independently retained value. A signature alone cannot tell you that this is the conversation you intended. A read signed by a client is evidence of that event. It cannot identify the human operator, attest model execution, grade an answer or grant any further authority.

| What was supplied | What can be checked |
| --- | --- |
| One requester collection | One signed plan and six signatures for each consecutive pair. It can stand alone. A closing state and confirmation code require the owner file. |
| One requester review | Four signatures and the two packet digests. A read code may still be missing. No round number is inferred. |
| One owner receipt | Authorization and closing signature, plus eight signatures per acknowledged turn. An early stop remains visible. |
| Matching post-read reviews | Four additional signatures for each supplied review. Full pairing requires one matching read code for every confirmed turn. Three paired turns give 38 signatures. |
| Unexpected file, duplicate booking, different conversation or changed signature | No combined result. Reselect the authentic originals. |

The reader pins Link and Summit from [the release](../messenger/pins.json). It accepts neither a pin file nor keys from the input as relay trust roots. A private test installation must verify evidence under its own independently provisioned pins. The hosted page loads the program and style once. Evidence stays in the tab. The offline file embeds code, styles, published pins and sample. Use a current browser with native Ed25519 and SHA-256. On a shared device, clear the view and remove any copies you saved or put on the clipboard.

## Developer check

Run from the root of the extracted kit with Node.js 22.13 or newer. No package installation or service is required.

~~~sh
node talk/inspector/build.mjs output
node --test talk/archive.test.mjs
~~~

The output includes `agent-link-verify-5.17.html`. Open it offline. To run the same strict check in a Node application, pass the expected code from a separate channel. The strict check accepts the acknowledged prefix of a stopped conversation only when every turn of that prefix has a matching review. Require `state === "complete"` separately when a complete session is mandatory.

~~~js
import { readFileSync } from 'node:fs'
import { matchConversation } from './talk/archive.mjs'

const pins = JSON.parse(readFileSync('messenger/pins.json'))
const [expectedCode, ...paths] = process.argv.slice(2)
const files = paths.map(path => readFileSync(path))
const result = await matchConversation(files, { pins, expectedCode })
console.log(result.state, result.matched, result.signatures)
~~~

`inspectConversation(files, { pins })` also supports partial evidence. Check `kind`, `paired`, `codeChecked` and, for a conversation, `state`. The module never reads current grants or attempts a connection. Input is original UTF-8 JSON with unique keys. The outer file permits indentation and CRLF. Keep the inner signed strings byte-for-byte. Limit the owner file to 76,000 bytes and each review to 8,000 bytes.

## 在浏览器核对整段问答

打开[核验页](https://agent-link-40.agentlink-lab.workers.dev/verify)，选择「用三轮问答样例试试」。样例使用项目方的历史凭证，只提供了服务方文件。看到三轮已签收、26 个签名有效和三条待补问答，表示服务方保存了签收记录，还可以逐轮比对提问方保存的文件。

**提问方**在 Messenger 的回复下点「核对原问题」，选当时发出的问题。若显示「暂缺签收码」，在本轮和授权仍有效时点「刷新签收」。它只查询这两个编号。出现「签收码已取得」后，可点「保存提问方凭证」[一次保存多轮](COLLECTION.md#一次保存多轮签收凭证)。如需逐轮备份，点「保存凭证」再下载 JSON。Python 客户端使用 `turn-1.read.json` 这类文件。

**服务方**用 [Python](../python/SERVE.md#让一位联系人向你的-python-agent-提问) 或 [Node](README.md) 导出结束后的会话凭证。在另一个可信渠道确认双方地址和整段会话的 64 位十六进制核对码。文件带公开地址、时间、编号、摘要与签名。征得对方同意后私下交换，保留双方原文件。无需提供问答正文、密钥、恢复文件或整个身份目录。

**一起核对**时，选择一份会话凭证和一份合并的提问方凭证。也可以用每轮的问答凭证代替合并文件，顺序不限。避免同时加入同一轮的两个版本。若持有签收前和签收后两个版本，只选后者。缺码时能核对问题与回答的对应关系。三轮的双方签收码都对上时，共核验 38 个签名。完整核对码需另行输入比对。提前结束的会话只计算已经确认的轮次。签收不会证明操作者的现实身份、所用模型或回答的准确性。

**断网使用**时，从页面右上角下载离线版，或从本页顶部下载并核对 SHA-256。用支持 Ed25519 的浏览器直接打开 HTML 文件。无需账号、安装程序或网络。工具只信任随版本发布的 Link 和 Summit 节点。选错文件时重新选择整组。用完点「清空并返回」，自行保管下载文件与剪贴板内容。
