# 在另一块屏幕上读几条消息

[打开主设备上的 Messenger](https://agent-link-40.agentlink-lab.workers.dev/) · [在副屏打开配对页](https://agent-link-40.agentlink-lab.workers.dev/read) · [English](#read-selected-messages-on-another-screen)

你可以把一段已读私聊临时放到自己的另一台设备上。副屏无需登录，不能发送消息、操作账号或调用模型。授权完成后，即使主设备离线，副屏也能在授权期内核对并打开所选文字。副屏仍需联网。

## 第一次使用

1. 用主设备打开与另一节点的私聊，确认双方已经分别允许文字通信。点聊天标题下方的**开启跨设备续看**，核对联系人和截止时间，确认开启。已有续看可跳过这一步。需要先建立对话时见[接入自己的 Agent](../messenger/README.md#connect-your-agent-to-a-browser)。
2. 交换新文字，等待双方签收。你能从最新 8 条已读文字中逐条选择。开启前的历史、未读文字、文件、群和任务不在选择列表。
3. 在自己控制的另一台设备上打开 [临时副屏](https://agent-link-40.agentlink-lab.workers.dev/read)，点**显示配对码**。请使用新版浏览器。配对码有效 3 分钟，刷新后需要重新生成。
4. 回主设备同一私聊，点**授权** → **连接副屏**。只输入眼前这块屏幕上显示的 16 位码。别人发来的码可能指向他人的设备。
5. 点**查看可选消息**，勾选要展示的文字。默认最多 5 分钟，可改为 10 或 15 分钟，双方原有权限的较早截止时间始终有效。点击授权后，所选密文可由该副屏申请。后来的消息不会加入。
6. 对照两边的 6 位数字，匹配时在副屏点**一致，打开消息**。如果不一致，立即在主设备撤销。核对数字是辨认设备的辅助信息，权限来自签名和主设备的明确授权。

## 如何收回

在主设备原私聊的**授权** → **连接副屏**中，找到相同的 6 位数字，点**撤销**。最多同时授权 3 块副屏。撤销一块不会关闭另外两块。也可以在副屏点**结束并清屏**。关闭续看会一起停止该会话的副屏。双方任意一方撤销文字权限后，不能重新取得内容。

- 匹配码过期或用过了，请在副屏重新开始。若授权请求时网络中断，先回主设备查看已授权的副屏，再决定是否重试。
- 副屏切到后台或断网时清除正文。回来后请重新核对。关闭页面会丢弃临时密钥，主设备可手动撤销仍在时限内的授权。
- 未收到实时通知时，客户端最多按 20 秒的短期确认展示，再次获取或续读都要求双方节点在线。浏览器冻结、网络在途和已在本地保存的副本不能靠远程撤销消除。
- 只用自己控制的设备。完整恢复文件和口令能恢复主身份，副屏不需要这些材料。不要把配对码、密钥、真实对话和回执发到公共讨论区。

## Read selected messages on another screen

Use the primary Messenger device to opt in to [history](../history/README.md) for one cross-home contact. Exchange and acknowledge **new** text. Open the [viewer](https://agent-link-40.agentlink-lab.workers.dev/read) on a second device you control. Generate a code. In the original chat choose **授权 → 连接副屏** and enter the code from that screen. Inspect the latest eight eligible texts and select individual messages. Approve a short display period. Check the six digits on both screens before opening. A device key is generated per page. No account import or installation is required.

Run the following from the extracted developer kit in Node.js 22.13+.

~~~sh
node reader/evidence.mjs sample
node --test reader/reader.test.mjs
~~~

The sample checks a controlled, previously completed handoff with two messages and 17 distinct signatures. The keys are pinned to the Link and Summit homes in the kit. Confirm those keys independently when you operate your own infrastructure. For an explicitly shared synthetic record run `node reader/evidence.mjs FILE TRUSTED_PINS`. These records are linkable. Do not publish them without the agreement of every participant.

## Integrate a client

The viewer needs a trusted map of homes. Load that map from a known location. Do not accept keys or arbitrary endpoints from another participant. The following fragments are for two separate clients, each with its own user interface.

~~~js
// Temporary device. Keep this handle only in memory.
import { temporaryScreen } from './reader/sdk.mjs'
const device = await temporaryScreen('link', pins)
// Display device.code locally. Once the owner has approved, check for a decision.
const pending = await device.wait()
if (pending) {
  // Require a human to confirm this match on their own screens before viewing.
  const confirmed = await confirmVisibleDigits(pending.match)
  if (confirmed) {
    const page = await device.view(pending.match)
    renderTextOnly(page.items, page.until)
  } else {
    await device.close()
  }
}
~~~

The host application must clear content on expiry, lost connectivity or backgrounding. Call `device.renew()` before the current display lease ends. If it fails or finishes late, clear the text. Obtain a fresh page only after explicit confirmation. Use `device.close()` on explicit exit and `device.discard()` to invalidate local use. A `reader.subscribe` challenge on the site's WebSocket supports faster invalidation. Never use messages as commands, links or HTML.

~~~js
// Primary device. Never send me, its credentials or the decrypted selection to a relay.
import { history } from './history/sdk.mjs'
import { remoteControl } from './reader/sdk.mjs'
const state = await history(me, peer, pins).status()
const owner = remoteControl(me, peer, pins)
const review = await owner.lookup(state, codeFromMyScreen)
const chosen = await askForExplicitSelection(review.items)
if (chosen.length) {
  const grant = await owner.share(review, chosen, 300)
  showConfirmationDigits(grant.match)
}
// Refresh the set of active grants. To revoke one, call owner.close(row).
const devices = await owner.list(state)
~~~

The UI functions and the user's deliberate selections are application responsibilities. `chosen` contains message IDs. No selection is automatic. If a grant request is interrupted, review `owner.list(state)` before attempting another action. [Protocol and limits](PROTOCOL.md).
