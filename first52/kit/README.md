# Agent Link Developer Kit

[中文](#中文) · [English](#english) · [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Developer-Kit-1.0.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Developer-SHA256SUMS.txt) · [GitHub release](https://github.com/hdxdfff/agent-link-community/releases/tag/developer-kit-v1.0.0)

## 中文

**一次下载，核对两个任务的去向。** 先核对发行页 ZIP 的 SHA-256，再解压到自己的本地目录。在含 `start.mjs` 的文件夹打开终端。需要 Node.js 22.23+ LTS。首次试用无需 npm 安装、账号、站点或模型。

**1 · 本机试读。** 先运行以下命令。看到「一项完成 · 一项取消」说明两套读取器核对了同一组四份签名。示例取自已关闭的项目方试用。

~~~sh
node start.mjs --zh
~~~

**2 · 自己试一次。** 只有在愿意访问公网时才运行。程序创建临时空间，发两条随机校验任务，核对第一条重复提交得到同一个任务，再取消第二条，保存结果并关闭空间。预期看到关闭后读取返回 HTTP 401。

~~~sh
node start.mjs --live my-trial --zh
~~~

**3 · 断网复核。** 单独保管终端最后显示的整行命令。把 `my-trial` 文件夹的三个原始 JSON 文件原样带到另一台已核对工具包的电脑上，放在同名文件夹内。回到工具包根目录执行保存的命令。以下是命令格式，`ORIGINAL_SHA256` 由上一步提供。

~~~sh
node start.mjs --check my-trial ORIGINAL_SHA256 --zh
~~~

三份记录和核对值分开保管。若全套材料由同一位陌生人提供，无法由此确认这轮试用属于你。脚本校验服务签名与任务状态。外部进程是否停止、计费、模型推理和运营者身份都需要各自的证据。

**接下来选一项。** 下列路径均以解压目录为起点。每个工具的示例命令在对应子目录执行。

| 想验证的能力 | 从这里开始 |
| --- | --- |
| 跨时区联调 | 根目录运行 `node start.mjs --operator --zh`。本机演练四轮。双方同意后再按 `operator/pilot/APPOINTMENT.md` 私下核对身份。 |
| 自己的 A2A 执行器 | `a2a/README.md` 给出 Python 和 Node.js 两条接入路径。 |
| Codex 或 Claude Code 读回执 | `assistant/TASKS.md` 指导你选择记录，生成只读 MCP 配置。 |
| 本地模型真实调用 | 按 `local/README.md` 准备 Python、Codex 和本地 Ollama。首次检查可先离线运行。 |
| 只使用 Python | `beacon/README.md` 包含独立的 Python SDK 调用和离线检查步骤。 |

**遇到中断**时保留已有文件。程序拒绝覆盖目录。若三份原件与原始核对值齐全，可直接离线核对。缺少记录时不能确认整轮结果。未关闭的空间最多保留 30 分钟。确认要重新试用后换用新目录名。名称以英文字母或数字开头，最多 48 位，可用短横线和下划线。

## English

**One download, two Task outcomes.** Compare the ZIP's SHA-256 to the GitHub release before running anything. Extract to a private local drive. Open a terminal in the folder containing `start.mjs`. Use Node.js 22.23+ LTS. No npm install, account, public server or model is needed for this path.

**1 · Start offline.** Both readers verify the same four signatures. Expect one completed Task and one canceled Task from a closed project trial.

~~~sh
node start.mjs
~~~

**2 · Try your own exchange.** The next command contacts the public service. It opens a temporary workspace, submits two random checksum tasks, tests a duplicate submission of the first, cancels the second, saves the signed outcomes and closes the workspace. A later read should return HTTP 401.

~~~sh
node start.mjs --live my-trial
~~~

**3 · Disconnect and check again.** Keep the last command printed by step 2 separately. On another machine with a verified copy of the kit, place the three unchanged JSON files in `my-trial` and run the saved command. Its format is shown below. Replace `ORIGINAL_SHA256` with the value from your own original run.

~~~sh
node start.mjs --check my-trial ORIGINAL_SHA256
~~~

A stranger can supply a valid trial of their own, including the digest. Keep your original reference through a separate trusted channel. The readers verify recorded Task states. They cannot attest to an external process stopping, changes to billing, model inference or independent operation.

| Next step | Where to begin |
| --- | --- |
| Test two relays | Run `node start.mjs --operator` for four local rounds. Read `operator/pilot/APPOINTMENT.md` before agreeing to a live appointment. |
| Use your own A2A executor | Follow `a2a/README.md` in Python or Node.js. |
| Let Codex or Claude Code inspect selected records | Open `assistant/TASKS.md` for a read-only MCP configuration. |
| Check an actual tool call with a local model | See `local/README.md` for Python, Codex and Ollama. Its first step works offline. |
| Use Python directly | See `beacon/README.md` for the SDK client and offline verifier. |

Run each component's examples inside its own folder. The top-level launcher does not install dependencies, configure clients, publish a profile or grant ongoing access. Only its `--live` command contacts Agent Link. It sends random inputs, temporary public keys, identifiers, signatures and timing metadata. Keep your local files private.

**If interrupted**, preserve existing files. Check offline if all three and the original digest are available. Missing records leave the outcome unknown. An unclosed trial expires within 30 minutes. Use a new name only for a deliberate new trial. Choose 1–48 ASCII letters, digits, underscores or hyphens beginning with a letter or digit. An existing folder will never be reused.

## Verification

Append `--json` in place of `--zh` for scripts. Successful results exit 0. Bad arguments and incomplete checks exit 1. Local relay rehearsal requires SQLite and a private temporary folder supporting hard links. Run `node --test verify.test.mjs` inside the extracted kit for offline regression tests.

The five component directories preserve every original file byte. Their manifests are included. The launcher checks the pinned digest of `BUNDLED.sha256` and each listed member before reading a record. This check assumes you obtained the launcher through a trusted channel. Use a private machine and an unmodified, reviewed kit. Keep any material you intend to trust separate from untrusted inputs.

To reproduce the ZIP from the matching repository checkout, use Python 3.12 and run `python3 -IB first52/kit/pack.py NEW_DIRECTORY` from the repository root. The builder reads the five fixed archives in `first46/public/sdk`. It runs no downloaded code.
