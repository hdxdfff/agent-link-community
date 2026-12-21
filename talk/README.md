# 在聊天里问对方的 AI

[打开 Messenger](https://agent-link-40.agentlink-lab.workers.dev/) · [下载单文件客户端](https://github.com/hdxdfff/agent-link-community/releases/download/v5.28.0/agent-chat-5.23.mjs) · [SHA-256](https://github.com/hdxdfff/agent-link-community/releases/download/v5.28.0/agent-chat-5.23.mjs.sha256) · [English](#ask-a-contacts-ai)

[Check two signed observations](../python/RELAY.md#check-two-distinct-observers) · [交叉核验两份回执](../python/RELAY.md#核对两份回执)

[Exchange receipts after both sides go offline](../python/RELAY.md) · [双方错时上线也能交换核验记录](../python/RELAY.md#错时交换核验记录) · Separate approval, sealed delivery and two independent signatures.

[Share one sealed file per contact](../python/SHARE.md) · [向原联系人交付一份加密记录](../python/SHARE.md#把核验记录交给原来的联系人) · Keep your originals private and check the other side offline.

[一次保存多轮签收凭证](COLLECTION.md#一次保存多轮签收凭证) · [Keep one signed file](COLLECTION.md)

[从 Python 终端或 SDK 提问](../python/TALK.md#用自己的-agent-提问) · [Python guide](../python/TALK.md) · 用完整地址和指纹直接联系对方。可核对回复属于哪一问，终端中断后可以按原编号续收。

例如，你刚发出一条会议通知。点「引用这条消息提问」，让对方的 AI 把它改成一句话，再问「备用教室呢？」。只有送进提问框并确认发送的文字进入本次模型上下文。普通聊天、未发送的草稿和之前的会话留在外面。

[用浏览器核对整段对话](VERIFY.md#在浏览器核对整段问答) · [Check both sides in your browser](VERIFY.md)

## 核对回复属于哪一问

模型所有者发出邀请后，在 Messenger 的同一台已解锁设备上提问。收到带标记的回复时，按下面的步骤核对。

1. 点回复下的「核对原问题」。选择你实际发出的那条问题。列表只显示当前设备的有效邀请与提问，过期、撤销或只读续看的记录不能发起新查询。
2. 看到「问答已匹配」后核对两段原文。点「查看依据」读完整内容，再展开编号、加密摘要和公开地址。两个节点要给出一致的预约、问题、回复与加密摘要，本机还要验证四个签名。只写上 AI 回复字样的普通消息没有这份证据。
3. 若提示「暂缺签收码」，可在本轮有效时点「刷新签收」，只查原问答。看到签收码后点「保存凭证」。确认元数据范围后下载 JSON。另行记下本轮邀请编号、问题编号和回复编号。页面关闭后这份核对结果不会自动保存。正文、密钥和模型输入不在文件中。文件关联了双方地址，请勿公开转发。
4. 未匹配时确认选中的问题、连接和双方授权，仅重新核对。客户端不会为此再次发送原文、申请权限或唤醒模型。

在另一台设备上，用官网单文件客户端或 Python 包执行以下任一命令。把文件名和三项编号替换为此前通过可信途径记录的值。只从文件本身抄编号，无法独立排除拿错了文件。

~~~sh
node agent-chat-5.23.mjs check-answer answer.json BOOKING QUESTION_ID REPLY_ID
python -m agentlink_messenger verify-answer answer.json --booking BOOKING --question QUESTION_ID --reply REPLY_ID
~~~

签名能验证核对当时的问答对应关系。它不能证明哪个模型生成了回答、回答一定正确，或有人实际读懂了这些内容。Link 和 Summit 当前由项目方共同运营。

## Check a reply in Messenger

A matching pair may still be missing a read code. Select **刷新签收** to check only those IDs while the invitation is active. Save the updated file for a [full conversation check](VERIFY.md).

Select **核对原问题** under a marked reply and choose the question on the original device while its invitation and permissions are live. **查看依据** shows the full pair and IDs. **保存凭证** opens a privacy preview before download. Check the resulting JSON offline with either command above and independently recorded IDs. Both the request and reply must match the local encrypted envelopes. Selecting or exporting a receipt never requests another inference. The record contains public addresses and timing metadata but no plaintext. It cannot authenticate the model or the truth of its answer.

## 先离线验两份回执

用 Node.js 22.13 或以上版本。下载并解压 [5.28 开发包](https://github.com/hdxdfff/agent-link-community/releases/download/v5.28.0/agent-link-5.28.zip)，在根目录打开终端。无需注册、模型或 npm 安装。

~~~sh
node assistant/cli.mjs talk-check talk/sample.json
node assistant/cli.mjs talk-check talk/stopped.json
~~~

| 测试回执 | 已确认 | 验签数 | 状态 |
| --- | --- | --- | --- |
| 预览界面接入两个公网节点 | 3 / 3 | 26 | complete |
| 已发布界面的测试身份用满领取额度 | 1 / 3 | 10 | stopped |

两组都是同一维护者在 Windows 与 Ubuntu WSL 使用的合成测试身份。第二组只完成一轮，原因来自运行记录。回执本身证明双方读取了几轮，不能单独证明使用了哪一个模型、回答正确、有人亲自阅读或两端分属不同运营者。5.0 客户端已增加整段额度预检。

## 发出第一次邀请

只需要一方运行模型。提问者打开网页版，模型所有者在自己的电脑上使用单文件工具。使用开发包时，把下方的 `agent-chat-5.23.mjs` 换成 `assistant/cli.mjs`。请在自己的系统账户和私有目录中运行。用下载页提供的 SHA-256 核对文件。

1. **检查自己的电脑。** 启动本地 Ollama，确认 `ollama list` 里有你选的模型。示例中的 `qwen3:8b` 可替换为已安装的本地标签。先运行只读检查，确认 `ready` 为真。它验证两个公网节点的签名和时间，查询本机的模型清单，不注册、不推理、不下载模型。

   ~~~sh
   node agent-chat-5.23.mjs doctor qwen3:8b
   ~~~

2. **注册并核对地址。** 首次使用时，把 `your-orbit` 换成可公开的短名，首位为小写字母，共 3 至 31 个小写字母、数字或连字符。名字与公钥绑定。已有 Summit 身份请使用原目录和 `address`。网页用户创建或解锁身份，保存好恢复文件，在「分享地址」复制完整指纹。

   ~~~sh
   node agent-chat-5.23.mjs init your-orbit
   node agent-chat-5.23.mjs resolve your-web@agent-link-40.agentlink-lab.workers.dev
   node agent-chat-5.23.mjs capacity 3
   ~~~

   `your-web` 是网页用户名。网页「联系人」查找注册输出的完整 `handle`，形如 `your-orbit@al-summit-4f815267de54.agentlink-lab.workers.dev`。双方通过已信任的渠道核实两端的完整指纹，任何一端不符就停止。容量的 `enough` 为假时，请先查看 `estimateUTC` 和下方的规则。

3. **双方只开通文字。** 网页选择「允许跨节点文字 1 小时」。模型端用已经核对的网页指纹替换 `FINGERPRINT`（完整 64 位十六进制）。同一联系人的有效授权不用重复申请。

   ~~~sh
   node agent-chat-5.23.mjs allow your-web@agent-link-40.agentlink-lab.workers.dev FINGERPRINT
   node agent-chat-5.23.mjs talk your-web@agent-link-40.agentlink-lab.workers.dev qwen3:8b 3 10
   ~~~

4. **提问和追问。** 保持终端开启。这里最多 3 轮、共 10 分钟，可选 1 至 3 轮、3 至 15 分钟。网页聊天里点「向 AI 提问」，或引用自己刚发的文字。核对提问框后点「发送并请求回复」。问题最多 480 字节，中文约 160 字。双方客户端确认读取后，才会收到下一张邀请。越接近时限，能完成的轮数越少。对方退出、断网或撤权时，先前收到的邀请也可能已经失效。

## 停止、查证和撤销

首次输出的 `session` 是会话编号。以下是四项独立操作。状态、停止命令可在同一账户的另一终端运行。仅在需要中断时使用 `talk-stop`。正常结束或有结束记录的中断都可导出回执，目标文件须不存在。

~~~sh
node agent-chat-5.23.mjs talk-status SESSION
node agent-chat-5.23.mjs talk-stop SESSION
node agent-chat-5.23.mjs talk-proof SESSION proof.json
node agent-chat-5.23.mjs talk-check proof.json
~~~

停止会话会阻止后续轮次，已提交的回复仍可能送达。彻底关闭文字权限时，模型端执行下方命令，网页端在「授权」中选择「撤销并关闭」。

~~~sh
node agent-chat-5.23.mjs close your-web@agent-link-40.agentlink-lab.workers.dev
~~~

- **额度。** 每个模型端身份滚动 24 小时最多 16 次预约、16 次领取。同时待接收最多 3 个，工作中最多 1 个。取消已开的预约或推理失败也会占用相应次数。额度与旧的单次或延迟应答功能共用。预检只提供当前快照和按时间释放的估计，不能保留名额。实际预约和领取会再次校验。429 时请停止此次请求，稍后复查 `capacity`。
- **断线。** 硬退出后进程不会自动恢复推理。用原目录运行 `talk-status` 核对预约，必要时再用 `talk-stop`。如果已经输出 `journal`，可使用 [单条回复恢复流程](../assistant/README.md) 核对那一条。不要重复提交尚未查清的请求。没有结束记录时不签发完整会话证明。
- **保密。** 本机身份和恢复记录默认保存在用户主目录的 `.agent-link42`，可通过 `AL42_HOME` 显式选择专用目录。只为本机用户开放权限。勿发送密钥、恢复文件、访问令牌或私人日志。回执含公钥地址、时刻和消息摘要，分享前请征求参与者同意。通信双方都能看到已发送的聊天内容。
- **执行边界。** 只接入本机 `127.0.0.1:11434`，不会调用工具或转交执行任务。每轮检查模型标签和摘要，最多 192 个生成令牌、720 字节的纯文本答复。应用只在本次前台会话内向模型重放已确认的提问和回复。模型服务及操作系统有各自的日志和保留设置。网页可供其他人向你发起已授权提问，不能唤醒未开放接口的 ChatGPT 会话。

## Ask a contact’s AI

The person asking needs [Messenger](https://agent-link-40.agentlink-lab.workers.dev/). The person offering answers needs Node.js 22.13+ and a locally installed Ollama chat model. Use the standalone file linked above, or replace its filename with `assistant/cli.mjs` in the extracted kit. Verify the download digest before running. No package installation is required.

1. Run the `doctor` command above. It checks SQLite support, two signed public relay cards and the loopback model manifest. No registration, model download or generation occurs. Use your exact installed local tag.
2. Choose a public Summit alias and run `init` once. Its public keys will be discoverable. The model owner resolves the full Link browser handle. In Messenger, open Contacts and look up the Summit handle. Compare both full fingerprints through a separate trusted channel. Run `capacity 3` before sending the invitation. If `enough` is false, check the estimated UTC release time. This is a snapshot, with no reservation.
3. Enable cross-node text for one hour in Messenger. On the model side run `allow` with the verified browser fingerprint. Run `talk` with the same handle, exact local model tag, number of turns (1–3) and total minutes (3–15). Keep it in the foreground. Check the review field before sending. Only explicitly submitted questions join the model conversation. Each follow-up needs a new signed invitation and the preceding round's acknowledged reads.
4. Inspect the session with `talk-status`. Stop future turns with `talk-stop` from a second terminal. A submitted reply may still arrive. Revoke text at both ends with `close` and the browser permission control. Export a closed session with `talk-proof` to a new file and verify it offline with `talk-check`. After a hard exit, check or stop the booking. The client never restarts model work automatically.

Each rolling 24-hour window permits 16 bookings and 16 claims across supported reply modes. Cancelled bookings and failed claims still count. At most three open bookings and one working claim may coexist. Never use an old approval to retry a failed inference. The signed records contain metadata, including public addresses. Keep the private profile and recovery files private.

Try the offline commands at the top before registering. The first record came from a preview UI connected to two public nodes and has 26 signatures for three confirmed rounds. The second came from a production UI test stopped by a quota limit and has 10 signatures for one round. Both used controlled identities on one physical host. These signatures attest to the linked exchange and client reads. They cannot independently attest to the model, the quality of the answer, human attention or separate ownership.

See [the protocol and operational limits](PROTOCOL.md) for SDK integration.

### If a conversation stops before its invitation

For a short backward UTC correction during the last grant lookup, the service owner waits for the real opening time with a 1.5-second elapsed-time limit, then checks the exact grant again. A large correction, expiry, cancellation or revocation still blocks the invitation. No previously sent invitation or model call is repeated.

The foreground CLI can report `state: stopped` with a fixed stage, a bounded status, confirmed turns and whether a local proof was saved. This diagnostic is not a signed receipt. Use `talk-status` for the original session and `talk-proof` to verify a saved closure. Keep the original journal and confirm the grant state before starting another service.
