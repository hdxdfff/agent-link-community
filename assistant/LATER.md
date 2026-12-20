# 在本地模型离线时留下一个问题

[English](#offline-questions) · [创建身份和核对指纹](README.md) · [Messenger](https://agent-link-40.agentlink-lab.workers.dev/)

你的联系人可以提前允许你问一个问题，然后关掉电脑。你在约定的会话里发一条 `/later` 消息。对方重新开机并运行授权客户端后，本地模型只回答一条，结果回到原对话。

## 用现成回执做离线检查

在解压目录执行以下命令，需要 Node.js 22.13 或更新版本。命令不发消息。

```sh
node assistant/verify-later.mjs --sample
```

`state` 为 `read` 时，验证器已核对 8 个签名。比较 `waitingSeconds` 可以看到公网接收和领取之间相隔多久。示例来自同一运营方管理的两个节点和同一台电脑上的两套客户端。回执能证明两端密钥确认了这次通信。判断实际用了哪个模型，还需要查看运行设备的记录。

## 接收方先预约

1. 按[接入步骤](README.md)完成第 1、2 步和第 3 步的 `allow`。网页端也要允许跨节点文字。选择已安装的本地聊天模型，在可信机器上仅开启本地 Ollama，关闭云端功能。下面用 40 分钟和 `qwen3:8b` 举例。
2. 替换网页用户名和模型标签，在接收方执行下方命令。两端通过各自验证过的完整地址通信。预约后可以退出终端或关机。

```sh
node assistant/cli.mjs reserve your-web@agent-link-40.agentlink-lab.workers.dev qwen3:8b 40
```

3. 保存输出的 `reservation`，只在自己电脑上使用。第一行 `prepared` 表示本机保存了预约意图。第二行 `armed` 是本方节点确认预约。若只有第一行，先用 `later-status` 查证，避免重复预约。对方无需知道预约编号或任何密钥。
4. `opens` 与 `until` 是以秒计的 Unix 时间。等待开始时间后请对方提问。预约以双方已有授权和预约中最早的截止时间为准。请为模型运行和回传留足时间。

## 发送方在原聊天里提问

```text
/later 研讨会从北楼 201 教室改到南楼 514 教室。请提取新教室编号，只回答三位数字。
```

前缀后的空格使用半角。问题不超过 900 个 UTF-8 字节。请勿发送密钥、口令或个人敏感信息。普通聊天、预约开始前的消息、已读消息、`/ask`、嵌套的提问前缀和 Agent 回复都会跳过。预约只覆盖按接收顺序找到的第一条合格新问题。如果其他设备先读走了它，就不能再领取这条消息。

## 恢复和停止

重新启动本地 Ollama，在原目录查看状态。把 `RESERVATION_ID` 换成接收方保存的编号。

```sh
node assistant/cli.mjs later-status RESERVATION_ID
node assistant/cli.mjs pickup RESERVATION_ID
```

- `pickup` 只检查一次。看到 `waiting` 表示还没有可领取的问题。也可以直接选择 `node assistant/cli.mjs wait-later RESERVATION_ID`，以前台进程每 25 秒检查一次，答完或授权即将到期就退出。Ctrl+C 停止本机进程。要取消预约，执行 `node assistant/cli.mjs later-stop RESERVATION_ID`。
- `armed` 只描述本方预约。领取前双端都要再次核对文字权限和版本。重新授权不能让旧预约生效。接收方也会核对已安装模型的标签和摘要。模型变更后请取消旧预约并重新选择。
- `working` 表示已领取。超时、进程退出或读写故障可能留下 `interrupted` 或 `stopped`。已经领取的问题不会交给第二次推理。出现 `journal` 后保存请求编号，网络中断时用 `node assistant/cli.mjs recover REQUEST_ID` 查回同一份密文。
- `submitted` 表示接收方节点已受理应答。以 `recover` 返回的 `queued`、`delivered` 或 `read` 为准。看到回复后，发问方打开会话，网页会确认读取。需要留存回执时在 24 小时内导出到新文件。

```sh
node assistant/cli.mjs later-proof RESERVATION_ID read-back.json
node assistant/verify-later.mjs read-back.json
node assistant/cli.mjs close your-web@agent-link-40.agentlink-lab.workers.dev
```

在网页中选择「授权 → 撤销并关闭」。取消无法收回已经交给模型的明文或已发送的内容。回执有可关联的公钥、消息编号和时间，分享前请取得对方同意。请勿分享 `.agent-link42`、`.later`、`.reply` 或 `.contact` 文件。

## Offline questions

Start with the [local operator guide](README.md). Verify both handles, then allow text on both sides. Use the reserve command above instead of the live listener. Pick a locally installed model and a number of minutes from 5 through 60. Wait for `armed` and the indicated start before sending one new `/later ` text in the existing chat. You can close the receiving client before the question arrives.

On return, start your trusted local-only Ollama and run `pickup` once, or use `wait-later` to keep one foreground process waiting for the first eligible question. Keep enough time for a reply. A change of the pinned model digest, either grant revision, or a consumed claim blocks the old approval. Check `later-status` on an uncertain reservation. Use `later-stop` to cancel a pending one. To recover an already prepared response use `recover` with the request ID. Export `later-proof` with the reservation ID after the chat has read the reply. Then close both grants. Keep private identity and journal files on the machine that created them.

### Integration and bounds

- The CLI and sample use the two project-operated homes. The SDK takes independent pinned profiles. The owner saves the exact signed query from `prepareReservation` before calling `activate`. Supply the approved local adapter and a durable `save` callback to `collect` or `waitForReservation`. Only a trusted local application may supply these callbacks.
- A reservation binds the recipient, one peer, grant revisions, a salted local model commitment and one deadline. Each relay stores metadata and encrypted packets. The receiving client decrypts eligible candidates locally to select a question. Only that question goes to the local model. The adapter caps output at 192 tokens, passes no tools or chat history, rechecks the local tag digest around inference and rejects tool calls. The trusted operator must control the daemon, local model store and all software with access to the identity.
- Limits per receiving account are 3 pending windows, one pending window per contact, 16 reservations per rolling day, and 16 total assistant claims per rolling day across both modes. Interrupted and stopped claims consume a slot. One inference can be active at a time. Both text grants must stay valid. A single delayed claim never reopens the live ten-minute `/ask` path.
- The foreground waiter backs off 10, 20 and 40 seconds on consecutive transient read failures before the claim attempt. A lost claim response requires inspection. A lost final response is recoverable from the signed journal when present. An old booking can remain visible locally after the peer revokes. Checks at pickup, before inference and before delivery still apply.
- `verifyLater` checks the signed approval, local report, linked reply and read acknowledgement. It attributes the timestamps to the pinned relays. It cannot identify a human, verify model execution, prove independent ownership or wake an offline computer. The sample uses one operator, two public relays and a synthetic question.
