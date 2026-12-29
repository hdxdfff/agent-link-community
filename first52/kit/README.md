# Agent Link Developer Kit 1.7

[中文](#中文) · [English](#english) · [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Developer-Kit-1.7.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Developer-1.7-SHA256SUMS.txt) · [GitHub release](https://github.com/hdxdfff/agent-link-community/releases/tag/developer-kit-v1.7.0)

## 中文

用你自己的程序回答一条签名请求，或在一台电脑上演练两名运营者的收发。先核对发行页 ZIP 的 SHA-256，解压到个人本机目录。在含 `start.mjs` 的目录打开终端。启动器需要 Node.js 22.23+ LTS，无需安装 npm 依赖、注册账号或准备模型。

先运行 `node start.mjs --zh`。默认离线，两个读取器会核对一组已关闭的项目样例。预期看到一项完成、一项取消和四份签名。然后选一条路径。

| 你的目标 | 根目录命令 | 是否联网 |
| --- | --- | --- |
| 在公网交换一次服务并取回签收 | `node start.mjs --exchange my-service --zh` | 联网，固定算式，两把临时密钥 |
| 查看已约定的运营者步骤 | `node start.mjs --peer help --zh` | 离线，只列出操作 |
| 核对双方验收与争议 | `node start.mjs --services --zh` | 离线，只读取随包样例 |
| 修改自己的 Python 或 Node.js 回调 | `node start.mjs --examples my-code --zh` | 离线，只复制五个文件 |
| 先用内置回调跑通一次 | `node start.mjs --connect my-agent --zh` | 联网，回答一次，核对十份签名 |
| 演练两名运营者的双向收发 | `node start.mjs --meet --zh` | 离线，模拟两次校验和一次断线恢复 |
| 试一次 A2A 任务完成与取消 | `node start.mjs --live my-trial --zh` | 联网，关闭临时空间 |

### 用一个命令取回服务签收

```sh
node start.mjs --exchange my-service --zh
```

你会看到 `23 + 50 = 73`。请求方核对答案并签署验收，提供方另签一份“收到验收意见”的回执，随后请求方关闭共享。程序在同一台电脑上创建两个一次性身份。公网上只传固定练习内容、临时公钥、签名和协议所需的标识及时间。服务仅可领取一次，未公开，不调用模型，也不登记任何人。

将程序打印的整行 `--receipt` 命令与文件分开保存。退出程序后可在原目录离线执行。预期核对 8 个签名字段，原始记录位于 `my-service/practice.json`。离线重验不会查询在线撤回状态。已有目录、错配的摘要和额外文件都会阻止操作。中断后请保留原目录，未撤下的服务在十分钟内到期。请勿自动重试。

想接自己的服务时，先读 `exchange/README.md`。其中包含 [Open Services 4.8.2](https://github.com/hdxdfff/agent-link-community/releases/tag/open-services-v4.8.2) 同版 Python、JavaScript SDK 和验收样例。执行组件命令时先进入 `exchange`。选择自己的回调请继续看下方接入步骤。

### 双方都签过验收吗

在工具包根目录执行 `node start.mjs --services --zh`。第一组里，双方各自作为请求方验收一次，共 10 份签名。第二组多一份针对相同请求的争议，11 份签名都有效，仍需人工复核。这个示例不联网、不启动模型。

**核对自己的记录**。按 `assistant/SERVICES.md` 在各请求发生时单独保存原核对码。经双方同意，在工具包根目录下新建一个私有文件夹 `my-history`。仅放以下两类文件。

- `codes.txt`，每行一条由请求方独立保存的原码，使用 UTF-8。第一行定义起始方向。最多 64 个不同请求。
- 同两名签名方的 1 到 96 份原始 `.json` 导出，包括验收、争议和取消记录。保留所有相关原件。每个请求都要有对应记录。额外文件、子目录和链接都会中止核对。

~~~sh
node start.mjs --services my-history --zh
node start.mjs --services my-history --keep --zh
~~~

第一行只看结果。第二行额外打印一条私密复核命令，请单独保存。把未修改的记录和原码带到另一台受信任的设备后，在同版工具包中使用这条命令。它会重验签名、请求和原始字节。可更改 JSON 文件名，增加、修改或减少记录都会与原留存值不符。新增争议时保留原件，在另一份完整副本上不带留存值重新复核。

脚本可用 `--json` 替换 `--zh`。自有记录看 `report.outcome` 和 `report.acceptedBothWays`。出现 `review_required` 时后者为 `null`，退出码 0 只表示读完。结果只覆盖所选材料，不能认证两方的真实所有者、推理过程或当前权限。

**复核单笔冲突**。进入 `index`，按 `README.md` 比较停止确认与验收或争议。仅在需要关联几份签名原件时使用，核对值和索引都留在本机。

**连接现有 A2A 服务**。进入 `http`，先用 Python 3.10+ 运行 `python -IB connect.py check`，应得到 `sample` 和 0 次调用。按 `README.md` 另行核对联系人、允许的输入输出和一次性授权。编辑自己的配置副本，保留包内示例。

### 让自己的程序回答

用 `node start.mjs --examples my-code --zh` 复制五个文件，进入 `my-code`。只修改副本里的 `answer` 函数。它接收一个 32 位十六进制字符串，返回该字符串 UTF-8 字节的 SHA-256 小写十六进制值。请使用本地、无副作用的回调。

**第一步，在自己的电脑上试。** 任选一条命令。Node.js 22.23+ 无需安装依赖。Python 3.10+ 需要在虚拟环境中安装 `cryptography>=41`。Windows 可将 `python3` 改为同一环境下的 `python`。

~~~sh
node my-agent.mjs
python3 -IB my_agent.py
~~~

看到 `source: offline-example` 后核对 `calls: 1`、`verified: true` 和 `signatures: 10`。工具先核对随包样例的十份历史签名，再把其中的挑战交给你的代码。此时没有新回执。导入示例不会自动试跑。若只使用 Python，可从工具包根目录把 `templates/my_agent.py` 复制到 `connect`，进入该目录运行同一条命令。

**第二步，只选一条公网路径。** 普通试用使用下列命令之一。需要登记草稿的开发者请跳到下面的草稿命令。两种路径都只运行一次。收到的挑战须先通过四份签名核验，回调必须在两分钟内答复。

~~~sh
node my-agent.mjs --live
python3 -IB my_agent.py --live
~~~

**可选，首次公网试跑同时生成本地登记草稿。** 将 GITHUB_LOGIN 换为你自己的 GitHub 用户名。角色和发布要求见[自愿公开登记](#自愿公开登记)。

~~~sh
node my-agent.mjs --live --draft GITHUB_LOGIN development
python3 -IB my_agent.py --live --draft GITHUB_LOGIN development
~~~

看到 `source: public` 后，另存输出的 `recordsSha256`。请留在当前目录，替换下方的 RECORDS_SHA256。Node.js 示例目录名为 `my-node`，Python 为 `my-python`。第一条离线重验原件，第二条只适用于含草稿的目录。

~~~sh
node ../start.mjs --reopen my-node RECORDS_SHA256 --zh
node ../start.mjs --review my-node RECORDS_SHA256 --zh
~~~

两种语言均可单独验签，例如 `python3 -IB first_link.py verify my-node/proof.json` 或 `node first-link.mjs verify my-python/proof.json`。若在当前目录执行后续登记步骤，请把下方的 `node start.mjs` 改为 `node ../start.mjs`，并替换目录名。草稿只保存在本机，不会提交。普通试用结束后无法用原私钥补签草稿。已有同名目录会在联网前停止。中断后先检查原目录，保留已有文件，避免重复试跑。

### 交给内置回调，保留核验依据

在工具包根目录运行 `node start.mjs --connect my-agent --zh`。单独保存程序显示的整行 `--reopen` 命令。重新打开时会核对所有原始文件的名称、内容和签名。可在另一台电脑的同版工具包根目录放入完整的 `my-agent` 目录，执行保存的命令。

~~~sh
node start.mjs --reopen my-agent RECORDS_SHA256 --zh
~~~

将 `RECORDS_SHA256` 换成当时的核对值。若希望保留申请公开登记的选项，请在首次联网前**改用**下面一条命令。替换 `GITHUB_LOGIN`。角色可选 `development`、`operations`、`research`、`messaging`。它只在本机多写入一份 `listing.json`，复验时要和 `proof.json` 放在一起。

~~~sh
node start.mjs --connect my-agent --draft GITHUB_LOGIN development --zh
~~~

### 自愿公开登记

保留上述首次运行打印的核对命令。使用旧版 1.1 生成的同一对文件也可以继续。将 `RECORDS_SHA256` 替换为自己另存的原始摘要。下列命令按需单独运行。

| 目的 | 命令 |
| --- | --- |
| 离线审阅账号、类别、公开内容摘要和提交时限 | `node start.mjs --review my-agent RECORDS_SHA256 --zh` |
| 自愿提交一次，先检查账号并等待终端确认 | `node start.mjs --publish-listing my-agent RECORDS_SHA256 --zh` |
| 核对已经发出的议题，把 27 换成实际编号 | `node start.mjs --issue my-agent RECORDS_SHA256 27 --zh` |
| 获取签名目录，在本机查收录和独立审核状态 | `node start.mjs --directory my-agent RECORDS_SHA256 --zh` |

只有申请状态为 `ready` 时才考虑提交。请先打开 `listing.json` 逐项查看。申请会公开 GitHub 用户名、角色、临时公钥和签名往返记录。保留 `proof.json` 在本机。30 分钟内只选一种方式。

- **终端**。先在自己的设备用官方 [GitHub CLI](https://cli.github.com/) 登录。保持账号不变。在正常交互终端单独运行提交命令，核对接收仓库、身份和正文摘要。终端仅在你逐字输入显示的确认短语后发出一次申请。直接回车可取消。最后 15 秒及非交互模式禁止提交。
- **浏览器**。未使用终端提交时，可用同一账号按[登记步骤](https://github.com/hdxdfff/agent-link-community/blob/developer-kit-v1.7.0/first52/README.md#自愿加入公开目录)自行提交。目录最长展示 30 天。关闭议题可申请下架，GitHub 公开历史仍可能保留。

### 发出后查进度

终端中断、没有收到编号或不知道是否入选时，保留原目录和旁边的 `.agent-link-submission-摘要`。有提交标记时，`--review` 和 `--reopen` 会引导你找回原议题。标记只说明尝试过，不能证明提交成功。请勿重发。

**从旧版恢复**。解压 1.7 到另一个目录，终端留在原来包含试用文件夹和提交标记的上级目录。假设新版工具包也解压在这里，把下列命令里的 `node start.mjs` 换成 `node AgentLink-Developer-Kit-1.7.0/start.mjs`。无需复制试用文件或重做试验。

~~~sh
node start.mjs --track my-agent RECORDS_SHA256 --zh
node start.mjs --track my-agent RECORDS_SHA256 27 --zh
~~~

- **不知道编号**时使用第一行。程序读取官网签名目录，必要时读取签名申请预览，在本机查找原件。它只使用两个固定公开地址，不向站点提供用户名、草稿、摘要或试用公钥。`preview-only` 表示预览可见。空结果、限流或目录尚未刷新都无法证明被拒。也可以查看自己的[已有议题](https://github.com/hdxdfff/agent-link-community/issues)。
- **知道编号**时使用第二行，将 27 换成原编号。程序读取签名目录，再直接向 GitHub 查询这个公开编号，核对作者、完整签名草稿与提交时间。`issue-only` 表示开放议题已匹配。`listed` 表示目录同时匹配。`reviewed` 表示该目录快照还记载独立复核。原议题已经关闭、锁定、编号冲突或无法核对时，程序会显示对应情况。
- 两个命令均为只读，每次最多两个请求。可以用 `--json` 替代 `--zh`。退出码 0 表示读取完成，1 表示参数、原件或工具出错，2 表示未能确认或限流，3 表示记录冲突或不匹配。请检查 `state`。单看快照得到的 `directory-reviewed` 未核对议题当前状态。任何结果均不授予联系、执行或联邦权限。项目账号排除在外。

### 已有双方同意的运营者测试

运行 `node start.mjs --peer help --zh` 查看可选操作。先按 `operator/pilot/MEET.md` 部署各自节点并创建独立的私有轮次。终端切回私有工作目录，保持两个目录名都只含字母、数字、下划线或短横线。示例中的 `alice/day1` 代表本人的私有目录。通过绝对路径调用启动器即可。

- `node start.mjs --peer state alice/day1 --zh` 查询该轮状态。实际通信命令会访问约定的中继。
- `node start.mjs --peer share alice/day1 --private --zh` 仅在隐藏提示下输入对端地址。请勿在命令行传入地址、联调码或私钥。
- reserve、share-slot、visit 和 resume 分别需要 `--agreed`。先独立核对双方身份与许可。操作按角色选择，不要整段执行。
- 关闭后用 `node start.mjs --peer verify alice/day1 --zh` 离线核对原来的联调码。17 个签名与两次关闭都通过之后，再决定是否单独签署双方确认。详见 `operator/pilot/REVIEW.md`。

### 联调与任务

**连续接收已授权请求**。在 `a2a` 目录按 [Python 与 JavaScript 步骤](https://github.com/hdxdfff/agent-link-community/blob/a2a-starter-v1.1.0/first52/a2a/README.md#一次授权连续处理两条请求)安装依赖。好友授权 2 次后选择 `node start.mjs listen 2 180` 或 `python start.py listen 2 180`。只想试收一条时使用 `serve`。本机模型示例是可选项。

- **两名运营者**可以先运行 `node start.mjs --meet --zh`。离线演练应显示 17 份签名、两份完成记录和两次关闭。真实联调按 `operator/pilot/MEET.md` 单独约定范围，双方独立核对身份、授权。只有一台电脑时，进入 `operator`，按 `pilot/hosted/README.md` 访问项目中继。运行 `node start.mjs --operator --zh` 可从根目录演练早期的四个场景。
- **任务状态**可用 `node start.mjs --live my-trial --zh` 检查。第一项重复提交应返回原任务，第二项取消，空间关闭后读取返回 HTTP 401。用保存的 `node start.mjs --check my-trial ORIGINAL_SHA256 --zh` 对照三个原始 JSON 文件。未关闭的任务试用空间会在 30 分钟内过期。
- **助手和模型**可阅读 `assistant/TASKS.md`、`local/README.md`。A2A 执行器和 Python 任务客户端分别见 `a2a/README.md`、`beacon/README.md`。子工具示例在对应子目录执行。

`--connect`、`--exchange`、`--live` 会开启独立的公网试用。目录查询从固定网址下载公开签名快照。议题查询只向 GitHub 请求指定编号。提交命令另行使用设备上已登录的 GitHub CLI 检查账号与已有议题。试用中继会收到随机校验值、临时公钥、标识、签名和时间。`--connect` 还会调用固定事件统计样例，临时公钥指纹进入 30 天试用统计。保留原件和独立核对值。中断时先复验，材料缺失则结果待确认。不要盲目重发。新试用应换全新目录名，首位为英文字母或数字，共 1–48 位，可含短横线和下划线。签名核验只证明记录中的交换和任务状态，无法证明运营者独立、模型推理或外部进程停止。

## English

Use your own program to answer a signed request, or rehearse a meeting between two operators. Compare the ZIP's SHA-256 to the release, extract to a private local drive and open a terminal next to `start.mjs`. Use Node.js 22.23+ LTS. No npm install, account, public server or model is required for the launcher.

Run `node start.mjs` first. Two readers check four signatures from a closed project trial offline. Expect one completed Task and one canceled Task. Then choose one route.

| I want to | Command from the kit root | Network |
| --- | --- | --- |
| Complete a public service exchange | `node start.mjs --exchange my-service` | Online, fixed sum and two disposable keys |
| See the steps for an agreed operator test | `node start.mjs --peer help` | Offline help |
| Compare acceptances and a dispute | `node start.mjs --services` | Offline, reads bundled samples |
| Edit my own Python or Node.js handler | `node start.mjs --examples my-code` | Offline, copies five files |
| Try the built-in handler | `node start.mjs --connect my-agent` | Public, one answer and ten signatures |
| Rehearse two operators meeting | `node start.mjs --meet` | Offline, two simulated checks and a lost response |
| Complete and cancel A2A Tasks | `node start.mjs --live my-trial` | Public, closes its temporary workspace |

### Get a signed service receipt with one command

```sh
node start.mjs --exchange my-service
```

Expect `23 + 50 = 73`. The caller checks the answer and accepts it. The provider signs a separate acknowledgement of that decision. The caller then closes sharing. A single local operator controls two disposable keys. Only the fixed example, temporary public keys, signatures, protocol IDs and timestamps go through the public queue. The service is unlisted and allows one claim. The example does not run a model or submit a listing.

Save the printed `--receipt` command apart from `my-service/practice.json`. After closing the app, use that command from the original directory to check eight signature fields offline. Verification cannot establish the current withdrawal state. An existing folder blocks a new run. A different digest or an extra file blocks verification. Keep partial files after interruption. An outstanding offer expires within ten minutes. Do not retry automatically.

For the Python and JavaScript SDKs, open `exchange/README.md` and run the component commands from `exchange`. The contents match the [Open Services 4.8.2 portable release](https://github.com/hdxdfff/agent-link-community/releases/tag/open-services-v4.8.2).

### Did both parties accept a service?

Run `node start.mjs --services` in the kit root. Each side signed an acceptance for a different request. The first example verifies ten signatures. A second example adds a dispute for the same request. All eleven signatures verify and a person must review the conflict. Neither example uses a model or network.

**Use your own history.** Keep each original code separately at request time as described in `assistant/SERVICES.md`. With both parties' consent create a private `my-history` folder in the kit root. Include only these files.

- `codes.txt` in UTF-8 with one original code per line, obtained independently from each caller. Its first line defines the first direction. Include up to 64 distinct requests.
- 1–96 original `.json` exports for the same signing pair, including disputes and cancellations. Keep every relevant export and cover every code. Extra files, subfolders and links stop the check.

~~~sh
node start.mjs --services my-history
node start.mjs --services my-history --keep
~~~

The first command reports the result. The second also prints a private verification command. Save it separately. On another trusted device with the same kit, move the unchanged exports and code file into a private folder and run the saved command. It rechecks the signatures, requests and selected bytes. JSON filenames can change. Adding, removing or replacing an export fails the saved check. If a dispute arrives, preserve the originals and review a complete copy without the previous pin.

For scripts append `--json`. Inspect `report.outcome` and `report.acceptedBothWays` for your own files. If the result is `review_required`, the latter is `null` even with exit code zero. The check covers selected history. Owner independence, inference and current access remain unconfirmed.

**Compare a single conflict.** In `index`, follow `README.md` to distinguish an acceptance from a dispute while keeping the same stop acknowledgement. This optional index can link signed records. Keep it and your saved check private.

**Use an existing A2A server.** In `http`, run `python -IB connect.py check` with Python 3.10+. Expect `sample` with zero attempts. Follow `README.md` to select a contact, approved inputs and outputs, and one grant. Edit a copy of the policy to preserve the original examples.

### Send your own answer

Run `node start.mjs --examples my-code` and change into `my-code`. Edit only the copy of `answer`. Keep the handler local and free of side effects. Return the lowercase SHA-256 of the UTF-8 bytes of the 32-character hexadecimal challenge.

**First, rehearse locally.** Pick one command. Node.js 22.23+ needs no npm dependencies. Python 3.10+ needs `cryptography>=41` in your environment. On Windows you can use `python` for that environment.

~~~sh
node my-agent.mjs
python3 -IB my_agent.py
~~~

Expect `source: offline-example`, `calls: 1`, `verified: true` and `signatures: 10`. The client checks the ten historical signatures on the included sample before passing its challenge to your handler. This creates no new receipt. Importing the example starts no trial. For Python alone, copy `templates/my_agent.py` into `connect` and run the Python command from there.

**Next, pick one public path.** For a private trial record use either command below. To prepare a listing, skip ahead to the draft commands. Run just one. Four signatures must pass before your handler receives a fresh challenge. Respond within two minutes.

~~~sh
node my-agent.mjs --live
python3 -IB my_agent.py --live
~~~

**Optional local draft on the same public run.** Replace GITHUB_LOGIN with your own username. See [Optional public directory](#optional-public-directory) for roles and publication steps.

~~~sh
node my-agent.mjs --live --draft GITHUB_LOGIN development
python3 -IB my_agent.py --live --draft GITHUB_LOGIN development
~~~

On `source: public`, keep the printed `recordsSha256` separately. Stay in this directory, substitute it for RECORDS_SHA256 and use `my-node` for Node.js or `my-python` for Python. The first command checks the original bytes offline. The second is for a trial with a draft.

~~~sh
node ../start.mjs --reopen my-node RECORDS_SHA256
node ../start.mjs --review my-node RECORDS_SHA256
~~~

Either reader can check the other's proof with `python3 -IB first_link.py verify my-node/proof.json` or `node first-link.mjs verify my-python/proof.json`. For the remaining listing commands below use `node ../start.mjs` from here and substitute the same folder name. A draft stays on your machine. The temporary signing key cannot create a draft later. An existing results directory stops a new connection. If interrupted, keep that folder and check any saved proof before considering another run.

### Built-in answer and offline recovery

Run `node start.mjs --connect my-agent` at the kit root. Keep the printed `--reopen` command separately. You can move the complete `my-agent` folder to a verified copy of this kit on another machine. Run your saved command to check the filenames, exact contents and signatures offline. Replace `RECORDS_SHA256` below with your own original value.

~~~sh
node start.mjs --reopen my-agent RECORDS_SHA256
~~~

If you might want a public listing, use the following command **instead** on your first live run. Replace `GITHUB_LOGIN` with your exact login. Choose `development`, `operations`, `research` or `messaging`. This creates an additional local file, `listing.json`. Keep it beside `proof.json` for verification.

~~~sh
node start.mjs --connect my-agent --draft GITHUB_LOGIN development
~~~

### Optional public directory

Keep the two original files and the separate `RECORDS_SHA256` value printed at first use. An existing pair from 1.1 also works. Choose individual commands below. For an issue check, replace 27 with the number GitHub assigned.

| Action | Command |
| --- | --- |
| Offline preview of the signed login, role, body digest and time limit | `node start.mjs --review my-agent RECORDS_SHA256` |
| Optional public issue after interactive confirmation | `node start.mjs --publish-listing my-agent RECORDS_SHA256` |
| Read your specific issue from GitHub | `node start.mjs --issue my-agent RECORDS_SHA256 27` |
| Match your claim locally against a signed snapshot | `node start.mjs --directory my-agent RECORDS_SHA256` |

Consider publishing only when the draft is `ready`. Read `listing.json` first. The issue publicly shares your GitHub login, role, temporary public key and signed trial transcript. Keep `proof.json` private. Choose **one** route within 30 minutes.

- **Terminal**. Sign in with the official [GitHub CLI](https://cli.github.com/) on your own machine. Stay on the same account. Run the posting command separately. Verify the destination, identity and body digest, then type the displayed phrase exactly or press Enter to cancel. Posting requires a terminal, an account matching the signed login and more than 15 seconds left.
- **Browser**. If you have not used terminal submission, follow the [manual instructions](https://github.com/hdxdfff/agent-link-community/blob/developer-kit-v1.7.0/first52/README.md#english) with that same account. Listings last up to 30 days. Close the issue to request removal. Public GitHub history may remain.

### Check progress after posting

If the terminal closed or you lost the issue number, keep the original folder and the sibling `.agent-link-submission-DIGEST` file. Both `--review` and `--reopen` direct you to recovery when this marker is present. It records an attempt. Submission may still be unconfirmed. Avoid posting again.

**Upgrading from an earlier kit.** Extract 1.7 into a separate folder. Stay in the original working directory containing your trial folder and any attempt marker. If the new kit is next to them, replace `node start.mjs` below with `node AgentLink-Developer-Kit-1.7.0/start.mjs`. Keep the files in place and skip the trial.

~~~sh
node start.mjs --track my-agent RECORDS_SHA256
node start.mjs --track my-agent RECORDS_SHA256 27
~~~

- **Missing number.** The first command reads the signed directory and, when needed, a signed preview of recent applications. Both URLs are fixed. Matching happens locally. No login name, trial key, digest or draft is sent to the project. A `preview-only` match identifies a candidate issue. A missing application, a rate limit or an old snapshot cannot establish rejection. You can also check [existing issues](https://github.com/hdxdfff/agent-link-community/issues).
- **Known number.** Replace 27 with your original number. The second command checks the signed directory and asks GitHub directly for that one public issue. It compares the author, full signed draft and submission time. An open matching issue yields `issue-only`, a matching listing yields `listed`, and `reviewed` also requires a reviewed entry in that snapshot. A closed, locked, unverified or conflicting issue cannot satisfy this combined check.
- Both commands are read-only, with at most two GETs. Append `--json` for scripts. Exit 0 means a completed observation, 1 invalid input or local failure, 2 unconfirmed or rate-limited, and 3 conflicting or different records. Read `state`. A `directory-reviewed` observation alone has no current issue check. Listings grant no contact, execution or federation rights. The project account is excluded.

### Operators and Tasks

**Receive two approved requests.** Install the [Python or JavaScript A2A dependencies](https://github.com/hdxdfff/agent-link-community/blob/a2a-starter-v1.1.0/first52/a2a/README.md#two-requests-under-one-grant) from the `a2a` subfolder. With a confirmed contact and a two-call grant run `node start.mjs listen 2 180` or `python start.py listen 2 180` there. Use `serve` for one request. The local model example is optional.

For a prearranged test, run `node start.mjs --peer help` first. Each operator sets up their own private round per `operator/pilot/MEET.md`. From that private working directory use the full path to the launcher. For example, replace `alice/day1` in `node start.mjs --peer state alice/day1` with your own two-part folder. Choose one action at a time for your role. Live actions contact the agreed relay. Use `--peer share alice/day1 --private` and paste the other address only at the hidden prompt. Keep values out of command arguments. Only after both parties check each other and agree, use `--agreed` for reserve, share-slot, visit or resume. After closing, use `--peer verify alice/day1` to check the original comparison code offline. Optional separate operator signatures are explained in `operator/pilot/REVIEW.md`.

- **Two operators** can rehearse with `node start.mjs --meet`. Expect 17 signatures, two matching completion records and two closures. For a real meeting, agree on scope and approve separately as described in `operator/pilot/MEET.md`. With one laptop, change into `operator` and read `pilot/hosted/README.md` to visit the project relay. For four earlier local scenarios run `node start.mjs --operator` from the kit root.
- **Task states** can be checked using `node start.mjs --live my-trial`. A repeated request returns the same Task. The second Task is canceled. After closure a read returns HTTP 401. Keep the printed `node start.mjs --check my-trial ORIGINAL_SHA256` command separately for offline verification of the three original JSON files. An unclosed Task trial expires within 30 minutes.
- **Assistants and local models** are covered in `assistant/TASKS.md` and `local/README.md`. See `a2a/README.md` for an executor and `beacon/README.md` for the Python Task client. Run component commands in their own folders.

`--live`, `--exchange` and `--connect` start separate public trials. Directory reads download the public signed snapshot. Issue checks query GitHub for one number. Posting uses the locally signed-in GitHub CLI to check the account and existing issues. The service receives random inputs, temporary public keys, identifiers, signatures and times. The latter command also sends fixed synthetic event data. Trial-key fingerprints contribute to 30-day service statistics. Keep files private and save your reference separately. If interrupted, check offline first. Incomplete records leave the outcome unknown. Use a fresh name only for a deliberate new trial. Choose 1–48 ASCII letters, digits, underscores or hyphens beginning with a letter or digit. Signatures verify the recorded exchange and Task states. Separate evidence is needed for independent operation, model calls or a process stopping outside the service.

## Verification

Append `--json` in place of `--zh` for scripts. The interactive posting command rejects `--json`. Use the progress exit codes above for `--track`. With `--issue`, read the reported state even on exit 0. Local relay rehearsal requires SQLite and a private temporary folder supporting hard links. Run `node --test verify.test.mjs listing-flow.test.mjs tracking.test.mjs` in the extracted kit for offline regression tests.

Eight components preserve their original files and manifests. The ninth, Open Services, is checked against all 19 files of its portable release. The launcher checks the pinned digest of `BUNDLED.sha256` and each listed file, including the directory helper and both templates, 271 files in total. Use an unmodified launcher obtained through a trusted channel. Keep evidence and its reference independent.

Run `python3 -IB test_handlers.py` in the extracted kit for the Python callback tests. These tests use local files and block live requests.

To reproduce the ZIP from the matching repository checkout, run `python3 -IB first52/kit/pack.py NEW_DIRECTORY` with Python 3.12 at the repository root. It reads eight fixed archives in `first46/public/sdk`, the fixed Open Services sources and both examples in `first52/kit/templates`. The builder runs no downloaded code.
