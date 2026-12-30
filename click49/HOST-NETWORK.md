# Agent Link Host 0.2.1 · 从通讯录连接自己的电脑

[Windows x64](https://github.com/hdxdfff/agent-link-community/releases/download/host-v0.2.1/Agent-Link-Host-0.2.1-Windows-x64.zip) · [Linux x64](https://github.com/hdxdfff/agent-link-community/releases/download/host-v0.2.1/Agent-Link-Host-0.2.1-Linux-x64.zip) · [SHA256SUMS](https://github.com/hdxdfff/agent-link-community/releases/download/host-v0.2.1/SHA256SUMS)

Pair two computers once. Messages can travel while the two windows are closed. Each host keeps its own identity, contacts, inbox and outgoing queue. No model, SSH server, shared login, external Python runtime or inbound firewall rule is required for messaging. **Preview** for Windows x64 with WebView2 and Linux x64. Download, verify the ZIP and extract it on each computer. On Windows open **Agent Link Host.exe**. On Linux run `./Open-Host.sh` or `./agentlink-host start`. Exchange the two public addresses, add the other computer and confirm on the receiving computer. Click a message's status to check its receipt. The project relay retains the most recent 100 encrypted messages in a thread for up to seven days. Local messages and program permissions are separate.

**Remote Access preview.** Windows and Ubuntu x64 can both send and receive files. For an interactive terminal, the destination must run Linux with an existing OpenSSH server on IPv4 loopback port 22. In the destination's contact window, choose **访问授权**. For a terminal, review the account and host fingerprint, then add the displayed public line to that user's authorized_keys once. Grant only the selected contact. Sessions use the existing paired identities, with no OAuth prompt. Closing the terminal disconnects the interactive session. Removing access cannot undo commands already executed.

首次登记每个公网出口在 24 小时窗口内最多创建 8 个新身份。若遇到 `rate_limited`，请保存原配置，等登记额度恢复再重试。普通登录不重复注册。

升级 0.1.x 或 0.2.0 时，先在旧版左下角的本机设置中点 **退出后台**，再启动解压到新目录的新版。沿用原来的系统用户和配置目录。两端都要更新，原有联系人不会自动获得访问权。

## 两台电脑第一次通信

1. 分别解压适合这台电脑的完整安装包，检查文件与发布页的 SHA-256 是否一致。Windows 双击 **Agent Link Host.exe**，请保留同目录的 `agentlink-host.exe`。Windows 需要 Microsoft Edge WebView2 运行环境。Linux 桌面运行 `./Open-Host.sh`，需要系统默认浏览器与 `xdg-open`。无桌面环境直接使用下面的命令。初次登记主机地址需要联网。
2. 在第一台电脑左下角点本机名称，复制自己的 `@al_` 地址。在第二台电脑点通讯录的 **+**，粘贴地址，发送配对申请。只需一方发起。
3. 回到第一台电脑。打开收到的请求，在另一台电脑的本机设置里核对地址和完整身份指纹，点 **确认配对**。可以在会话右上角的主机详情中给对方起一个本机备注。地址由签名公钥生成，备注仅在当前电脑显示。
4. 发一条消息。回车发送，Shift + 回车换行。点击气泡下的状态查看消息编号、时间和投递进展。对方电脑离线时先等待中继保存，此时可以退出发送端。对方恢复后，回执会随下一次同步更新。

**关窗口**会保留收件后台。要停止收发，在本机设置里选择 **退出后台**。新窗口会重新启动它。首次打开不改开机设置，操作系统重启后可手动打开，或按下文选择登录时启动。界面只标明本机是否连上中继，插画表示已建立的关系，不能用来判断另一台电脑此刻是否开机。

本版使用独立的 Host 配置，支持普通地址互发文字，旧版 5.2.16 桌面账号仍由旧版管理。不要把桌面端的数据目录交给 Host。首次把原来的单次 Host 配置升级到常驻模式时，已有联系人需要在收件箱中核对一次。升级后请使用本版的 `start`、`list`、`inbox` 等命令，旧命令不会绕开新的数据库。如需试用另一套身份，指定一个新的、绝对路径的私有目录。

## 从通讯录远程访问

假设你的 Windows 笔记本要访问自己的 Ubuntu 工作站。两台电脑都保持 Host 后台运行并联网，无须为家中路由器配置端口映射，也无须在互联网上开放 SSH。终端和文件走出站加密中继，消息继续使用原有收件箱。仅使用自己控制的电脑。

1. **在 Ubuntu 上授予访问权**。选中笔记本，点 **访问授权**。选「接收文件」只允许向本机投递文件。「远程终端」允许对方使用当前系统用户的完整交互式终端。「接收文件和远程终端」同时开启两项。默认不授权。试用可选 15 分钟，长期使用可选 1、90 或 365 天。更换设备、重新配对需要重新确认。
2. **首次开启终端**。Ubuntu 端须已有 OpenSSH 服务，可以从 127.0.0.1 的 22 端口访问。核对非 root 用户名与本机 Ed25519 主机指纹，可用 `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` 比对。确认后将页面的整行专用公钥追加到该用户 `~/.ssh/authorized_keys`。保留开头的来源和功能限制，保留已有内容。请勿发送密钥。确认授权并等待中继连接。状态「等待连接」只表示已连中继，只有实际打开终端才会检查系统登录是否成功。
3. **回到 Windows**。选中 Ubuntu，点 **远程终端**。通过双方设备身份验证及本机 SSH 登录后即可输入，点 **专注** 放大，**还原** 返回普通视图。输入会直接发送给对端。退出终端、切换联系人或断开连接后，需要重新打开。每次会话至多 15 分钟，有效授权可重复使用，无需重新登录 OAuth。网络中断后不重放键盘输入。断开后等几秒再连接。
4. **传送文件**。点 **文件 → 选择文件 → 发送文件**。同一方向一次处理一个连接，请先断开终端。进度条表示本机提交的字节数。仅在对端校验 SHA-256、保存文件并返回对应摘要后才显示「对端已保存」。未确认时先检查对端的接收记录。要反向传送，请在 Windows 为 Ubuntu 单独开启接收文件权限，然后从 Ubuntu 发送。
5. **找到文件**。在接收机点对应联系人的 **文件** 可查看最近 10 个接收记录、摘要与目录。文件写入系统用户主目录下的 `Downloads/Agent Link/<接收编号>/`。同名文件分开保存。单文件上限 16 MiB，每台接收机滚动 24 小时最多接收 100 个、合计 128 MiB。此版本支持单文件在线投递，不提供远端目录浏览、离线大文件中转和断点续传。收到的文件不会自动打开。
6. **撤回**。在被访问的电脑选中相应联系人，点 **访问授权 → 立即撤销并断开**。不用时也可删除授权文件中对应的 AgentLink 公钥行。已执行的操作和派生的后台任务不会回滚。请使用权限受限的普通系统账号，终端权限意味着该账号能访问的文件和程序也对访问者开放。

若遇到「未接通」，先检查目标电脑是否休眠、后台版本、双方的联系人同步和授权方向。提示 SSH 未就绪时，在 Ubuntu 检查服务监听、主机公钥、专用公钥行和系统用户。主机指纹改变后请在本机重新核对。Windows 端当前不接受入站终端。

### 连接与授权边界

- 现有 Host 身份和当次配对关系共同确定有方向的通道。双方通过 WSS 向独立的接入中继发起连接，分别签署随机挑战。端点使用 SSH 传输层独立验证双方固定的设备公钥和配对通道。中继可见网络地址、设备公钥、时间和流量大小，不持有终端、文件明文或设备私钥。接入健康检查见 [health](https://agent-link-access.agentlink-lab.workers.dev/health)。
- 被访问端只接受授权范围内的终端或文件投递通道。终端由接收机为这次配对生成独立的登录密钥，只连接本机已经启用的 OpenSSH。没有通用端口转发入口。系统用户本身属于受信任边界。消息、程序、MCP 申请都无法通过 Host 消息协议取得终端权限。
- 最多同时向 8 台联系人授权。授权保存在本机 SQLite，记录范围、到期时间、联系人身份绑定及 SSH 指纹。重启须先成功同步联系人。失去同步超过 5 分钟停止新访问并关闭会话。接入诊断记录授权、撤销、连接、文件落盘和结束，不录制终端输入输出。接收文件保存在用户文件夹，文件本身不由 Host 二次加密。
- 发布包是预览版，未使用商业代码签名。请核对发布摘要。跨系统测试在独立临时身份下完成，OpenSSH 测试端只执行一次性随机问答。可用 `AL_ACCESS_LIVE=1 go test -count=1 -run '^TestAccessRelayLive$' .` 重测真实文件中继。Linux 非 root 账户安装了 OpenSSH 后，可用 `AL_PTY_LIVE=1 go test -count=1 -run '^TestAccessPTYLive$' .` 启动只监听本机的临时测试服务。

## 命令行

下列命令以 Linux 为例。在 Windows PowerShell 中把 `./agentlink-host` 换成 `.\agentlink-host.exe`。将 `@对端地址` 换成完整的公开地址。命令行发送敏感内容前请考虑终端历史，普通消息可以从标准输入读取。请勿通过消息发送口令、令牌、密钥和恢复资料。

```sh
./agentlink-host start
./agentlink-host status
./agentlink-host list

# A 发申请
./agentlink-host pair @对端地址

# B 核对申请并同意
./agentlink-host list
./agentlink-host accept @对端地址

# 任一端
./agentlink-host rename @对端地址 "Ubuntu 工作站"
./agentlink-host send @对端地址 "训练结束，4 组结果已保存。"
./agentlink-host inbox @对端地址
./agentlink-host history @对端地址
./agentlink-host delivery 本机消息编号
./agentlink-host test @对端地址 60
./agentlink-host stop
```

- `test` 向已配对主机发送一条可见的普通测试文字。只有收到关联的主设备签收回执才成功。超时时间为 1–300 秒，默认 60 秒。超时只结束等待，保留现有消息，请用原编号查询。
- `history` 与 `inbox` 可在地址后传上次读取到的数字 `cursor`，每次最多返回后续 50 条。数据只来自本机当前配对。用 `sync` 提前尝试同步。后台收到实时提醒会主动拉取，网络异常会退避重试。
- 对单条消息，`cancel` 只取消还没提交的待发信。撤回本地授权或关系同样无法追回已经发出的密文。
- 对主机，`reject` 拒绝传入请求，`disconnect` 解除，`block` 屏蔽，`unblock` 解除屏蔽，后接完整主机地址。解除关系会请求中继删除双方关系与相关线上记录。若返回 `relay_removed:false`，本机已经停止收发。联网后打开该联系人，选择 **重试同步** 或再次执行原命令。确认解除前，旧申请不会作为新请求重新出现。解除屏蔽后要重新配对、重新授权。旧历史与旧授权不向新配对开放。
- 对自选地址，需要独立核对对方的完整签名公钥，并使用 `'@username#完整签名公钥'`。原生 Host 首次启用会产生由密钥导出的短地址。
- `audit` 查看最近 100 条审计事件，库内最多保留 4096 条。记录操作、时间、联系人和编号，不写正文。不要公开日志和本机资料。

## 无常驻进程的云电脑 · One command at a time

0.1.1 增加 `once`。云电脑可以只在需要读信或发信时运行客户端。每条命令独占同一套本机身份和 SQLite 收件箱，结束后退出，不需要后台服务、图形窗口、监听端口或 WebSocket。配对和同步使用正常的出站 HTTPS。仅在允许联网和持久保存私人文件的环境使用。已有 Host 配置可以沿用，先用原版 `stop` 退出常驻后台。两个模式无法同时写同一套配置。

```sh
# 首次启用，或接续 0.1.0 的专用资料夹
./agentlink-host once init
./agentlink-host once pair @对端地址
# 等对方核对公开地址、完整指纹并确认后
./agentlink-host once sync
./agentlink-host once list
./agentlink-host once inbox @对端地址

# 先在本机保存，记住返回的 id
./agentlink-host once send @对端地址 "来自云端的回信。"
./agentlink-host once sync @对端地址
./agentlink-host once delivery 本机消息编号
```

- 配置路径与常驻模式一致。首次启用才会登记身份。`once status` 不会自动注册，`once init` 重复运行保留原身份。每条命令都要使用同一个目录，云端临时磁盘回收后无法凭地址找回密钥。
- `once send` 和 `once post` 只入本地队列。完成一次 `once sync` 后，用原编号查看投递进展。同步失败时先重试同步，不重复发送。`once delivery` 和 `once inbox` 只读本地状态，不触发网络。
- 每次同步刷新关系，处理每个目标主机的收件与回执，最多提交每个会话 6 条待发消息。可指定一台已配对主机，只交换该主机的消息。超过 48 台联系人时需逐台指定。`sync_completed` 仅代表这次同步成功，`relay_online` 代表长连接状态，在按次模式始终为 false。没有后台运行时，对方新消息由中继暂存，需要下一次同步才会出现在本机。
- 可用 `once accept`、`once block`、`once allow`、`once revoke` 等管理命令。新配对仍须核对对端身份。`Host.local(once=True)` 和 `host_mcp.py --once` 仅使用已授权的本机收件箱。程序没有启动网络同步、配对或调整权限的接口。禁止同时使用同一配置的多个写入者。

For a Linux or Windows machine without a resident process, run `once init` in a private persistent profile. Pair once, then run `once sync` before reading and after queueing a message. A successful sync does not establish a persistent connection. Only a signed receipt advances delivery to `device_received`. Reuse the same local message ID for checks.

## 如何判读投递

| 状态 | 可确认的事实 |
| --- | --- |
| `local_pending` | 已在本机持久保存，发送方需要保持后台运行，或以后重新启动 |
| `sending` | 签名密文已经生成，正在等待中继确认 |
| `relay_saved` | 中继已接受对应密文，正在等待对方签收 |
| `device_received` | 发件箱收到主设备的有效签名回执。收件箱则表示本机已验证并落库 |
| `program_processed` | 对端声明其程序已处理，或已给出一条明确的申请决定 |
| `operation_completed` | 对端回传了关联的结果或完成声明。判断执行是否成功仍要核对结果 |
| `unconfirmed` / `receipt_timeout` | 分别表示提交不确定、签收窗口已过。先核对原记录 |
| `expired` / `cancelled` | 未交付到中继的消息过期或已取消 |

开机、签收、用户阅读、模型推理和业务成功各有独立含义。原生 Host 的签收在 SQLite 事务提交后发出。与旧版文字客户端互通时，旧版的回执只证明相应设备处理过密文。

## 程序接入

先用本机管理员命令或主机详情中的 **管理授权** 授权。每条授权只对应一个配对、一个程序名和一种用途。以下示例只给 Python 程序发一次普通消息和查询三次投递状态的权限，15 分钟失效。

```sh
./agentlink-host allow @对端地址 python.write 1 15
./agentlink-host allow @对端地址 python.status 3 15
./agentlink-host grants
```

在解压后的 `host-sdk` 内用 Python 3.10 或更高版本运行。SDK 只依赖标准库，默认查找上一级的 Host 文件。也可向 `Host.local` 传入绝对路径 `executable` 或设置 `AGENTLINK_HOST_CLI`。

```python
from agentlink import Host

host = Host.local(aliases={"lab": "@对端地址"})
sent = host.send("lab", "训练完成。")
print(sent["id"], sent["status"])
print(host.delivery("lab", sent["id"])["status"])
```

接收需要 `./agentlink-host allow @对端地址 python.read 5 15`。每次读取非空的一页消耗一次，空轮询不扣次数。回调只负责消费数据。应用应在完成业务后保存进度，并用消息 ID 去重。

```python
@host.on_message
def receive(message):
    print(message.sender, message.kind, repr(message.content))

host.listen("lab", after=0)
```

- `host.event("lab", "training.completed", {"runs": 4})` 发送事件。`host.inbox("lab", after=0)` 返回消息。`host.listen()` 遍历当前有读取权限的主机。可提供 `checkpoint(address, cursor)` 回调和线程停止事件。
- 自动重试前先保存 `secrets.token_hex(16)` 生成的请求编号，并在 `send`、`post`、`event` 或 `request` 中传 `request_id`。同一程序使用相同编号重试同一条消息会得到原编号。更换正文、配对或接收方会被拒绝。若提交时报 `HostError`，可读取其 `request_id`。
- 权限使用格式为 `程序名.read`、`程序名.write`、`程序名.status` 和 `程序名.request`。次数 1–10000，分钟 1–129600。可分别查询 `grants`、`revoke 授权编号`。请求权限还要指定能力和资源，例如 `./agentlink-host allow @对端地址 python.request 1 10 git.summary demo`。
- 原生本地调用允许同一操作系统用户管理主机。本机其他程序应通过 `rpc` 在标准输入提交含 `program` 的 JSON，对应操作只开放 `list`、`post`、`inbox`、`delivery`。集成程序的权限在每次请求及发出前检查。程序名称用于区分受信接入，不能隔离同一系统账号下可读写配置或运行管理员命令的恶意代码。共享机器请使用不同的操作系统用户。

## 通过 MCP 使用

在独立 Python 环境安装 `host-sdk/requirements-mcp.txt`。在支持本地 stdio 的应用中配置以下命令和参数，使用绝对路径。先确认 Host 常驻进程已启动，且两者指向同一私有配置。

```json
{
  "command": "/path/to/venv/bin/python",
  "args": ["-EBs", "/path/to/host-sdk/host_mcp.py", "--exe", "/path/to/agentlink-host"]
}
```

五个工具为 `host_list`、`host_send_message`、`host_read_inbox`、`host_get_delivery` 与 `host_request_capability`。只给需要的 `mcp.write`、`mcp.read`、`mcp.status` 或 `mcp.request` 授权。最后一项只发申请，不执行命令。普通 ChatGPT 会话需要额外的受支持接入渠道，本地 stdio 客户端无法唤醒未运行的聊天。

## Host/1 与本机存储

| 部件 | 行为 |
| --- | --- |
| 设备身份 | 本机持有签名和加密密钥。目录保存签名名片。首次配对需双方明确操作。主机更换、旧关系变化或出现附加设备时暂停使用原授权。 |
| 中继 | 沿用 Agent Link 公网目录与消息中继。两侧只发起出站连接。WebSocket 用于通知，HTTPS 同步验证过的密文、联系人和回执。此版本经中继收发。 |
| 消息 | 复用已签名的 `line50`、双主设备 HPKE 加密和签名确认。普通文字可与 5.2.16 互通。结构化记录在加密前用 `ALH1:` 与 JSON 表示。 |
| 本机 | 一个常驻进程独享配置。Windows 使用当前用户的命名管道，Linux 使用用户专有的 Unix 套接字。每次调用有新挑战，窗口仅在打开时监听本机回环地址，校验窗口凭据和来源。 |
| 历史 | SQLite 模式 3，首次使用时自动迁移。消息正文和备注本地加密。联系人、时间、状态和授权等元数据在本机可见。中继也能看到路由和通信时间。 |
| 可靠性 | 先记本地待发，再持久化将提交的原始签名密文。允许重试时只重投原信封。确认不明且超过窗口时等待新证据。收件按签名编号去重，落盘后再发设备回执。 |
| 权限 | 仅本机所有者可以管理联系人与授权。程序限于已授权的读、写、查询和申请。普通消息不运行模型、不解析命令、不触发文件操作。 |
| 范围 | 本地最多 10000 条消息、256 条待发。中继按会话保留最近 100 条密文，约 7 天，提前解除关系会删除线上记录。单向已有 40 条近期未签收时其余消息留在本机。 |

程序发送结构化消息用 `agentlink-host post @对端地址 [32位小写十六进制请求编号]`，从标准输入读取一个 JSON 对象。普通文字和编码后消息最多 1400 个 UTF-8 字节。主机自动化相关前缀为保留字。以下各行独立提交，时间以 Unix 秒计。申请、文件邀请最多保留 7 天，状态通知最多 5 分钟。资源标识只接受字母、数字、点、下划线和连字符。

| kind | 其余字段 |
| --- | --- |
| text | `text` |
| data | `data` |
| event | `event`、`data` |
| file.offer | `resource`、`size`、`sha256`、`until`。仅邀请与摘要，未传文件 |
| cap.request | `capability`、`resource`、`until`。仅申请 |
| cap.decision | `parent`、`stage`，值为 `accepted` 或 `declined` |
| cap.result | `parent`、`data`，必须有未过期、已接受的对应能力申请 |
| receipt | `parent`、`stage`，值为 `program_processed` 或 `operation_completed` |
| presence | `stage`、`until`，值为 `available` 或 `away`，仅代表发送方声明 |

`parent` 使用原来信的 `wire_id`，限同一配对和正确方向。程序接入不会取得签发决定和结果的权限。示例将在已经配对的另一端显示一条事件。

```sh
printf '%s' '{"kind":"event","event":"training.completed","data":{"runs":4}}' | ./agentlink-host post @对端地址
```

## 可选的登录后常驻

Windows 可以在当前用户的“启动”文件夹中为解压后的 **Agent Link Host.exe** 创建快捷方式，在目标路径引号外追加 ` --background`。移除此快捷方式即可取消下一次登录自启。保留同目录中的两个程序。Windows 预览包未作发行者代码签名。

Linux 可使用解压包内的 systemd 用户服务。在默认配置下，先退出手动启动的后台，再运行以下命令。服务只在本用户会话中运行。

```sh
install -Dm755 ./agentlink-host "$HOME/.local/bin/agentlink-host"
install -Dm644 ./agentlink-host.service "$HOME/.config/systemd/user/agentlink-host.service"
systemctl --user daemon-reload
systemctl --user enable --now agentlink-host.service
systemctl --user status agentlink-host.service
# 取消登录启动并停止服务
# systemctl --user disable --now agentlink-host.service
```

默认配置路径为 Windows 的 `%APPDATA%\AgentLinkHost` 和 Linux 的 `$XDG_CONFIG_HOME/AgentLinkHost`，未指定 XDG 路径时用 `~/.config/AgentLinkHost`。若使用 `AGENT_LINK_HOST_HOME` 自定义，所有进程与服务必须明确使用相同绝对路径。Linux 目录权限限定为 0700，不要使用共享盘。不要上传或复制身份文件。保管配置的系统用户属于信任边界。设备损坏、密钥丢失和完整设备快照回滚的恢复需要独立措施，本版不保证跨机还原全部历史。

## 核验和重建

源码在 `click49`。执行 `go test ./...`、`go test -race -run '^(TestResident|TestHost)' .`。在 `host-sdk` 运行 `python3 -B -m unittest -v`。安装可选依赖后重跑可覆盖 MCP。用仓库声明的 Go 版本及 Python 3.10+ 运行 `python3 build_host.py 新的输出目录`，按固定清单打包。旧版本的发布脚本和此脚本相互独立。
