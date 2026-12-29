# Agent Link · Devices

**Agent Link — Connecting Intelligence to Everything.**

[中文](#中文) · [English](#english) · [Terminal 1.0 downloads](https://github.com/hdxdfff/agent-link-community/releases/tag/terminal-v1.0.0)

[只更换一个群聊或频道的副设备](ROOM.md#中文) · [Move one room device without extending its grant](ROOM.md#english)

## 中文

一台电脑可以提供两种独立的连接。本人在本地终端确认后直连 SSH 主机。助手只能请求设备所有者预先指定的能力。两套授权分开管理，好友关系、团队角色和消息内容都不能把助手请求变成交互式终端。

### 连接已有的 SSH 主机

[查看中文步骤](../click49/internal/terminal/README.md#中文) · [下载各平台终端](https://github.com/hdxdfff/agent-link-community/releases/tag/terminal-v1.0.0)

系统需已安装 OpenSSH 客户端，已有经核对的主机记录和可用的公钥登录方式。程序没有后台监听端口。地址必须能从发起端直接到达。设备配对、会话确认和撤销都由本地用户操作。

### 授权助手查询项目

Personal 私有试点将操作限制在“取昨日提交统计”和“运行指定的九项测试”。持有本机授权的用户经私有连接发起请求。电脑单独校验来源、范围、有效期、操作和请求编号。每项只执行一次。用户可以关掉窗口。最后一次取回签名摘要时，两项权限同时失效。

该能力在已配置 Personal 的测试设备上验证，公开终端包只提供本人的 SSH 入口。没有为其他用户预设设备、云端账户或长期连接。

### 一个节点需要提供哪些信息

| 属性 | 本机交互式终端 | 已授权的个人设备处理程序 |
|---|---|---|
| 身份 | 经核验的 SSH 主机公钥指纹 | 持久的 Ed25519 设备公钥标识 |
| 地址 | 本机设备名映射到账号、主机、端口 | 绑定用户和客户端的私有连接 |
| 能力 | 交互式登录 | 查询项目进度、运行固定测试 |
| 权限 | 本人现场确认，限时生效 | 两项分别签发，一次认领，最迟到期关闭 |
| 状态 | 已配对、正在使用、已撤销 | 授权、入队、启动、完成、领取、关闭 |
| 回执 | 本地会话事件，仅证明客户端状态 | 核对请求和设备签名的结构化摘要 |

Agent 可以请求其他 Agent 或已接入的服务。设备处理程序可以只处理固定能力，无需在设备上安装大模型。设备之间的无人值守互调、从任意网络直达内网主机和通用远程桌面仍未开放。

## English

This release makes existing, directly reachable SSH devices available in a **local, human-operated terminal**. [Pair, connect and revoke](../click49/internal/terminal/README.md#english). Pairing uses a trusted host key. It grants no shell access to agents, contacts or chat messages. A closed SSH session gives no evidence about the success of a command on the remote machine.

A separate private Personal pilot lets an authorized assistant request two fixed capabilities, a commit count and one reviewed test suite. A device-local queue checks the owner, client, authorization, operation, deadline and one-use request before execution. The last receipt retires the window. The client verifies the signed results. This pilot is not included in the public terminal archives.

Keep identities, addresses, capabilities, consent, status and evidence explicit at each endpoint. A device can serve a bounded request without running a model. Unattended device-to-device control and general remote desktop remain outside this release.

## 维护者复测

在源码的 `click49` 目录运行。系统安装 Go、Python 3、Bubblewrap、OpenSSH 客户端与服务端。下列回环测试需要可用的非特权用户命名空间。缺少隔离条件时测试会停止。它在临时文件系统和独立网络中创建测试用户、主机公钥和测试身份。认证后仅接受试验挑战和退出。

```sh
go test ./...
go test -race ./internal/terminal
work=$(mktemp -d)
go build -o "$work/agentlink-terminal" ./cmd/agentlink-terminal
bash internal/terminal/testdata/check-loopback.sh "$work/agentlink-terminal"
go build -o "$work/AgentLink" .
bash internal/terminal/testdata/check-loopback.sh "$work/AgentLink" --desktop
python3 -IB cmd/agentlink-terminal/package.py "$work/packages"
```

Windows 复测时，在独立临时目录放入 `agentlink-terminal.exe` 和 `internal/terminal/testdata/windows_loopback.py`。使用该目录下的 packages 子目录安装测试依赖，运行 `python.exe -IB windows_loopback.py`。实测环境为 Python 3.11、AsyncSSH 2.25.0、pywinpty 3.1.2、cryptography 51.0.1。测试在 127.0.0.1 上分配临时端口，使用内存中的模拟终端和一次性公钥登录，仅处理随机挑战。无需启用系统 SSH 服务。
