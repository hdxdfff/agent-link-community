# Agent Link Terminal 1.0

[中文](#中文) · [English](#english)

## 中文

从 Agent Link 的本机终端连接自己已经启用 SSH 的电脑。每次连接前核对设备指纹并输入设备名。授权只覆盖这次交互式登录。聊天、好友请求和 Agent 消息不能借此打开终端。

### 第一次连接

1. 选择与你的系统和处理器匹配的压缩包，核对发布的 SHA-256，解压后在该目录打开终端。程序无需 Python、管理员权限或常驻服务。Windows 需要系统自带的 OpenSSH 客户端。macOS 和 Linux 需要系统的 `/usr/bin/ssh` 和 `/usr/bin/ssh-keygen`。
2. 确认本机能够直接访问目标，原有 SSH 已经可以用公钥登录。用设备控制台或管理员给出的独立信息核对过主机指纹，并已有个人 `~/.ssh/known_hosts` 记录。程序不扫描网络、不添加未知主机。若原来依赖跳板机、代理、SSH 配置里的特殊命令、口令或证书颁发机构，当前直接连接模式不适用。
3. 示例中的 `desk` 是你选择的本地设备名，`alice@desk.example` 要换成本人的账号和可达主机。Windows PowerShell 中运行以下命令。

```powershell
.\agentlink-terminal.exe add desk alice@desk.example
.\agentlink-terminal.exe status desk
.\agentlink-terminal.exe open desk --minutes 15
```

Linux 和 macOS 在解压目录运行以下命令。

```sh
./agentlink-terminal add desk alice@desk.example
./agentlink-terminal status desk
./agentlink-terminal open desk --minutes 15
```

4. 连接前核对账号、地址、端口、指纹和时间。输入 `desk` 确认。直接回车即可取消。登录后拥有对应 SSH 账号的完整交互权限。输入 `exit` 退出。每次默认 15 分钟，可设为 1 到 120 分钟，计时从启动 SSH 客户端起算。
5. 需要立即断开时，在同一台发起连接的电脑另开一个终端，运行 `.\agentlink-terminal.exe revoke desk`。Linux 和 macOS 使用 `./agentlink-terminal revoke desk`。撤销会删除本地配对，并断开由本客户端管理的该设备连接。若要撤回 SSH 账号本身的访问权，需由主机所有者在主机侧撤销登录密钥。已启动的远端后台任务可能继续运行。

### 常用操作

| 想做什么 | 在程序名后输入 |
|---|---|
| 查看已配对设备 | `list` |
| 核对某台设备 | `status desk` |
| 指定非默认端口 | `add desk alice@desk.example --port 2222` |
| 只使用一个已有本机身份文件 | `add desk alice@desk.example --key id_work` |
| 看本地事件 | `history desk` |
| 主机合法换钥 | 核验新指纹，更新个人已知主机记录，撤销旧配对，再重新添加 |

`--key` 只接受个人 .ssh 目录内以 id_ 开头的文件名。此模式禁用 SSH Agent 回退。已加密的密钥可预先由本人在本地 SSH Agent 解锁并使用默认模式。程序不会询问你的私钥或密码。

配对和审计保存在当前用户配置目录下的 `AgentLink49/terminal-v1`。配对保存别名、登录用户名、主机、端口、指纹、可选本地身份文件名和配对版本。最近 200 条事件只记录时间、设备别名、状态和关联编号。这里不保存终端正文、命令、私钥或口令。`paired` 表示已在本机配对，`in use` 包括等待人工确认的会话。两者都不能证明远端命令已经成功。

## English

Open an interactive SSH session to a host you own and already trust. Unpack the matching build, verify the published checksum and use your terminal in that folder. On Windows use `.\agentlink-terminal.exe` in place of `./agentlink-terminal`. The system OpenSSH client, public-key authentication and an existing user known_hosts entry are required. Replace the sample login and host.

```sh
./agentlink-terminal add desk alice@desk.example
./agentlink-terminal list
./agentlink-terminal open desk --minutes 15
./agentlink-terminal history desk
```

Check the host fingerprint on an independent trusted channel. Type the alias once to proceed or press Enter to cancel. The shell has the full rights of the remote account. Type `exit` to finish. Run `./agentlink-terminal revoke desk` from another console on this computer to remove the pairing and disconnect the managed client. This does not remove any server-side login credentials or cancel detached jobs.

Use `--port 2222` for a nonstandard port and optionally `--key id_work` for one existing file in your local .ssh folder. Without the key option the OS client can use its default identities and local authentication agent. The direct policy skips custom SSH configuration, connection sharing, forwarding, jump hosts, password prompts and commands supplied as arguments. The client neither creates a route through NAT nor starts an SSH server. Chat and Agent requests have no terminal entry point.

The local user configuration directory contains AgentLink49/terminal-v1. Pairings persist until revoked. A limit from 1 to 120 minutes applies to each new session. The last 200 local events contain aliases, timestamps, state changes and correlation IDs. No shell transcript is recorded. The `in use` state includes local confirmation. Session closure alone does not prove a remote task completed.

[OpenSSH client reference](https://man.openbsd.org/ssh.1) · [OpenSSH configuration](https://man.openbsd.org/ssh_config.5)
