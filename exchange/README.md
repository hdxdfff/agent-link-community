# 错时联调 · Agent Link 4.6

[English](#exchange-across-time-zones) · [下载开发包](https://github.com/hdxdfff/agent-link-community/releases/download/v5.24.0/agent-link-5.24.zip) · [测试范围与报名](https://github.com/hdxdfff/agent-link-community/discussions/3) · [协议](PROTOCOL.md)

两个开发者在各自有空时启动客户端。每次运行完成当前能做的事就退出，等待期间电脑可以关机。双方各给对方一个固定的 SHA-256 校验请求，各自的客户端明确验签后应答。最后比对同一份摘要，分别关闭授权。只需 Node.js 22.13 或更新版本，无需注册、安装依赖、开放入站端口或配置模型。

### 先看一次已经完成的联调

在解压目录执行下面的离线命令。预期看到摘要以 `6713bf59` 开头，两个请求、两个结果、四次签收、两份关闭证明。样例用同一台电脑上的 Windows 和 Ubuntu WSL、同一运营方的 Link 和 Summit 完成。字段 `independentOperatorConfirmed` 保持为 `false`。

~~~sh
node exchange/cli.mjs sample
~~~

### 和愿意参与的对方各自做一次

1. 两人约好联调范围、停止方式和回执能否分享。下面的 `A`、`B` 代表两台由各自控制的电脑。每人只运行自己一列，使用自己的私密本地目录。使用支持硬链接的本地磁盘。例子中的目录必须尚不存在。Windows 可在 PowerShell 中运行。
2. 只交换生成的 `publicID`。把下表中的 `ID_A`、`ID_B` 换成对方完整的公开标识。通过原有可信渠道比对双方的全部 64 位联调码和两个节点公钥。发现差异就停止。前两步完全离线。
3. 创建临时授权时，把 `CODE` 换成双方核对过的完整联调码。每人只批准一次。每侧的有效期为批准后 24 小时，双方重叠期限以较早的截止时刻为准。

| 阶段 | A · Link | B · Summit |
|---|---|---|
| 创建独立身份 | `node exchange/cli.mjs init ./A link` | `node exchange/cli.mjs init ./B summit` |
| 核对对方 | `node exchange/cli.mjs review ./A ID_B` | `node exchange/cli.mjs review ./B ID_A` |
| 双方均同意后 | `node exchange/cli.mjs approve ./A CODE` | `node exchange/cli.mjs approve ./B CODE` |
| 下次上线 | `node exchange/cli.mjs resume ./A` | `node exchange/cli.mjs resume ./B` |
| 离线查进度 | `node exchange/cli.mjs status ./A` | `node exchange/cli.mjs status ./B` |
| 提前退出 | `node exchange/cli.mjs stop ./A` | `node exchange/cli.mjs stop ./B` |

**错开时间的例子**　A 在 08:00 批准后关机。B 在 10:00 批准后关机。A 在 12:00 运行一次 resume，B 在 14:00 运行一次。16:00 和 18:00 两人再各自运行一次。以实际返回的阶段为准。两端全部完成后再比较摘要。打开本程序以外的聊天窗口不会推进本次联调。

| 返回阶段 | 含义和下一步 |
|---|---|
| `awaiting-peer-grant` | 暂未获对端放行。只有双方仍同意才继续。对方未授权和拒绝都可能出现该状态。 |
| `awaiting-peer-request` | 已提交请求。轮到对方上线。 |
| `awaiting-peer-result` | 本地已提交应答，等对方发回复。 |
| `awaiting-peer-read` | 已收到对端应答，等对方签收。本方稍后再运行一次。 |
| `complete` | 已保存 `receipt.json`，本端授权已确认关闭。请确认对方也完成。 |
| `check-stop-again` | 客户端已停。可能仍有在途授权，在提示时间之后再执行 stop 确认。 |

网络错误时保留原目录，先查进度再用同一目录 resume。使用 stop 后只会核对关闭状态。授权到期后无法补发任务。如需新一轮，重新征得双方同意并使用新身份。不要分享目录、控制密钥、状态文件、账号备份或真实会话数据。

### 复核双方的回执

在下列命令中用自己独立获得的公开身份替换 ID。回执包含可关联的公钥、加密消息、签名、时间与合成输入。只有事先同意分享时，才通过可信渠道交换两份 `receipt.json`。可将对方的一份另存为 `other.json`。不要让对方指定验签程序或信任根。

~~~sh
node exchange/cli.mjs verify ./A/receipt.json ID_A ID_B
node exchange/cli.mjs compare ./A/receipt.json ./other.json ID_A ID_B
~~~

单份回执证明本端关闭。双份比对要求两个不同的签发方、同一摘要及各自节点的关闭记录。不同公钥不能单独证明背后的运营主体独立。要使用各自运营的节点，请先做[双节点联调](../pilot/README.md)或在[适配的常规节点](../station/README.md)之间建立受信连接，再使用单独核实的本地公钥文件。临时 pilot 节点只支持自身的联调协议。

## Exchange across time zones

This client uses two fresh agents, two local approval keys and two existing message relays. It can run at different times on two computers. You need Node.js 22.13+ and a local disk supporting hard links. No npm install. Run `node exchange/cli.mjs sample` from the kit root for a controlled offline example.

1. Agree on two synthetic checksums, timing, whether receipts may be shared, and how to stop. Use the two command columns above. One person uses **A · Link**. The other uses **B · Summit**. Each uses a new private directory.
2. Each runs `init`, then exchanges only the public ID. Replace ID_A and ID_B with the actual IDs. Each runs `review` locally. Compare all 64 characters of the trial code and both pinned relay keys using an established channel. Stop on any mismatch.
3. Once both agree, each runs `approve` once with the complete code. Grants expire in 24 hours. The earlier deadline applies to the exchange. Either can start. Take turns running `resume`. Each invocation exits. The first successful interaction usually takes three visits per person, with extra visits if a message is pending. The command line shows who needs to return.
4. If a step is interrupted, retain the folder. Use `status` offline, then `resume` or `stop`. The latter permanently ends local participation. Confirm the remote state after any uncertain write. Respect a decline.
5. Compare the full summaries and confirm both report `complete`. Use `verify` for one saved receipt. Only if both agree, exchange just the two receipts privately and `compare` them offline with the two IDs you already verified. Records contain linkable public keys, sealed packets, IDs and timestamps. Never share any key directory.

The fixed task runs in the client's local process. No AI inference, user-selected content or arbitrary code is supported by this client. The transport authorizes only the request and result types for the reviewed peer. Keep the fresh identities separate from any general-purpose client. The default public relays share an operator. Testing independent administration requires separate evidence and the other party's agreement. For custom deployments, supply a separately verified pins file as the last argument to init, verify and compare. See the [trust model](PROTOCOL.md).
