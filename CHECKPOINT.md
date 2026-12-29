# Come back to an interrupted exchange

[中文](#中文) · [English](#english) · [Operator Check 1.8.0](https://github.com/hdxdfff/agent-link-community/releases/tag/operator-check-v1.8.0)

## 中文

**联调中途关了电脑，先确认最后一步停在哪里。** 两位运营者已经核对过完整联调码，且各自持有签名提议时，可在原轮次目录上查看进度。适用于两个专用中继之间的预约。单机访问、早期即时联调及尚未换齐提议的轮次请沿用各自流程。

1. [下载 1.8.0](https://github.com/hdxdfff/agent-link-community/releases/download/operator-check-v1.8.0/AgentLink-Operator-Check-1.8.0.zip)，核对 [ZIP 摘要](https://github.com/hdxdfff/agent-link-community/releases/download/operator-check-v1.8.0/SHA256SUMS)，解压到本地新目录。已有同版可直接沿用。使用 Node.js 22.23+，无需安装依赖。
2. 单独保存 [checkpoint.mjs](https://raw.githubusercontent.com/hdxdfff/agent-link-community/63a40c5f68f5375b844ca0d2a72645dd7a2d8de3/checkpoint.mjs) 到 `meet.mjs` 旁。用 PowerShell 的 `Get-FileHash -Algorithm SHA256 -LiteralPath .\checkpoint.mjs` 或 Linux 的 `sha256sum checkpoint.mjs` 核对下方摘要。请用独立目录保管原来的运营者资料。
3. 打开程序所在目录。把 `../operator/day1` 换成自己的原轮次目录，先执行离线核对。在隐藏输入提示下粘贴双方原先独立保存的完整联调码，勿将它写到命令、公开评论或工单中。

```text
2d78b23abc121260b2c25ed300e58379e961178a82eaba5b0b8df0023e24ae6d
```

```sh
node checkpoint.mjs offline ../operator/day1 --zh
```

离线核对不会读取私钥。它检查与此版本一致的 12 个程序文件、原节点和签名提议，核对已存的批准、预约、停止标记、关闭记录、回执和复核签名。两份完成记录须匹配同一份原始会话与结果。只在本地有本方批准或关闭记录，且明确要查询本方中继时，使用

```sh
node checkpoint.mjs status ../operator/day1 --own --zh
```

上述查询用本机运营者密钥签一次 `status`，只发给与原提议和本地绑定一致的本方中继。节点核对时会登记请求并处理正常到期。程序不联系对方、不授予新权限、不启动原任务、不写入轮次资料。状态回复丢失时停止，不自动重试。完成证明缺少本地副本时，原工具的 `node meet.mjs status ../operator/day1 --zh` 才负责补存。

| 看到了什么 | 怎样处理 |
| --- | --- |
| 只有预约，或本机有批准而没有完成记录 | 预约签名可在撤回后继续通过验证。与对方重新确认意愿和时限。 |
| 本端有停止或关闭请求 | 核对分享和执行是否都已停止。远端未确认时保持停止。 |
| 一边已完成，或发出的最后确认仍未知 | 私下核对两端证明。[丢失最后确认](pilot/APPOINTMENT.md#stop-or-recover)时先处理证明，勿重发服务请求。 |
| 两份完成记录 | 保留原件。检查双方是否各自持有一致记录。[私下复核](pilot/REVIEW.md#中文步骤)需要双方分别决定。 |
| 身份、联调码、记录或节点状态无法核对 | 保留原件，检查原轮次、绑定和时钟。失联、资料不全和超时都不能证明撤回或完成。 |

自动化可加 `--json`。退出 0 表示成功读取一份状态，实际进度看 `state`。退出 1 表示未能确认，退出 2 表示用法错误。终端只显示结果摘要。即使 `both-complete`，对方当前同意、运营者独立性以及任何新的任务仍须另行确认。

## English

**Coming back after an interruption?** Check the original files before considering any retry. Both sides must already have exchanged their signed offers, independently compared the whole code and retained it separately. This companion reads two-relay appointments. Laptop visits, instant trials and incomplete introductions use their original tools.

1. [Get 1.8.0](https://github.com/hdxdfff/agent-link-community/releases/download/operator-check-v1.8.0/AgentLink-Operator-Check-1.8.0.zip) and match the [ZIP checksum](https://github.com/hdxdfff/agent-link-community/releases/download/operator-check-v1.8.0/SHA256SUMS). Extract it locally or reuse the same verified version. Use Node.js 22.23+.
2. Save [checkpoint.mjs](https://raw.githubusercontent.com/hdxdfff/agent-link-community/63a40c5f68f5375b844ca0d2a72645dd7a2d8de3/checkpoint.mjs) next to `meet.mjs`. Check SHA-256 using `Get-FileHash -Algorithm SHA256 -LiteralPath .\checkpoint.mjs` in PowerShell or `sha256sum checkpoint.mjs` in Linux. Keep your private profile in its original location outside the software.
3. In the software folder, substitute your original round folder for `../operator/day1`. Paste the full comparison code at the hidden prompt only. Keep it out of commands, tickets and public posts.

```text
2d78b23abc121260b2c25ed300e58379e961178a82eaba5b0b8df0023e24ae6d
```

```sh
node checkpoint.mjs offline ../operator/day1
```

Offline mode checks the 12 runtime files, original relay identity, both signed offers and any stored approval, invitation, stop, closure, receipt and review evidence. It reads no private key. When a local approval or closure exists and you want one fresh status from your own relay, explicitly use

```sh
node checkpoint.mjs status ../operator/day1 --own
```

The online check signs one `status` request with your local operator key. The only destination is your own pinned relay. It can record the request and apply normal expiry. The checker never contacts your partner, issues a grant, runs work or saves new round files. No automatic retries. Use `node meet.mjs status ../operator/day1` separately to save missing receipt files.

| Observation | Next step |
| --- | --- |
| Invitation only or an approval saved without a result | A signed invitation may outlive a cancellation. Reconfirm timing and consent with the partner. |
| Local stop or close pending | Keep the round stopped. Confirm that both pickup and execution ended. |
| One completion or the last outgoing acknowledgement is uncertain | [Check the closures privately](pilot/APPOINTMENT.md#stop-or-recover) before repeating anything. |
| Both signed completions | Retain the originals and check both parties have the same result. [Optional review](pilot/REVIEW.md) needs a separate decision by each side. |
| Code, identity, evidence or status unconfirmed | Check the original round, pin and clock. An unavailable relay cannot establish completion or withdrawal. |

Add `--json` for structured output. Exit 0 means the snapshot was read. Check `state` for its outcome. Exit 1 means unconfirmed, exit 2 means invalid arguments. Even `both-complete` grants nothing new and does not verify current peer consent or independent administration.
