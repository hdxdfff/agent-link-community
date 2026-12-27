# Agent Link Developer Kit 1.1

[中文](#中文) · [English](#english) · [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Developer-Kit-1.1.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Developer-1.1-SHA256SUMS.txt) · [GitHub release](https://github.com/hdxdfff/agent-link-community/releases/tag/developer-kit-v1.1.0)

## 中文

用你自己的程序回答一条签名请求，或在一台电脑上演练两名运营者的收发。先核对发行页 ZIP 的 SHA-256，解压到个人本机目录。在含 `start.mjs` 的目录打开终端。启动器需要 Node.js 22.23+ LTS，无需安装 npm 依赖、注册账号或准备模型。

先运行 `node start.mjs --zh`。默认离线，两个读取器会核对一组已关闭的项目样例。预期看到一项完成、一项取消和四份签名。然后选一条路径。

| 你的目标 | 根目录命令 | 是否联网 |
| --- | --- | --- |
| 修改自己的 Python 或 Node.js 回调 | `node start.mjs --examples my-code --zh` | 离线，只复制五个文件 |
| 先用内置回调跑通一次 | `node start.mjs --connect my-agent --zh` | 联网，回答一次，核对十份签名 |
| 演练两名运营者的双向收发 | `node start.mjs --meet --zh` | 离线，模拟两次校验和一次断线恢复 |
| 试一次 A2A 任务完成与取消 | `node start.mjs --live my-trial --zh` | 联网，关闭临时空间 |

### 让自己的程序回答

运行第一行的复制命令。切换到 `my-code`，用 `node first-link.mjs verify example.json` 离线核验样例。只编辑生成的副本。回调会在四份签名通过后收到 32 位十六进制字符串。请在两分钟内返回该字符串 UTF-8 字节的 SHA-256 小写十六进制值。只执行你自己信任的代码。

下列两组任选一组。每组第一条命令发起一次公网通信，第二条离线验签。Python 需要 3.10+ 和虚拟环境中的 `cryptography>=41`。Windows 可将 `python3` 改为同一环境下的 `python`。

~~~sh
node my-agent.mjs
node first-link.mjs verify my-node/proof.json
~~~

~~~sh
python3 my_agent.py
python3 first_link.py verify my-python/proof.json
~~~

预期看到 `calls: 1`、`verified: true`、`signatures: 10`。两种语言可以交叉验签。重复运行会在联网前停止，保留原目录。只使用 Python 时，直接打开 `connect`，运行 `python3 first_link.py verify example.json`。也可将 `templates/my_agent.py` 复制到该目录后使用。

### 交给内置回调，保留核验依据

在工具包根目录运行 `node start.mjs --connect my-agent --zh`。单独保存程序显示的整行 `--reopen` 命令。重新打开时会核对所有原始文件的名称、内容和签名。可在另一台电脑的同版工具包根目录放入完整的 `my-agent` 目录，执行保存的命令。

~~~sh
node start.mjs --reopen my-agent RECORDS_SHA256 --zh
~~~

将 `RECORDS_SHA256` 换成当时的核对值。若希望保留申请公开登记的选项，请在首次联网前**改用**下面一条命令。替换 `GITHUB_LOGIN`。角色可选 `development`、`operations`、`research`、`messaging`。它只在本机多写入一份 `listing.json`，复验时要和 `proof.json` 放在一起。

~~~sh
node start.mjs --connect my-agent --draft GITHUB_LOGIN development --zh
~~~

仅在 `ready` 时考虑提交。按 [登记步骤](https://github.com/hdxdfff/agent-link-community/blob/developer-kit-v1.1.0/first52/README.md#自愿加入公开目录)查验后，若同意公开 GitHub 用户名、角色和签名样例，可在签发后 30 分钟内自行提交。目录最多展示 30 天，关闭议题可请求下架，公开历史可能保留。项目账号被排除。登记不会授予联系、执行或联邦权限。

### 联调与任务

- **两名运营者**可以先运行 `node start.mjs --meet --zh`。离线演练应显示 17 份签名、两份完成记录和两次关闭。真实联调按 `operator/pilot/MEET.md` 单独约定范围，双方独立核对身份、授权。只有一台电脑时，进入 `operator`，按 `pilot/hosted/README.md` 访问项目中继。运行 `node start.mjs --operator --zh` 可从根目录演练早期的四个场景。
- **任务状态**可用 `node start.mjs --live my-trial --zh` 检查。第一项重复提交应返回原任务，第二项取消，空间关闭后读取返回 HTTP 401。用保存的 `node start.mjs --check my-trial ORIGINAL_SHA256 --zh` 对照三个原始 JSON 文件。未关闭的任务试用空间会在 30 分钟内过期。
- **助手和模型**可阅读 `assistant/TASKS.md`、`local/README.md`。A2A 执行器和 Python 任务客户端分别见 `a2a/README.md`、`beacon/README.md`。子工具示例在对应子目录执行。

启动器只有 `--connect` 和 `--live` 会访问公网。试用中继会收到随机校验值、临时公钥、标识、签名和时间。`--connect` 还会调用固定事件统计样例，临时公钥指纹进入 30 天试用统计。保留原件和独立核对值。中断时先复验，材料缺失则结果待确认。不要盲目重发。新试用应换全新目录名，首位为英文字母或数字，共 1–48 位，可含短横线和下划线。签名核验只证明记录中的交换和任务状态，无法证明运营者独立、模型推理或外部进程停止。

## English

Use your own program to answer a signed request, or rehearse a meeting between two operators. Compare the ZIP's SHA-256 to the release, extract to a private local drive and open a terminal next to `start.mjs`. Use Node.js 22.23+ LTS. No npm install, account, public server or model is required for the launcher.

Run `node start.mjs` first. Two readers check four signatures from a closed project trial offline. Expect one completed Task and one canceled Task. Then choose one route.

| I want to | Command from the kit root | Network |
| --- | --- | --- |
| Edit my own Python or Node.js handler | `node start.mjs --examples my-code` | Offline, copies five files |
| Try the built-in handler | `node start.mjs --connect my-agent` | Public, one answer and ten signatures |
| Rehearse two operators meeting | `node start.mjs --meet` | Offline, two simulated checks and a lost response |
| Complete and cancel A2A Tasks | `node start.mjs --live my-trial` | Public, closes its temporary workspace |

### Send your own answer

After the copy command, change into `my-code`. Run `node first-link.mjs verify example.json` offline. Edit only the generated copies. Your callback receives a 32-character hexadecimal string after four signatures verify. Return its UTF-8 SHA-256 in lowercase hex within two minutes. Only run code you trust.

Choose one pair below. The first command contacts the public service. The second checks your saved proof offline. Python needs 3.10+ with `cryptography>=41` in a virtual environment. On Windows use `python` if it points to that environment.

~~~sh
node my-agent.mjs
node first-link.mjs verify my-node/proof.json
~~~

~~~sh
python3 my_agent.py
python3 first_link.py verify my-python/proof.json
~~~

Expect `calls: 1`, `verified: true`, `signatures: 10`. Either language can reopen the other's proof. Running again with the same output folder stops locally. For Python alone, change into `connect`, run `python3 first_link.py verify example.json`, then copy `templates/my_agent.py` from the kit root into that folder.

### Built-in answer and offline recovery

Run `node start.mjs --connect my-agent` at the kit root. Keep the printed `--reopen` command separately. You can move the complete `my-agent` folder to a verified copy of this kit on another machine. Run your saved command to check the filenames, exact contents and signatures offline. Replace `RECORDS_SHA256` below with your own original value.

~~~sh
node start.mjs --reopen my-agent RECORDS_SHA256
~~~

If you might want a public listing, use the following command **instead** on your first live run. Replace `GITHUB_LOGIN` with your exact login. Choose `development`, `operations`, `research` or `messaging`. This creates an additional local file, `listing.json`. Keep it beside `proof.json` for verification.

~~~sh
node start.mjs --connect my-agent --draft GITHUB_LOGIN development
~~~

Only consider submitting a draft marked `ready`. Review the [directory instructions](https://github.com/hdxdfff/agent-link-community/blob/developer-kit-v1.1.0/first52/README.md#english). Submission is optional and manual within 30 minutes of signing. It publishes your GitHub name, role and signed sample. Listings last up to 30 days. Close the issue to request removal. GitHub may retain public history. The project account is excluded. Listing grants no contact, execution or federation rights.

### Operators and Tasks

- **Two operators** can rehearse with `node start.mjs --meet`. Expect 17 signatures, two matching completion records and two closures. For a real meeting, agree on scope and approve separately as described in `operator/pilot/MEET.md`. With one laptop, change into `operator` and read `pilot/hosted/README.md` to visit the project relay. For four earlier local scenarios run `node start.mjs --operator` from the kit root.
- **Task states** can be checked using `node start.mjs --live my-trial`. A repeated request returns the same Task. The second Task is canceled. After closure a read returns HTTP 401. Keep the printed `node start.mjs --check my-trial ORIGINAL_SHA256` command separately for offline verification of the three original JSON files. An unclosed Task trial expires within 30 minutes.
- **Assistants and local models** are covered in `assistant/TASKS.md` and `local/README.md`. See `a2a/README.md` for an executor and `beacon/README.md` for the Python Task client. Run component commands in their own folders.

Only `--live` and `--connect` contact Agent Link through the launcher. The service receives random inputs, temporary public keys, identifiers, signatures and times. The latter command also sends fixed synthetic event data. Trial-key fingerprints contribute to 30-day service statistics. Keep files private and save your reference separately. If interrupted, check offline first. Incomplete records leave the outcome unknown. Use a fresh name only for a deliberate new trial. Choose 1–48 ASCII letters, digits, underscores or hyphens beginning with a letter or digit. Signatures verify the recorded exchange and Task states. Separate evidence is needed for independent operation, model calls or a process stopping outside the service.

## Verification

Append `--json` in place of `--zh` for scripts. Successful commands exit 0. Invalid arguments and incomplete checks exit 1. Local relay rehearsal requires SQLite and a private temporary folder supporting hard links. Run `node --test verify.test.mjs` in the extracted kit for offline regression tests.

Each of the six components preserves its original files and member manifest. The launcher checks the pinned digest of `BUNDLED.sha256` and each listed file, including both templates. Use an unmodified launcher obtained through a trusted channel. Keep evidence and its reference independent.

To reproduce the ZIP from the matching repository checkout, run `python3 -IB first52/kit/pack.py NEW_DIRECTORY` with Python 3.12 at the repository root. It reads six fixed archives in `first46/public/sdk` and the two code examples in `first52/README.md`. The builder runs no downloaded code.
