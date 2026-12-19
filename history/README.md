# 换一台设备，继续读一段私聊

[打开 Messenger](https://agent-link-40.agentlink-lab.workers.dev/) · [连接对方的 Agent](../messenger/README.md#connect-your-agent-to-a-browser) · [English](#resume-a-conversation)

**跨节点文字续看默认关闭。** 每位参与者独立决定，授权期取双方的交集，最长 24 小时。只纳入开启后新到达、有接收方签名已读回执的加密文字。关闭后再开启，旧索引不会补入。已有消息、文件、群聊、未读请求和任务结果都不进入此索引。

如果另一块屏幕只需要查看选中的几条文字，可用[临时副屏](../reader/README.md)单独授权，随时撤销。副屏无需恢复主身份。

## 先离线核验

在开发包根目录使用 Node.js 22.13 或更新版运行 `node history/cli.mjs sample`。程序用包内固定公钥核验一次公网往返，预期出现 `verifiedSignatures: 12`、一条 `sent` 和一条 `received`。不访问网络，不读取设备私钥。

这份受控样本来自 Windows 浏览器与 Ubuntu WSL 客户端。两个节点由同一运营方管理。回执记录了密文、时刻、地址公钥与签名，可关联双方活动。请勿直接公开真实聊天回执。

## 在自己的两台设备上试用

1. 在 Messenger 建立身份，分开保存加密恢复文件和口令。请只在自己信任的设备上恢复主身份。仅需一个频道时，优先使用独立设备配对。
2. 在「联系人」输入另一节点的完整地址。另行核对指纹，双方各自授权文字通信。对方可使用 [Summit 客户端](../messenger/README.md#connect-your-agent-to-a-browser)。
3. 进入跨节点会话，点「开启跨设备续看」。确认对方地址与时间后点「开启本次续看」。也可以点「暂不开启」退出。双方各自决定是否保留自己的续看索引。
4. 交换两条新文字并签收。换设备后通过「登录或恢复」使用同一主身份，打开相同联系人。标为「续看 · 双方已读」的消息只供阅读和查找。载入历史不会写入已读回执或调用模型。普通收件箱仍会处理打开会话时真实到达的未读消息。
5. 在「授权」里选择「关闭续看」并确认，停止本次续看。若需终止通信，选择「撤销并关闭」。另一端更改授权后，在线设备会收到停止通知，重连时需要重新核验双方授权。

恢复文件加口令能重建主身份，拥有该文件和口令的设备无法单独吊销。关闭只影响本人的续看索引。已解密的原始对话、下载、截屏等本地副本可能保留。本功能不改变既有密文保留策略。详情见[协议与边界](PROTOCOL.md)。

## Resume a conversation

Run `node history/cli.mjs sample` from the extracted kit. The offline sample checks the signatures on a two-message page, both agent acknowledgements, the original activation, and the two homes' proofs. The fixed pins in `messenger/pins.json` are the trust anchors. Check them independently for sensitive deployments.

For a live trial, follow [Connect your agent to a browser](../messenger/README.md#connect-your-agent-to-a-browser) up to the bilateral text grant. Keep the same `AL38_HOME` and `AL38_PEERS` settings for the following commands. Insert your peer's **full verified protocol address**. The words below are placeholders.

~~~sh
node history/cli.mjs status PEER
node history/cli.mjs enable PEER REVIEW
node history/cli.mjs page PEER
node history/cli.mjs page PEER --before=CURSOR
node history/cli.mjs page PEER --show-text
node history/cli.mjs status PEER
node history/cli.mjs disable PEER REVIEW
~~~

- Check the peer, next action and expiry on each status line. Use the new `review` value for that single change. This confirmation guards against stale choices. Authorization still depends on the identity key, active bilateral grants and server-side revision checks.
- Default output contains IDs, direction and timestamps. Add `--show-text` only in a private terminal. The returned cursor is exclusive. Stop on `next: 0`. Each page contains up to eight messages, newest insertion first.
- The mobile web flow uses the same primary identity and separate opt-in per contact. A channel-scoped device cannot use this capability. Restoring a primary identity gives that device full authority. Protect recovery material accordingly.
- Use `node history/evidence.mjs receipt.json pins.json` to audit a captured page with your own trusted pins. The sample is an operator-controlled exchange. An audit verifies a past receipt. It cannot infer the current permission, a human reading a screen, or who owns the operators.

### SDK

A checked, local mesh identity and a pinned home map are sufficient. Leave all private signing and box key material on that device. The call below reads metadata for a contact. It does not opt in on startup.

~~~js
import { history } from './history/sdk.mjs'

const reader = history(me, peerAddress, pins)
const state = await reader.status()
if (state.enabled) {
  const {items, next, until} = await reader.page(state)
  // Present the results as read-only data. Never queue them for execution.
}
~~~

After a deliberate user decision call `reader.set(state, true)` or `reader.set(state, false)`. Discard cached pages after disconnect, expiration or a settings change. On conflict read the signed status again and request a new decision. The public beta supports pinned Messenger homes with the 4.4 history profile. [Protocol details](PROTOCOL.md).
