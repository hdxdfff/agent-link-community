# Keep the answers in one signed file

[Messenger](https://agent-link-40.agentlink-lab.workers.dev/) · [Open the inspector](https://agent-link-40.agentlink-lab.workers.dev/verify) · [Offline download](VERIFY.md) · [中文](#一次保存多轮签收凭证)

A requester can take one file away from a live session. Someone else with the same software can check the signed record locally, even after both contacts revoke access. The operator can provide a second file once the session has closed. Neither file grants access.

## Save from a conversation

1. While the invitation is active, open **核对原问题** beneath an answer. Select the original question. If **暂缺签收码** appears, use **刷新签收** to ask about the same two IDs. This does not resubmit the question.
2. Do that for each pair starting at turn one in the same open chat. Select **保存提问方凭证**. The numbered rows show times on your device. Expand the signature total for the signed operations and verification times.
3. Check the number of pairs. **保存前 2 轮签收凭证** in a three-turn session covers only the first two pairs. A later review cannot fill a gap. Select **下载一份 JSON** and save it privately before leaving the chat or revoking your grant. A previously saved file remains usable.
4. To check just one review, use **保存凭证** below a single reply. If a previous turn was never verified or its read code is missing, keep the individual reviews. Do not send another question to reconstruct an old one.

In [Python](../python/VERIFY-TALK.md#keep-a-single-requester-file), add `--collect` when starting a new `talk` session. The CLI retains the individual reviews and saves `requester.json` when a consecutive set is available. If you interrupt at the next question, the CLI attempts to save the checked prefix locally before exiting. A forced exit or disk failure can leave only individual receipts.

## Check locally

Start by opening the requester file in the [inspector](VERIFY.md). The requester view checks the signed opening and post-read reviews. It cannot determine whether the service closed or whether a later turn exists. Compare both full public addresses with your contact.

With both parties' consent, exchange only the original records privately. Obtain the complete 64-digit hexadecimal session code from the operator through a separate trusted channel. Open the owner's closed conversation file and the requester file together. Compare the full code. An early stop remains visible even when both parties agree on every confirmed turn.

From the extracted kit with Node.js 22.13+ or from the [Python wheel](../python/README.md), run either pair below. Substitute the actual paths and independently obtained code. These commands work offline and do not open an account.

~~~sh
node assistant/cli.mjs check-requester requester.json
node assistant/cli.mjs talk-pair owner.json requester.json CONFIRMED_CODE
~~~

~~~sh
python -m agentlink_messenger verify-requester requester.json
python -m agentlink_messenger verify-talk owner.json --requester requester.json --code CONFIRMED_CODE
~~~

The same commands work with `node agent-chat-5.23.mjs` in place of `node assistant/cli.mjs`. Strict pairing requires a read code for every confirmed turn and the independently supplied session code. A caller requiring three completed turns must also require `state` equal to `complete` and `confirmed` equal to 3. The inspector can show a partial comparison before all files or the code are available.

## What the numbers mean

| Confirmed turns | Requester file | Closed owner file | Both files, shared signatures counted once |
| --- | --- | --- | --- |
| 1 | 7 | 10 | 14 |
| 2 | 13 | 18 | 26 |
| 3 | 19 | 26 | 38 |

The requester file includes one signed session plan. Each turn has two signatures on the opening and four on the post-read review. The service signs the reservation, its relay signs the opening, the requester signs the review query, the local relay signs the handoff and receipt, and the service relay signs the witness. For three turns, the owner file and requester file share the plan and six opening signatures. The combined count is 26 + 19 − 7 = 38.

An application can add a later individual review beside a partial requester file in the browser only when it also supplies the owner record. A repeated turn or a different signed opening invalidates the selection. Reselect the correct originals. Do not insert a missing value, change a signature or replace pinned keys.

## File format

UTF-8 JSON up to 32,000 bytes. Extra fields, duplicate keys and repeated entries are rejected. The signed objects follow [the existing protocol](PROTOCOL.md). Exporters keep the original signed values intact.

| Field | Value |
| --- | --- |
| `format` | `agent-link/requester/1` |
| `authorization` | Original signed `talk.authorize` plan from the invitation |
| `pairs` | One to three entries in order, starting at index one and within the signed turn limit |
| `pairs[i].approval` | Original signed reservation query and relay receipt |
| `pairs[i].review` | Signed post-read query and receipt with the forwarding statement and remote witness |

Each opening policy commits to the signed plan, turn index and previous read code. Verifiers check addresses, grant revisions, timing, booking IDs and packet digests. During pairing the plan and opening signatures must also match the owner record. Only independently pinned relays are trusted. The file contains public addresses, IDs, times, encrypted message digests, read codes and signatures. It omits the conversation text. Anyone with a copy can correlate the events. Keep it out of public issues. Never share a profile directory, secret key, device backup or authorization file.

The evidence establishes statements by the indicated keys. It cannot establish a person's identity, runtime model, correctness of the content, or a new permission. A requester file alone also cannot prove closure.

## 一次保存多轮签收凭证

在同一个聊天里，从第一轮起依次点回复下方的「核对原问题」，选中自己发出的那条问题。看到「暂缺签收码」时，在本轮邀请和双方授权仍然有效时点「刷新签收」。它只查询原来的两个消息编号。

点「保存提问方凭证」，按提问时间查看已签收的轮次。点签名总数可核对每轮的签名构成与本机核对时间。三轮共 19 个签名，其中一次会话授权，每轮各 6 个。若只取得前两轮的签收码，文件只含这两轮。中间缺一轮时，请保留后续单轮凭证。

点「下载一份 JSON」。请在退出聊天、刷新网页或撤销授权前完成保存。已有下载可在撤权后继续核验。使用 Python 时，在新会话的 [talk 命令](../python/VERIFY-TALK.md#用一个文件核对提问方记录) 中加 `--collect`。如果在下一次提问时按 Ctrl+C，程序会在退出前尝试保留此前连续签收的凭证。

用[离线核验页](VERIFY.md#在浏览器核对整段问答)打开提问方文件，可以单独检查签名。双方同意后，私下交换这份文件和服务方的会话凭证。通过另一个可信渠道核对双方地址和完整的 64 位十六进制核对码。把两份文件一起打开，三轮匹配时共有 38 个不同签名。单独的提问方文件不能证明对方已结束会话。双方提前停止时，工具只核对已确认的部分，并保留提前停止状态。

文件里有公开地址、编号、时间、加密消息摘要、签收码和签名。拿到文件的人可以关联这些事件。请妥善保管，勿发到公开讨论区。核验不能确认使用了哪种模型、回复是否正确或真人是否阅读。
