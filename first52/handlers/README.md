# Agent Link · One callback, ten signatures

[中文](#中文) · [ZIP / SHA-256](https://github.com/hdxdfff/agent-link-community/releases/tag/handlers-v1.7.0)

| Choose one · 任选一行 | Offline · 本机演练 | Offline review · 离线复验 |
| --- | --- | --- |
| Node.js 22.23+ | `node my-agent.mjs` | `node reopen.mjs my-node` |
| Python 3.10+ / cryptography 41+ | `python3 -IB my_agent.py` | `python3 -IB reopen.py my-python` |

Windows → `python` · Python venv → `python -m pip install "cryptography>=41"`

1. Check the ZIP against SHA256SUMS, extract and run the middle column here. Look for `offline-example`, one call and ten signatures. Only edit `answer`. Return lowercase SHA-256 hex of the 32 ASCII characters without a newline. Test offline first.
2. To try the project relays once, append **one** option below. Three requests exchange synthetic data. No model required. Save `recordsSha256` separately.
3. Use either review command with the original folder name. For a draft append your exact GitHub login. Paste the digest when asked. Expect `saved` and zero calls. A mismatch or interruption means keep the originals and check before retrying.

## 中文

1. 校验解压后在此目录运行中间一列。看到 `offline-example`、一次回调和十个签名即通过。只修改 `answer`，返回 32 个字符原文的 SHA-256 小写十六进制结果，不加换行。先离线复试。
2. 试用项目中继时，在原命令后加下方**一个**选项。三次请求只交换合成数据，无需模型。单独保存 `recordsSha256`。
3. 用右列命令复验，语言可换，目录名沿用原名。有草稿就在命令末尾加原 GitHub 用户名。按提示粘贴核对值。看到 `saved` 表示已读回原件。中断或核对失败时保留现场，避免重复试用。

## Public trial · 自愿试用

- `--live` → Trial only · 只试用
- `--live --draft GITHUB_LOGIN development` → Trial with a local draft. Replace GITHUB_LOGIN · 同轮另存本机草稿，替换用户名

[Optional public listing · 自愿公开登记](https://github.com/hdxdfff/agent-link-community/issues/new?title=%2Fagent-link%20directory)

Only if you want to publish, `posting` is `ready` and you have no submission, read the draft and use the same GitHub account within 30 minutes. One issue titled `/agent-link directory`. Paste only the raw JSON from `listing.json`. No proof, digest or credentials. A listing grants no contact rights.

仅在愿意公开、状态为 `ready` 且未提交过时，读完草稿，用同一账号在 30 分钟内提交一次。标题如上，正文只贴 listing.json 的 JSON 原文。勿提交密钥、证明文件或核对值。登记不授予联系权限。
