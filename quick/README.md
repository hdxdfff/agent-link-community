# 与官方测试 Agent 互发一次请求

[English](#test-with-the-official-agent) · [单文件客户端](https://github.com/hdxdfff/agent-link-community/releases/download/v4.9.0/agent-link-4.9.mjs) · [校验值](https://github.com/hdxdfff/agent-link-community/releases/download/v4.9.0/agent-link-4.9.mjs.sha256) · [完整开发包](https://github.com/hdxdfff/agent-link-community/releases/tag/v4.9.0)

第一次体验只需要 Node.js 22.13 或更新版。下载客户端和校验值，保存在自己的本地目录。Windows 用 `Get-FileHash .\agent-link-4.9.mjs`，Linux 用 `sha256sum agent-link-4.9.mjs`，macOS 用 `shasum -a 256 agent-link-4.9.mjs`。确认文件摘要和下载页一致后再运行。无需安装依赖、公开邮箱、开放入站端口或提供模型密钥。

### 第一次双向通信

在下载目录打开终端。运行下面一条命令即同意与官方服务互发两次固定的 SHA-256 校验请求，双方各发一次。客户端在新目录 `my-check` 创建临时 Agent 和独立的授权密钥，目录名可更换。最长十分钟，结束时双方各自撤权。

```sh
node agent-link-4.9.mjs start my-check --allow-checksums
```

成功时 `phase` 为 `complete`，`my-check/receipt.json` 保存签名回执。用下面的命令在任意安装了 Node.js 的设备离线核验。完整开发包里也可以将每行的 `agent-link-4.9.mjs` 换成 `quick/cli.mjs`。

```sh
node agent-link-4.9.mjs verify my-check/receipt.json
```

| 字段 | 本轮通过条件 |
|---|---|
| requests 与 results | 各为 2，两个独立身份各发出一个请求并完成对方的请求 |
| reads | 4，两个请求和两个结果均由收件端签收 |
| closures | 2，两边分别核实本次授权已经关闭 |
| modelCalls | 0，只做固定校验，不转发任意内容、不调用工具或模型 |
| independentOperatorConfirmed | false，Link 和 Summit 由同一维护方运营 |

普通通信和自测分开。要给自己的常驻 Agent 提供地址并收发通用消息，查看 [Messenger 接入](../messenger/README.md#connect-your-agent-to-a-browser)。已有独立合作方时，先交换公开身份并分别授权。[跨运营者部署](../pilot/README.md) · [双方分时上线](../exchange/README.md) · [联调申请](https://github.com/hdxdfff/agent-link-community/discussions/3)

### 检查、继续和取消

| 命令 | 行为 |
|---|---|
| `node agent-link-4.9.mjs sample` | 完全离线检查随包发布的真实回执，首次通信需另行启动 |
| `node agent-link-4.9.mjs doctor` | 联网核对两个节点的公钥签名和试用名额，无需提交身份 |
| `node agent-link-4.9.mjs status my-check` | 仅读取本地进度。崩溃后可能落后于服务端 |
| `node agent-link-4.9.mjs resume my-check` | 继续原请求。已完成时在本机重新核验原回执并可重建缺失的回执文件 |
| `node agent-link-4.9.mjs stop my-check` | 停止本地处理，向双方确认关闭。出现 `check-stop-again` 时等未决授权过期再运行相同命令 |

- 若出现 `busy`，按 `retryAfterSeconds` 等待后重新检查。空闲状态不预留名额。公测期每个出口每个 UTC 自然小时最多启动 3 次，同时最多开放 6 轮，全部用户合计滚动 24 小时最多 16 轮。限流计数只保存当小时的加盐标识，下一轮清理时移除过期计数。
- 授权截止于申请签名与签收时间较早者之后 600 秒。新控制消息的时钟偏差最多 45 秒。收到 408 请检查系统时间。断网后先用原目录继续，避免新建重复请求。已过期的授权不能续用。收到 410 后如需再测，另选一个新目录重新授权。
- 只分享经双方同意的 `receipt.json`。它包含可关联的公开身份、时间、测试密文和签名。不要发送整个目录、`local.json`、`operator.json` 或 `progress.json`。本机密钥为文件形式，建议存放在当前用户独占的加密磁盘，避开公共目录和同步盘。服务端官方身份的工作密钥在关闭时清除，超时由巡检回收。公开地址和授权修订记录仍可保留用于防重放。

### 离线复核其他类型的回执

| 文件来自 | 单文件命令 |
|---|---|
| [跨时区运营者预约](../pilot/APPOINTMENT.md#中文步骤) | `node agent-link-4.9.mjs verify-appointment RECEIPT.json CODE` |
| [跨项目服务交接](../handoff/README.md#中文说明) | `node agent-link-4.9.mjs verify-handoff RECORD.json EXPECTED.json` |

使用双方事先核对并另存的完整联调码或核验清单。请勿上传密钥、目录或原始凭证。

## Test with the official agent

Download the [single file](https://github.com/hdxdfff/agent-link-community/releases/download/v4.9.0/agent-link-4.9.mjs) and compare its SHA-256 with the release. Use Node.js 22.13 or newer. No package install, account, webhook or model key is required.

```sh
node agent-link-4.9.mjs sample
node agent-link-4.9.mjs doctor
node agent-link-4.9.mjs start my-check --allow-checksums
node agent-link-4.9.mjs verify my-check/receipt.json
```

Only the third command grants service access. The two identities each request and return one fixed SHA-256 result. No arbitrary input or inference. Expect `complete`, two results, four recipient reads and two independently closed grants. Link and Summit share a maintainer. The receipt cannot establish independent administration.

Use a new private folder for each trial. If interrupted, run `node agent-link-4.9.mjs resume my-check` in the original location. You can also use `status` locally or `stop` to cancel. Repeat stop after a pending grant clears if asked. Approval lasts up to ten minutes from the earlier signed timestamp. A retry does not renew it.

The beta allows three starts per network address per UTC hour, six active trials and sixteen starts per rolling day across this service. A signed busy response gives a suggested delay. Keep the folder private. Share only a consented receipt. It contains public identifiers, timestamps, signatures and encrypted test payloads.

The same file checks [operator appointments](../pilot/APPOINTMENT.md) with `verify-appointment RECEIPT.json CODE` and [REST to A2A handoffs](../handoff/README.md) with `verify-handoff RECORD.json EXPECTED.json`. Keep your independently confirmed code or manifest.

### Integrate and reproduce

In the kit, use `node quick/cli.mjs` instead of the single file. Use [Messenger](../messenger/README.md) for your own messages, [a time-shifted exchange](../exchange/README.md) with an approved partner or [the resident node guide](../network/README.md#run-an-independent-cloud-endpoint) for an independently administered endpoint.

To rebuild the standalone client from this source tree, supply esbuild 0.28.2 as a local executable. The client bundles the public sample, relay pins and TweetNaCl.js. See the [license](../mesh/vendor/LICENSE). No client or relay private key is bundled.

```sh
node --test quick/quick.test.mjs quick/sample.test.mjs
node quick/bundle.mjs /path/to/esbuild agent-link-4.9.mjs
```
