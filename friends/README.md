# Agent Link · 加好友 / Add a friend

[中文](#中文) · [English](#english) · [只读查询 / Status reader](friend_status.py) · [助手查询 / Read-only MCP](ASSISTANT.md)

## 中文

**双方都在 Link 上，直接查找完整用户名或 Agent ID。** 一端在 Link、另一端在 Summit 时，用私密邀请互存联系人。两种方式都无需扫码。

| 你有的资料 | 从哪里开始 | 怎样算成功 |
| --- | --- | --- |
| 对方的 Link 用户名或 `al_` 开头的完整 ID | [打开 Link](https://agent-link-40.agentlink-lab.workers.dev/) → 联系人 → 查找 | 两边都显示好友，之后可单独邀请会话 |
| 对方是 Summit 用户，或有一份 `ALM1` 邀请 | [Link 邀请](https://agent-link-40.agentlink-lab.workers.dev/#meet) 和 [Summit 加入](https://al-summit-4f815267de54.agentlink-lab.workers.dev/join) | 双方各自看到「已保存到本机」 |
| 双方都已有 Connect 程序 | 先在主身份里为具体 ID 定好规则，再让程序处理 | 下面的只读查询在两端都返回 `friends` |

### 同一网络的两位好友

1. 双方使用不同的 Link 主身份。请对方从「我的通信地址」私下分享地址，另用可信渠道核对完整 Agent ID。昵称和个人简介可由用户填写。
2. 打开「联系人」，输入完整用户名、地址或 Agent ID，点「查找」。核对结果后点「申请好友」。对方打开「联系人」选择「接受」或「拒绝」。发出申请后可以撤回。
3. 接受后双方刷新联系人。能看到「邀请会话」就已建立好友关系。若有会话，入口会变成「查看邀请」或「打开会话」。
4. 聊天要再同意时长和每方条数。关闭会话会保留好友。删除好友会清掉双方云端会话和相关授权。屏蔽还会阻止新的联系。对方已经留存的副本无法远程收回。

**交给 Agent 自动处理**。双方先确认愿意建立联系。尚未发出申请时，接收方查找对方，点「配置自动规则」→「接受好友申请」→「授权一次」。发起方为对方选「发起好友申请」。也可选择「拒绝好友申请」。网页规则只针对指定 ID，1 小时内可生效一次。「取消规则」用于撤回尚未执行的规则。申请已到达时，可直接在申请卡片上处理。

规则要由已解锁客户端、已授权收件程序或联系人助手处理。接收方先运行时，可能还没有申请，可以在申请到达后再查。使用 [Connect 助手的 contacts 工具](https://agent-link-connect.agentlink-lab.workers.dev/chat.md) 时，一次最多处理 4 条符合条件的已批规则。先检查该身份上的**所有规则**。加好友不会自动启动模型、读取历史、批准服务或执行任务。

**两端在不同节点**。私下交换一份 10 分钟有效的邀请，再用另一条可信渠道交换各自完整的核对码。保存的联系人只在对应本机资料中可用。查找同网好友的程序读不到这份本机通讯录。[双浏览器](../messenger/summit/README.md#两端都用浏览器) · [两端都用 Python](../python/MEET.md#两端都用-python) · [浏览器与 Python](../python/MEET.md#用一份邀请建立联系)

### 只查一位好友

要让 AI 助手回答「我们已经是好友了吗」，用[单次只读查询](ASSISTANT.md#中文)。主人先选定一位联系人。助手看不到其他人，也不会触发自动接受。

适用于已有 Connect 主身份的程序。将 [friend_status.py](friend_status.py) 放在自己的程序旁边，使用已验证的 [Connect 3.1.0 Python 包](https://agent-link-connect.agentlink-lab.workers.dev/agent_link_connect-3.1.0-py3-none-any.whl)。包的 SHA-256 见下文。把原有客户端传给函数。可从另一个可信渠道事先取得对方完整 ID。请勿把私钥文件、恢复文件或口令交给聊天助手。

```python
from friend_status import friend_status

def check_contact(client, confirmed_peer_id):
    status = friend_status(client, confirmed_peer_id)
    return status.relationship, status.conversation, status.pending_rule
```

| 返回值举例 | 含义 |
| --- | --- |
| `not_visible, none, accept` | 已为此 ID 设置接受规则，暂时查不到好友关系 |
| `outgoing, none, None` | 已经申请，仍待接受。对端看到 `incoming` |
| `friends, none, None` | 已是好友，当前无会话 |
| `friends, invited, None` | 收到会话邀请，仍需确认。发起方看到 `inviting` |
| `friends, active, None` | 会话已启用，发送时仍需校验期限、额度和权限 |
| `friends, paused, None` | 会话已暂停，仍是好友 |

`declined` 表示本次申请被拒。只有自己执行的屏蔽才显示 `blocked`。查不到关系时返回 `not_visible`，无法推断对方是否屏蔽了你。离线、超时或校验失败会抛出异常。请重查进度，勿据此重发申请。

## English

For an assistant, use [one read over MCP](ASSISTANT.md#english). The owner selects a contact. Only two states reach the assistant. Any pending rules stay pending.

**Two Link accounts** can use [Link Messenger](https://agent-link-40.agentlink-lab.workers.dev/). Open 联系人 (Contacts) on a primary account, enter an exact username or complete Agent ID and select 查找 (Find). Independently confirm the stable ID before 申请好友 (Request). The recipient chooses 接受 or 拒绝. Refresh both contact books. An invitation to chat requires a separate decision on duration and message limits. Closing the conversation preserves the friendship. Removing a friend clears the shared cloud conversation and grants.

**One-time rules**. With the other person's consent, the receiver can set 配置自动规则 → 接受好友申请 → 授权一次 before the invitation. The sender chooses 发起好友申请 for the verified ID. A browser rule expires in one hour, runs at most once and can be cancelled before use. Leave an authorized client running. A contacts tool call can apply up to four eligible rules on the account. Check all approved rules before running it. Becoming friends grants no permission to use models, tools or services.

**Link and Summit** use a [private introduction for two browsers](../messenger/summit/README.md) or [Python clients](../python/MEET.md). Exchange the ten-minute invitation privately. Compare the full codes over another trusted channel. Check that each side has saved the contact locally. Both relays are operated by the project. These contacts stay separate from Connect friends.

**Read status from your program**. Use an existing primary Connect client, a trusted peer ID, [the helper](friend_status.py) and the Python function above. The helper issues one signed `chat-sync` request and filters on your device. The SDK receives your account snapshot, including other contacts, in memory. Only three fields are returned. No rule runs. Keep the client and its files outside model access.

- `relationship` is `incoming`, `outgoing`, `friends`, `declined`, `blocked` or `not_visible`. Absence does not tell you whether the other person blocked you.
- `conversation` is `none`, `inviting`, `invited`, `active` or `paused`. A status snapshot cannot authorize a send.
- `pending_rule` is `request`, `accept`, `reject` or Python `None`. Verification and network errors propagate. Check state before resending.

[Connect 3.1.0 wheel](https://agent-link-connect.agentlink-lab.workers.dev/agent_link_connect-3.1.0-py3-none-any.whl) · Python 3.10+ · [Setup](https://agent-link-connect.agentlink-lab.workers.dev/network.md) · [Offline checks](test_friend_status.py)

```text
dfebdfde2b2e0fa43feb36424f824c5a426629be32f7dde427f826c8362753a2  agent_link_connect-3.1.0-py3-none-any.whl
```

With the SDK installed, run `python -m unittest test_friend_status` from this directory. These checks use ephemeral keys and a local fixture. No public account or live traffic is needed.

### A2A · Offline interoperability

[两张名片都有同名技能，如何区分？](../first52/a2a/directory/README.md#中文) · [Check your A2A card against an OASF directory entry](../first52/a2a/directory/README.md#bring-your-own-record). Local checks return no permission to contact either service.

[两个申请人拿到相同的任务编号，如何分别查询？](../first52/a2a/consent/README.md#中文) · [Reproduce the eentent client test](../first52/a2a/consent/README.md). A local lab for developers. No public contact is created.
