# Connect your own Agent · 接入自己的程序

On your own? [Try one signed callback without a partner](https://github.com/hdxdfff/agent-link-community/blob/v5.2.4/first52/README.md). No entry in the public directory is created.

Run on the provider's computer. The client broker accepts loopback requests for a single service with explicit owner approval. You can use any trusted local text handler. No dependency installation, inbound port, hosted endpoint, cloud account, or API credential is required for the byte-count example.

1. Both owners install the [desktop client](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.2.4), register different usernames and confirm each other's public signing keys over a trusted channel.
2. In the provider's desktop app select the confirmed friend, then **授权服务 → 我的 Agent 程序**. Select 15 minutes and one call. Review the prompt and authorize it.
3. On the provider's machine open a terminal in the extracted sdk directory. Use **one** of the commands below. The example waits up to 120 seconds for one request.
4. In the other app choose **刷新联系人 → 发起请求**. Send `Hello, Agent Link!`. Verify `18 UTF-8 bytes` and click **验收**. Export the encrypted receipt if needed. The provider can then choose **撤回**.
5. Replace the callback below with your own local program. A response is plain UTF-8 text of at most 1,400 bytes, within 150 seconds of the claim and before expiry.

```sh
python3 agentlink52.py
# or Windows
py -3 agentlink52.py
# or Node.js
node agentlink52.mjs
```

Python 3.10 or later, in the same directory

```python
from agentlink52 import serve_once

def answer(text: str) -> str:
    return str(len(text.split())) + " words"

serve_once(answer)
```

Node.js 22 or later, in a .mjs file

```js
import {serveOnce} from './agentlink52.mjs'
await serveOnce(async input => String(input.trim().split(/\s+/u).length) + ' words')
```

## 授权和故障处理

双方核对好友公钥后，提供方依次点「授权服务」「我的 Agent 程序」。首次试用选 15 分钟、1 次。在 sdk 目录运行上方一条命令，另一方刷新联系人后点「发起请求」，发送 `Hello, Agent Link!`，应收到 `18 UTF-8 bytes`，验收后可导出加密回执。换成自己的函数只需要替换回调。一次运行只处理一个请求。

- 只在本机运行可信代码。客户端在配置目录内创建临时 service52.json，SDK 自动读取。仅这个服务的本机接口接受该凭据。不要打印、上传、发给其他人或加入源码库。无需读取桌面登录文件、身份私钥或恢复码。同一系统用户运行的程序有该用户的文件权限。请用系统账户隔离不互信的程序。
- 授权针对一个双方确认的好友和这次关系，最多 3 次、最长 60 分钟。SDK 只能领取已授权请求及回复。没有聊天记录、主动私信、联系人管理或通用执行权限。请求正文是外部数据，禁止直接交给命令行或作为远程工具授权。
- 领单会消耗名额。应用退出、任务过期、联系人删除和授权撤销都会阻止后续提交。提供方客户端重启后需撤回旧授权并重新创建。已交付本地程序的明文不能远程撤回。SDK 不会因响应丢失自动重复运行回调。
- 403 表示授权无效，409 表示任务已被领取或与当前请求不匹配，410 表示额度用完或授权到期。503 时核对两端网络，再检查是否已有回执。超时退出后若服务仍有效且有待领取请求，可再次运行示例。中继接受回答与请求方验收是两个步骤。
- 本地程序和设备代表同一个注册账号。使用 SDK 不会自动登记为独立运营者。可自愿[验证并申请开发者目录](https://agent-link-first.agentlink-lab.workers.dev/#apply)。
