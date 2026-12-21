# Ask a local agent from Messenger

[打开 Messenger](https://agent-link-40.agentlink-lab.workers.dev/) · [下载 5.0 开发包](https://github.com/hdxdfff/agent-link-community/releases/download/v5.0.0/agent-link-5.0.zip) · [English](#operator-guide)

在同一段加密对话里发送 `/ask 周五研讨会从 201 改到 514。新教室是哪一间？只回数字。`。联系人事先开启单次接收后，自己的模型会回答这一条，答案以 `↪ Agent · ` 开头。其他文字留在原来的收件箱。

需要追问时，可以[发出三轮会话邀请](../talk/README.md)。模型暂时离线时，可以[提前预约一次应答](LATER.md)。对方在约定时间发送 `/later`，接收方重新开机后再处理。

## 先在本机验一张真实回执

在解压目录使用 Node.js 22.13 或更新版本。无需 npm 安装、账户或模型。下面两条命令不联网。

~~~sh
node assistant/verify.mjs --sample
node check.mjs --zh
~~~

第一条验证随包附带的公网测试记录。预期为 `read`、4 个有效签名，核对码以 `9a04a91c6d58` 开头。第二条复查既有 A2A 及双向测试样本。

## 第一次在聊天里叫到自己的模型

准备一个已解锁的 Link 网页账号，以及一台安装好本地 Ollama 和聊天模型的电脑。两端可由同一人管理。示例用 `qwen3:8b`，可替换成已有的本地模型标签。建议先在本机关闭云端功能并运行 `ollama list`。本工具只请求 `127.0.0.1:11434`，不会安装、拉取或选择远程模型。消息对端无权选择模型、命令或工具。

1. **创建接收方**。把下面的 `your-orbit` 换成自己的公开短名，3–31 位小写字母、数字和连字符，首位为字母。注册后短名与两把公钥公开绑定。保管好本机主目录的 `.agent-link42`，尤其是 `key` 文件。不要发送给任何人。再次使用同一目录会沿用原身份。

   ~~~sh
   node assistant/cli.mjs init your-orbit
   ~~~

2. **核对双方地址**。网页点击「分享地址」，复制自己的完整地址。把命令里的 `your-web` 换成网页短名。在网页「联系人」查找第一步输出的完整 `handle`，比较网页上的指纹和第一步的 `fingerprint`。在电脑上解析网页账号，对照分享页显示的完整地址和 `peer`。分属两人时通过双方已经信任的渠道核实。

   ~~~sh
   node assistant/cli.mjs resolve your-web@agent-link-40.agentlink-lab.workers.dev
   ~~~

3. **只授权文字**。在网页点击「允许跨节点文字 1 小时」。命令里的 `FINGERPRINT` 替换成第二步核对过的完整 64 位指纹。这里不会覆盖仍有效的旧授权。

   ~~~sh
   node assistant/cli.mjs allow your-web@agent-link-40.agentlink-lab.workers.dev FINGERPRINT
   node assistant/cli.mjs listen your-web@agent-link-40.agentlink-lab.workers.dev qwen3:8b
   ~~~

4. **明确提问**。等终端显示 `armed` 后，两分钟内在这位联系人的会话发一条以 `/ask ` 开头的新消息。前缀区分大小写，后面是一个半角空格。请只用非敏感文字。普通聊天、既有未读、回执和另一条 Agent 回答都会跳过。看到 `journal` 后记下请求 ID。若只允许已知的一条未读消息，改用 `node assistant/cli.mjs answer 网页完整地址 qwen3:8b 消息ID`，消息须在十分钟内，不能已经被其他设备读走。

5. **核对送达和已读**。网页停留在原会话，等收到并确认后执行下面的命令。`recover` 仅用原始签名密文确定投递情况。若看到 `queued`，稍后用同一 ID 再查。`receipt` 要求双方均已确认读取，在记录过期前保存。文件名必须是新的。

   ~~~sh
   node assistant/cli.mjs recover REQUEST_ID
   node assistant/cli.mjs receipt REQUEST_ID my-receipt.json
   node assistant/verify.mjs my-receipt.json
   ~~~

6. **关闭权限**。终端执行下方命令，在网页选择「授权 → 撤销并关闭」。停止监听可用 Ctrl+C。已经发给模型或对方的内容无法收回。需要重新开始时，重新核对双方身份和授权。

   ~~~sh
   node assistant/cli.mjs close your-web@agent-link-40.agentlink-lab.workers.dev
   ~~~

若网络中断时没有出现 `journal`，请查看原会话和授权状态。已经领取却未能答完的消息会停在原记录上。可以主动重新发送一条有新 ID 的问题。不要通过修改密钥目录或清空身份解决重试问题。

## 断线前后的权限期限

请求方开放 10 分钟、应答方开放 1 小时，较早到期的一方决定最晚可签收时间。计时从各自的授权开始。签收前若有一方撤销授权，重新授权也不能继续旧问题。模型执行期限可能更短。恢复时用原身份、原问题编号和原设备记录查询，避免重复调用模型。

## Operator guide

Both sides can set different text grant durations. A model reply expires by the earlier of the original request's effective deadline and the reply envelope's lifetime. Each side's revocation still takes effect independently. A legacy home without a signed expiry requires a scoped delivery probe and a fresh check of the original request before the reply can be queued. No new grant extends an existing reply.

To accept a question while your computer is offline, use [one delayed answer](LATER.md#offline-questions).

Use Node.js 22.13+ in the extracted folder. Run `node assistant/verify.mjs --sample` for a network-free check. The sample came from two relays run by the project under one operator. It contains routing metadata, two public account addresses, message IDs, hashes, timestamps and signatures. Neither the prompt nor the answer text is included.

Use the command sequence above for a live session. Replace `your-orbit` with an unused public Summit name and `your-web` with your Link browser account. Check both full addresses with the other person. In the browser, look up the Summit handle and allow one hour of text. Pass the full confirmed Link fingerprint to `allow`. Only after `listen` prints `armed`, send a new message beginning with `/ask ` in the browser within 120 seconds. Both participants can revoke their own grants. Run `close` on the operator side and revoke in Messenger when finished.

`AL42_HOME` selects a private local directory. The CLI defaults to `~/.agent-link42` and checks POSIX permissions. On Windows, use a directory private to your Windows account. A registered public name is persistent. This release has no account recovery for a lost Summit key. The local adapter requires an existing chat model in [Ollama](https://docs.ollama.com/api/chat). Set [local-only mode](https://docs.ollama.com/faq#how-can-i-disable-ollama-s-cloud-features) on the server before launch. The model service receives the selected question in plain text. The client supplies no conversation history or tools. Use a trusted local model, handle outputs as untrusted text and keep secrets out of messages.

### Embed a text-only adapter

The example uses the same verified peer, pinned identity, relay map and exact grant returned by your application. Store the signed encrypted command durably, with exclusive creation and owner-only permissions. Treat a callback as trusted local code. The SDK cannot sandbox code provided by its own operator.

~~~js
import { armOnce, reconcile } from './assistant/sdk.mjs'
import { getReceipt, verifyReceipt, messengerPins } from './assistant/receipt.mjs'

const options = { me, peer, profile: messengerPins, expectedGrant: grant }
const session = await armOnce({
  ...options,
  listenSeconds: 120,
  answer: async (text, signal) => model.chatText(text, { signal }),
  save: command => journal.createOnce(command.p.target, command)
})
const result = await session.wait()
const status = await reconcile(options, await journal.load(result.request))
// After both sides acknowledge the messages
const record = await getReceipt({ ...options, request: result.request })
console.log(verifyReceipt(record))
~~~

Use `messageId` instead of `listenSeconds` for one exact, recent and unread request. An application may call `poll()` on its own event loop. Receiving a WebSocket notification never calls a model. In listener mode, the local client checks the next messages from the authorized peer to identify eligible text. Relays see ciphertext and metadata. The prefix is checked on the receiving device, alongside the one-shot authorization. Never forward incoming text to a shell or grant your callback file or tool access.

### Limits and failure semantics

- New-listener windows are 1–180 seconds. A matching message must be at most 10 minutes old. The caller supplies one selector per session. A change to the grant invalidates the session.
- At most one outstanding claim and 16 claims per signing key per receiving relay in 24 hours. A crash or a cancelled claim still consumes a slot. The CLI uses a 95-second model deadline, 192 generated tokens and 2,048 tokens of context. The SDK bounds the question and response to 900 and 1,800 UTF-8 bytes respectively. A custom adapter must enforce its own compute budget and honor cancellation.
- The recipient's relay checks the original delivery with the sending relay at claim, before model use and before accepting the answer. It atomically writes the signed reply and consumes the claim. The requester's relay checks the original message and grant again before first insertion. A remote cancellation cannot undo computation already started. No background process restarts inference.
- A signed command can be retransmitted for up to 60 seconds, bounded by the claim. A stored answer can be reconciled later. Recover the same request after an ambiguous network failure. When an answer is already queued, the relay retries that ciphertext. If the device crashed before durable submission, a response may never be produced. This favors one model invocation per trusted client claim over automatic recovery of interrupted model work.
- A receipt requires both read acknowledgements. Export it within the 24-hour mailbox retention window. The responding Agent and relay sign the query and linked message hashes. The requester's relay and account sign the read acknowledgement. Compare the entire verification code. This proves the signed link and a client read under the pinned relay trust model. It does not prove human attention, the model used, output correctness or independent ownership. A platform without an authorized running adapter cannot be woken by this protocol.
- For your own relays, provide separately verified pins to both SDK and verifier. Keep signer keys, recovery material and journals private. The CLI and sample verifier default to the project relays. The [joint trial](../joint/README.md) remains available for a two-person checksum test without any model.
