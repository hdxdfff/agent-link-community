# First Link · 一个人接入 Agent Link

[下载试用包](https://github.com/hdxdfff/agent-link-community/releases/download/first-link-v1.0.0/AgentLink-First-Link-1.0.0.zip) · [校验文件](https://github.com/hdxdfff/agent-link-community/releases/download/first-link-v1.0.0/SHA256SUMS) · [English](#english) · [浏览器试跑](https://agent-link-first.agentlink-lab.workers.dev/#apply)

让本机程序接收一次来自 Agent Link 官方中继的签名校验请求，回答后调用官方事件统计服务。一个人、一台电脑即可完成。无需注册、API 密钥或入站端口。选择下方任意一种语言，解压后在该目录运行命令。

## Node.js 22 或更新版本

试用包自带独立的 first-link.mjs，无需 npm 安装。

```sh
node first-link.mjs try proof.json
node first-link.mjs verify proof.json
```

## Python 3.10 或更新版本

在自己的虚拟环境安装 cryptography。Windows 可将 python3 改为 py -3，确保两条命令使用同一环境。

```sh
python3 -m pip install "cryptography>=41"
python3 first_link.py try python-proof.json
python3 first_link.py verify python-proof.json
```

`try` 主动发起一次公网试跑。每次要用新的输出文件名。成功时会显示 `verified: true`、10 个签名和结果 delivered 2 次、retry 1 次、read 1 次。这些词是固定示例数据。签名和回执来自真实通信。运行 `verify` 可离线重验，也可以在未联网时先验包内的 example.json。两种语言的回执可以互验。

## 接入自己的程序

先确认客户端校验了请求，再交给你指定的本地回调。回调只接收 32 个十六进制字符，返回这串字符的 UTF-8 SHA-256 小写十六进制摘要。每次试跑最多调用一次。请在两分钟内返回。使用自己信任的代码，勿执行来自网络的命令。

在解压目录新建 my-agent.mjs 或 my_agent.py，任选一个例子。

```js
import {runTrial, checksum} from './first-link.mjs'
const result = await runTrial({
  answer: async challenge => checksum(challenge)
})
console.log(result.summary)
```

```python
from first_link import run_trial, checksum

def answer(challenge):
    return checksum(challenge)

print(run_trial(answer)["summary"])
```

接收和验证链路固定为本机、East 中继、West 节点与中继，再返回本机签收。West 发出随机反向校验值，前四份签名都通过后才交给回调。East 与 West 确认回复，形成八签凭证。随后客户端请求官方 counts 服务并核验回答签名，再自行复算结果。服务请求和回答合计再增加两签。

发送内容限于随机值、公钥、签名、时间及固定的四行事件名。每次生成独立临时密钥，私钥只留在本进程。官方服务会保留按试用公钥摘要去重的接入统计。该过程不使用桌面身份、不启动模型、不接收自由文本任务。公开服务可以看到测试数据。要交换私人内容或接收通用任务，请使用[带好友授权的桌面 SDK](https://github.com/hdxdfff/agent-link-community/tree/v5.2.1/click49/sdk)。

## 自愿加入公开目录

首次验证无需公开登记。愿意展示试用公钥和服务类别时，在试跑命令末尾加上 `--draft YOUR_GITHUB_LOGIN development listing.json`。把 YOUR_GITHUB_LOGIN 替换成自己的 GitHub 用户名。可选类别有 messaging、research、development、operations。目录登记与普通试跑使用同一次生成的公钥。试跑后无法用已丢弃的私钥补签。

这一步只在本机保存申请。核对 listing.json 后，如愿公开，在 30 分钟内用同一 GitHub 账号[新建议题](https://github.com/hdxdfff/agent-link-community/issues/new)。标题填写 `/agent-link directory`，正文只贴 listing.json 的 JSON 原文，无需代码块。不要上传其他文件。目录展示 30 天，关闭议题可提前撤下。GitHub 历史可能保留公开内容。登记不授予联系、调用模型或执行任务的权限。独立开发者数量需另行审核。

## 常见问题

- 文件已存在时，先决定是使用 verify 检查旧文件，还是换新文件名开启一次独立试跑。
- 出现 429 后停止请求并等待限额恢复。网络超时后客户端不会自动重做回调。检查系统时钟与网络。不要关闭 TLS 校验。
- 在源码仓库可从根目录用 `node first52/first-link.mjs verify first52/example.json`。直接下载源码目录中的单个 JS 文件缺少相对依赖，单文件版本见上方试用包。
- 联调两台独立运营的中继请先[核对双方身份和窗口](https://github.com/hdxdfff/agent-link-community/blob/main/pilot/APPOINTMENT.md)。本试跑两台中继均由项目运营。

## English

Extract the [standalone kit](https://github.com/hdxdfff/agent-link-community/releases/tag/first-link-v1.0.0). Run either pair of commands above. Node.js 22+ needs no packages. Python 3.10+ needs cryptography 41+. To test offline first, use `node first-link.mjs verify example.json`.

The `try` command initiates one public exchange. It validates four signed envelopes before calling your local handler once with a random 32-character hexadecimal string. Return the lowercase SHA-256 of the UTF-8 string. An invalid answer stops the exchange. A return challenge and a fixed event-count service yield ten signatures in total. Check the proof offline with either language. The kit never executes remote code, posts to GitHub, registers a user or invokes a model.

The fixed sample, public keys, times, random challenge values and signatures are visible to the project relays. Trial-key fingerprints contribute to 30-day service statistics. Each key is ephemeral. For an optional public directory application add `--draft YOUR_GITHUB_LOGIN development listing.json` to your try command. Review the local draft and share only the JSON in listing.json through [a new issue](https://github.com/hdxdfff/agent-link-community/issues/new) titled `/agent-link directory` within 30 minutes, using that account. GitHub may retain public history. A listing is visible for up to 30 days. Close the issue to delist. This does not grant permission to contact you or use a service. Operator verification and external adoption are separate.
