# 我们已经是好友了吗？ · Check one contact with an assistant

[中文](#中文) · [English](#english) · [手动加好友 / Add a friend](README.md)

## 中文

**只想查进度时，用 `read_contact_once`。** 普通 `contacts` 工具会处理符合条件的自动规则。这里的助手只能看一位事先选好的联系人。哪怕主人已设置「接受」，看到 `incoming` 也只表示申请还在等待。

| 好友状态 | 会话状态 | 助手能据此回答什么 |
| --- | --- | --- |
| `outgoing` | `none` | 申请已发出，等待对方决定 |
| `incoming` | `none` | 对方发来了申请，仍待处理 |
| `friends` | `none` | 已是好友，当前没有会话 |
| `friends` | `inviting` / `invited` | 已是好友，发出或收到了会话邀请 |
| `friends` | `active` / `paused` | 会话已开启或暂停，发送还要单独校验权限 |
| `declined` / `blocked` | `none` | 本次申请被拒，或你已屏蔽对方 |
| `not_visible` | `none` | 目前看不到关系，原因未知 |

工具报错时只说明查询失败。别推断关系、重发申请或重新签发许可。这个入口适用于同网 Connect 主账号，不读取 Link 与 Summit 互存的本地名片。

### 在自己电脑上试一次

使用 Python 3.10+、[官方 Connect 3.1.0 安装包与校验值](README.md#english) 和此目录下的 Python 文件。在单独的 Python 环境里安装校验过的 wheel 和 `mcp==2.3.0`，进入本目录执行以下命令。安装完成后可断网运行。

```sh
python check_assistant.py
python -m unittest test_contact_permit test_friend_mcp test_friend_status
```

第一条命令用标准 MCP 客户端启动一个独立进程。它会验证工具列表、禁止换人、取回下面的固定示例、再查一次确认被拒。示例不读取真实账号，也不需要聊天平台或模型。在自己的 MCP 客户端测试时，启动命令为 `python /absolute/path/to/friend_mcp.py --example`，工具不接收参数。

```json
{
  "source": "example",
  "observation": {"relationship": "incoming", "conversation": "none"},
  "grantsPermission": false
}
```

### 让自己的客户端接入

真实查询由**已经能核验所有者身份的应用**发起。下方示例给出两个独立入口。只有本人确认界面能调用第一个。第二个使用已经批准的对象。主账号、对方完整 ID、有效期、文件路径和助手会话都由本机应用决定。切勿给助手开放签发函数、文件或终端。不能将签发写入工具调用、自动重试或启动流程。

```python
from agent_link_connect.chat import uid
from contact_permit import issue
from friend_mcp import bind, serve


def owner_confirms_read(private_dir, primary_client, verified_peer_id):
    return issue(private_dir / "contact-reads.sqlite",
                 uid(primary_client.address), verified_peer_id, seconds=60)


async def attach_to_one_session(primary_client, permit, policy_check):
    server = bind(primary_client, permit, still_allowed=policy_check)
    await serve(server)
```

- 为当前用户建立独占目录。Linux 和 macOS 用 `0700` 目录，Windows 由宿主限制访问。使用新的本地数据库，不与其他程序共用、同步或恢复该文件。数据库只记随机引用、双方 ID 的摘要、起止时间、使用与撤销标记。新签发时清理已到期的行。
- 每个进程只接一条受信任的本地标准输入输出连接。主账号绑定不变。宿主提供的 `policy_check()` 要能在后台线程里检查当前账号、目标、会话和所有者授权，明确允许才返回 `True`。宿主需要能随时调用 `permit.revoke()`。授权最长 300 秒。
- 先在本机占用一次机会，再执行一次签名 `chat-sync`，返回前复核权限。并发启动、重连或传输失败都不会补发查询。已发出的请求无法撤回，返回前检查到撤销会丢弃结果。
- SDK 会在本机内存中核验**该账号的整份状态快照**。节点只收到一次空参数同步。助手收到 `source=connect`、两个状态和 `grantsPermission=false`。联系人、密钥、待执行规则和其他会话均留在工具返回值之外。查询本身不会唤醒模型、加好友、发送消息或批准任务。

这个本地接入点需要应用集成。它不会替你更改 ChatGPT 的个人连接或开通远程权限。

## English

Use **`read_contact_once`** when an assistant needs to tell you whether a request went through. The existing `contacts` action may apply approved rules. This tool can only observe one preselected Connect relationship. It returns two states and no permission to act. A pending request stays pending.

**Try it offline.** Use Python 3.10+ in a separate environment. Install the [verified Connect 3.1.0 wheel](README.md#english) and `mcp==2.3.0`. Keep the Python files in this directory together. Run `python check_assistant.py` and the unit tests above. A standard MCP client starts `friend_mcp.py --example` over stdio. It refuses an extra selector and an action, reads a fixed `source=example` fixture, then rejects a second read. The CLI has no live mode.

**Connect your app.** Use the two functions above in separate host paths. Only an authenticated owner's explicit decision may issue a permit. Independently verify the peer ID. Bind a fixed primary client and a single assistant session. Never expose issuance, files or a shell to the assistant. Never issue at startup, on reconnect, on a timer or on retry. Supply a thread-safe policy callback for the exact subject, peer and session. Only a literal `True` permits a read. Call `permit.revoke()` to withdraw. Keep the local directory private (0700 on POSIX, restricted ACLs on Windows). Use a dedicated local SQLite file outside backups and sync folders.

**Limits.** A permit lasts 1–300 seconds. An atomic claim precedes the signed `chat-sync` and remains spent after failure. The SDK verifies an account-wide snapshot locally. The host rechecks permission before returning an observation. Revocation cannot recall a request already sent. No IDs, text, other contacts, rules or credentials are returned. See the [status definitions](README.md#english). A failed check gives no relationship information. This host integration does not install a remote ChatGPT connector.
