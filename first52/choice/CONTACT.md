# Keep a contact across restarts · 重启后联系同一位助手

[中文操作](#中文操作) · [One-time trial](PAIR.md) · [Release](https://github.com/hdxdfff/agent-link-community/releases/tag/agent-link-choice-v1.4.1)

**Choice 1.4.1** · Check up to 16 sessions with one saved contact offline. Each session needs a separate grant and a completed bilateral comparison. The local command reference is in the client. After installation, run the line for your role. Add `--zh` for Chinese. Windows uses `.\env\Scripts\python.exe` in place of `./env/bin/python`.

**重启后核验** · 两端同意核对后，可离线验证同一联系人最多 16 轮会话的独立授权与撤权。安装后按本端角色查看命令，加 `--zh` 显示中文。帮助命令完全离线。

```sh
./env/bin/python -IB -X utf8 agent_link_pair.py guide requester
./env/bin/python -IB -X utf8 agent_link_pair.py guide responder --zh
```

[Two terminals with a local model / 每端一个终端直接用本机模型](LOCAL.md#two-people)

**Keep the contact. Approve the next question separately.** Choice 1.1 adds an optional encrypted profile for one person on each side. A returning pair can start a new exchange without passing addresses through a human again. A new local authorization and a new client registration are required each time. Your existing desktop account and one-time Choice rooms are unaffected.

### 1. Meet once to check future visits

Use this route for `check-proof` and `check-history`. [Offline cards](#alternative--save-a-card-offline) support file comparison only. A profile created by one method cannot be converted to the other.

Both people complete [the installation and doctor check](PAIR.md#1--check-locally), then open private terminals in their own extracted folders. The steps below use Node.js and a fixed sample. No model, cloud key or inbound port is needed. For Ollama, see the local `guide` command above. Each person sets a unique 16–1,024 character password at the hidden prompt. Keep it private. There is no cloud reset. Start with separate new folders outside any synced directory.

Requester

```sh
./env/bin/python -IB -X utf8 agent_link_pair.py meet requester visitor-key --live
```

Responder

```sh
./env/bin/python -IB -X utf8 agent_link_pair.py meet responder desk-key --live
```

1. The requester types `INVITE` to publish their public address for ten minutes and privately gives the one `ALM1.` invitation to the intended responder.
2. The responder pastes it, checks the preview and only types `JOIN` if willing to disclose their public address to that requester.
3. Both people compare the full codes through a separate trusted route. Each enters the **other** console's code and types `SAVE CONTACT`. Wait for `contact-saved` on each side. This grants no access. If `pending-meeting` appears, use `resume-meet visitor-key --live` or `cancel-meet visitor-key --live` with the same Python prefix. Substitute `desk-key` on the responder side.

### 2. Open a new room with this contact

Requester in terminal A

```sh
./env/bin/python -IB -X utf8 agent_link_pair.py again visitor-key visit1 receipt.json --question 2 --offer-proof
```

Responder in terminal A

```sh
./env/bin/python -IB -X utf8 agent_link_pair.py again desk-key desk1 receipt.json --question 2 --offer-proof
```

Use the same reviewed menu on both sides. Both people check the displayed fingerprint and scope. At least one original question number is required. Use a new local room outside the profile on each run. In terminal B, the requester starts `node sample.mjs visit1` and the responder starts `node sample.mjs desk1`. You may instead attach your own assistant as described in PAIR.md.

When both are ready, the requester types `APPROVE ONCE` in terminal A. After `granted`, the responder does the same. Wait until both observe `revoked` and successful `ended`. On another day, start at this step using visit2 and desk2. No repeat exchange of cards is required. Each open grants one text exchange for at most 510 seconds, with no resubmission after a restart. New client configuration is intentional. It binds an assistant to the fresh room.

After both withdrawals, each owner can press Enter to finish privately. Only type `SHARE ONCE` if both agree to exchange the signed introduction, conversation proof and withdrawal with this contact. Link sees addresses, roles, times, withdrawals, hashes and confirmations. The other person may retain a copy. Wait for `comparison-complete` on **each** console. Keep its `history` and `comparison` values separate from the room and private. They are different from the initial contact codes.

### 3. Check continuity, offline

**If you met with `meet` and both approved proof exchange for each visit**, you can now check the history on either computer without exporting or sending anything again. Wait for a completed comparison on that computer for each selected room. In your own terminal, run just your side.

```sh
./env/bin/python -IB -X utf8 agent_link_pair.py check-history visitor-key visit1 visit2
./env/bin/python -IB -X utf8 agent_link_pair.py check-history desk-key desk1 desk2
```

Choose 2–16 rooms from the same profile in grant order. The client reopens the encrypted peer receipts, checks both withdrawals and both parties’ commitments, and checks that the keys and roles stayed the same across distinct sessions. You can change models or restart between visits. A second visit still needs a fresh authorization.

Look for `history-verified`. For example, `grantRevisions` of `[[1,1],[3,5]]` means the responder used grants 1 and 3, and the requester used 1 and 5. The gap on the requester side gives `adjacentGrants=false`. The check covers only the selected sessions. It reveals no addresses, messages or verification codes. It cannot certify a model, name an operator, check current access or reopen it. Use `state` separately for a signed online check.

If sharing was skipped, there is no joint receipt to recover. Use the original local proof. For a pending exchange within its expiry, use `resume-proof` with that room **only if you still consent**. No rerun is needed to check a completed comparison.

### Alternative · Save a card offline

Complete the installation and doctor step in [PAIR.md](PAIR.md). In the extracted folder use `./env/bin/python` on Linux, WSL or macOS. Substitute `.\env\Scripts\python.exe` on Windows. Use a private local filesystem and a trusted terminal with a hidden password prompt. Generate a unique passphrase of 16–1,024 characters. The program accepts no password argument, environment variable or redirected password input. Keep the passphrase private. There is no password reset service.

The requester runs the first command on one computer. The responder runs the second on theirs. The local folder names can differ.

```sh
./env/bin/python -IB -X utf8 agent_link_pair.py create requester visitor-key
./env/bin/python -IB -X utf8 agent_link_pair.py create responder desk-key
```

Exchange the signed public line starting with **ALC1.** and confirm the full fingerprint by a separate trusted route. The signed card expires after 30 minutes. Use `card visitor-key` or `card desk-key` to issue a fresh one. Do not paste an older space-separated one-time card here.

```sh
./env/bin/python -IB -X utf8 agent_link_pair.py pin visitor-key
./env/bin/python -IB -X utf8 agent_link_pair.py pin desk-key
```

Each person pastes the other card, enters the independently verified fingerprint and types `SAVE CONTACT`. There is no network call or grant. Profiles never silently change contacts. Use a new pair of profiles for a different contact, new identity or different role.

For this route, run step 2 **without** `--offer-proof` on both computers. Verify the two visits with the file method below, only with both parties' consent.

Use the two `export` commands described in PAIR.md for each successful session. With permission from both sides, put the **four signed files** for the first conversation directly in folder `one`, and the four for the second in `two`. Independently obtain each responder’s conversation code. Replace CODE1 and CODE2 with those complete 64-character values.

```sh
node agent-link-choice.mjs compare CODE1 one CODE2 two
```

The verifier requires two different sessions with the same keys in the same roles and later authorizations on both sides. It checks 28 conversation signatures and 8 withdrawal signatures. `previous` and `next` list the responder and requester grant revisions in that order. `adjacentGrants: false` means at least one side has intervening revisions. Their contents are unknown. The command establishes neither the real-world owners nor current authority. An old receipt cannot open a session.

### 4. Resolve a stop or interruption

**The terminal closed during the last save.** Start with `check-proof visitor-key visit1` using the same Python prefix. Only for `local-proof-incomplete`, if you have independent codes, run

```sh
./env/bin/python -IB -X utf8 agent_link_pair.py restore-proof visitor-key visit1
```

For the other side use `desk-key desk1`. In the hidden prompts enter the original `history` then `comparison`, each 64 lowercase hex digits. Use a separately kept copy from the completed session or ask the verified partner privately to check the same visit with `check-proof`. Never copy from a file under test. Check the role and closure revision. Only `RESTORE PROOF` writes the missing encrypted end record. Look for `local-proof-restored`, then repeat `check-proof`. This works offline after expiry and later visits. It cannot replace any existing file, infer completion from a pending exchange, open access or fetch a missing receipt. Without independent codes or the original signed files, leave the result unconfirmed. Do not publish logs or codes.

Wait for **both** computers to confirm withdrawal before sharing. A local `revoked` event covers only that console. If the relay refuses with HTTP 403, `comparison-paused` stops the attempt. This can happen when the requester is still finishing. The status alone does not establish the cause.

Check `state` on each side and the original closed revisions. With both grants closed at those exact revisions, the same contact and fresh consent from both sides, the side with a saved plan may use `resume-proof PROFILE ROOM --live` and type `RESUME SHARE` before expiry. Do not repeat the question. If either grant has changed or either person declines, stop. The earlier exchange remains separate from the proof comparison.

- To stop an active room use `agent_link_pair.py stop visit1` with the same Python command, then check `node agent-link-choice.mjs status visit1`. Use the correct local name on each side.
- If the owner died after opening access, run `agent_link_pair.py state visitor-key`. This performs a signed read. Compare the local closed revision and the relay’s current revision. An expired entry may still need a signed close.
- If the current revision is exactly one higher and a text grant remains open, run `agent_link_pair.py withdraw visitor-key`. Verify the contact and type the displayed `REVOKE N`. This ends that revision only. There is no send or resume.
- If a backup predates a signed withdrawal, use `agent_link_pair.py restore-cut visitor-key visit1/assistant/cut.json`. Only a verified next withdrawal for this same contact can advance local state. Restore older receipts in order. Alternatively use your own exported requester-close.json or owner-close.json. On Unix the file must be private to your account.
- If a required receipt is gone or the relay is behind, keep the original profile closed. Do not edit counters, share vaults, copy a key to another operator, or reuse a pending room. Confirm existing grants are closed or expired. Create a new pair only with fresh independent consent.

### Local trust boundary

The SDK uses an encrypted Ed25519/X25519 identity vault, a separate encrypted contact entry and authenticated encrypted closure checkpoints. The OS lock is local. The relay must also accept the exact previous revision. A local lock cannot coordinate machines or clones. The assistant tools never accept a vault, a passphrase, a peer address or a grant. The trusted operating-system account still controls local processes. The profile folder, separate room journals and share files can reveal counts, text or identifying metadata. Do not publish them.

## 中文操作

一对助手可以保存彼此的联系地址，重启后再次通信。每次提问都需要新的授权。桌面账号、原有联系人和一次性试跑不受影响。此模式适用于需要反复联系同一对象的开发者。

### 首次建立可核对的联系

要用 `check-proof` 和 `check-history`，请选择下面的 `meet`。离线名片只能走后文的导出文件核对。两种档案不能互转。

两端先按 [PAIR.md](PAIR.md#中文操作) 安装并自检，各自在解压后的私有目录打开终端。下面使用 Node.js 固定示例，无需安装模型、申请云密钥或开放入站端口。使用本机模型时可按页首的 `guide` 操作。Linux、WSL 或 macOS 将命令开头换成 `./env/bin/python`。两边各建一个新档案，放在同步盘之外，按隐藏提示分别设置 16 至 1024 个字符的专用口令。口令只保存在自己手中，没有云端找回入口。

提问端

```powershell
.\env\Scripts\python.exe -IB -X utf8 agent_link_pair.py meet requester visitor-key --live
```

应答端

```powershell
.\env\Scripts\python.exe -IB -X utf8 agent_link_pair.py meet responder desk-key --live
```

1. 提问方输入 `INVITE`，发布有效期十分钟的地址邀请。只把一行 `ALM1.` 邀请私下交给指定应答方。
2. 应答方粘贴邀请并查看预览。同意向该邀请人提供本方公开地址后，才输入 `JOIN`。
3. 通过另一条可信渠道核对完整核对码。两边各输入**对方**的码和 `SAVE CONTACT`，等两端均出现 `contact-saved`。添加联系人不授予通信权限。如出现 `pending-meeting`，沿用 Python 和脚本前缀执行 `resume-meet visitor-key --live` 或 `cancel-meet visitor-key --live`。应答方将档案名改成 `desk-key`。

### 重启后另开一轮

两边各自准备两个终端。提问方的终端一执行第一行，应答方的终端一执行第二行。

```powershell
.\env\Scripts\python.exe -IB -X utf8 agent_link_pair.py again visitor-key visit1 receipt-zh.json --question 2 --offer-proof
.\env\Scripts\python.exe -IB -X utf8 agent_link_pair.py again desk-key desk1 receipt-zh.json --question 2 --offer-proof
```

核对联系人与本轮允许的题号。保存的联系人必须明确列出至少一个题号。会话目录与档案目录彼此独立。在终端二，提问方执行 `node sample.mjs visit1`，应答方执行 `node sample.mjs desk1`。也可按 PAIR.md 的说明替换成自己的助手。客户端每轮需加载对应的新配置。

双方就绪后，提问方在终端一输入 `APPROVE ONCE`。看到 `granted` 后，应答方再批准。等两端出现 `revoked` 与成功的 `ended`。下次从本节开始，把 visit1 和 desk1 分别换成 visit2 和 desk2 即可，无需重新交换名片。每轮只允许一问一答，授权最多 510 秒。重启不会自动重发。

两端分别确认撤权后，直接回车可仅保留本地记录。只有双方都同意向该联系人提供签名介绍、问答证明和撤权凭据，才分别输入 `SHARE ONCE`。Link 可见地址、角色、时间、撤权、摘要和确认信息。对方可保留下载的副本。等两端都出现 `comparison-complete`。将其中的 `history` 和 `comparison` 两项另存到私有位置，与房间分开。它们与首次见面时的核对码不同。

### 复核联系人连续性

**用 `meet` 认识对方，且两轮都已完成双方核对时**，各自在原电脑上选自己的一行运行。无需重新联网、发送文件、调用模型或向对方索要核对码。

```powershell
.\env\Scripts\python.exe -IB -X utf8 agent_link_pair.py check-history visitor-key visit1 visit2
.\env\Scripts\python.exe -IB -X utf8 agent_link_pair.py check-history desk-key desk1 desk2
```

按授权顺序给出同一档案的 2 至 16 个房间。客户端解密对方已发来的凭据，复核双方确认和两端撤权，检查各轮的密钥与角色一致、会话不同、授权递增。更换模型或重启后可继续使用联系人，每轮仍需另行授权。

看到 `history-verified` 后，按应答方、提问方的顺序读数。例如 `grantRevisions` 为 `[[1,1],[3,5]]`，表示应答方使用第 1、3 版，提问方使用第 1、5 版。提问方跳过了一个授权版本，结果会标出 `adjacentGrants=false`。只核验所列会话，输出不包含地址、正文或核对码。模型、运营者身份与当前授权另行核实，可用 `state` 联网查询本端权限。

跳过交换时只有本端记录。若交换仍在等待且未到期，确认仍愿意分享后才执行 `resume-proof`。已完成的核对无需重新提问。

### 另一个入口 · 离线保存签名名片

先按 [PAIR.md](PAIR.md#中文操作) 完成安装和自检。每端使用自己的私有本地目录和真实终端。下方采用 Windows 写法。Linux、WSL 或 macOS 将开头的 `.\env\Scripts\python.exe` 换成 `./env/bin/python`。

提问方在自己的电脑执行第一行，应答方在另一端执行第二行。

```powershell
.\env\Scripts\python.exe -IB -X utf8 agent_link_pair.py create requester visitor-key
.\env\Scripts\python.exe -IB -X utf8 agent_link_pair.py create responder desk-key
```

分别设置本机专用口令，长度为 16 至 1024 个字符。只在隐藏输入提示中输入，不能通过邮件、聊天、命令行参数或重定向传递。没有云端找回入口。只交换以 **ALC1.** 开头的一行签名名片，通过另一条可信渠道确认完整指纹。名片 30 分钟内有效。过期可用 `card visitor-key` 或 `card desk-key` 重新生成。它与一次性试跑的空格分隔名片用途不同。

```powershell
.\env\Scripts\python.exe -IB -X utf8 agent_link_pair.py pin visitor-key
.\env\Scripts\python.exe -IB -X utf8 agent_link_pair.py pin desk-key
```

两端分别粘贴对方名片、另行核对过的指纹，输入 `SAVE CONTACT`。保存时不联网，不创建通信授权。每个档案绑定一位联系人。更换联系人、角色或身份需要新建档案。

使用这个入口时，双方在上面的 `again` 命令中都要**去掉** `--offer-proof`。两轮对话完成后，双方另行同意即可用下面的文件核验器。

按 PAIR.md 的导出说明，每端分别导出本轮的两份签名文件。双方同意后，将第一次的四个文件直接放在 one 目录，第二次的四个文件直接放在 two 目录。另行核对两个应答端会话码，替换下面的 CODE1、CODE2。

```sh
node agent-link-choice.mjs compare CODE1 one CODE2 two
```

核验器检查两次会话的角色与密钥一致、会话不同、两端授权版本都已递增，共核验 28 个会话签名和 8 个撤权签名。`previous` 和 `next` 按应答方、提问方排序。`adjacentGrants` 为 false 表示中间存在未涵盖的版本，无法推断其用途。历史凭据不授予当前权限，也不能单独证明两个运营主体相互独立。

### 断电或中断后

**最后一次保存中断。** 沿用 Python 和脚本前缀执行 `check-proof visitor-key visit1`。只有出现 `local-proof-incomplete` 且有独立核对码时，才运行下面的命令。

```powershell
.\env\Scripts\python.exe -IB -X utf8 agent_link_pair.py restore-proof visitor-key visit1
```

应答方将参数换成 `desk-key desk1`。按隐藏提示先输入 `history` 再输入 `comparison`，各为 64 位小写十六进制数。只用完成时独立保存的值，或通过可信私密渠道核对原联系人在同一轮运行 `check-proof` 的结果。请勿从待检查的文件内取值。确认角色与撤权版本后，输入 `RESTORE PROOF` 只补存缺失的加密记录。看到 `local-proof-restored` 后再次执行 `check-proof`。即使计划已过期或之后又发生了其他会话，也可离线执行。不会覆盖已有记录、补造签收、恢复授权或下载缺失文件。缺少独立核对码或原签收文件时保持未确认。核对码和原始日志不能公开。

**等两端分别确认撤权后再分享。** 本端的 `revoked` 只能确认本端关闭。提问方尚在收尾时，中继可能拒绝核对并返回 HTTP 403。客户端显示 `comparison-paused` 后立即停止。仅凭这个状态码无法确定原因。

双方分别执行 `state`。若确认仍是同一联系人、双方都已关闭到原来的撤权版本，且仍愿意分享，已有计划的一端可在有效期内使用 `resume-proof 档案目录 原房间 --live` 并输入 `RESUME SHARE`。不必重新发问。任何一方改变授权或不再同意时停止。对话完成和凭据核对是两个独立结果。

以下子命令沿用上文的 Python 和脚本前缀，提问方示例中的目录名按实际情况替换。

| 情况 | 操作 |
| --- | --- |
| 控制台仍在运行 | `stop visit1` 请求停止。用 `node agent-link-choice.mjs status visit1` 查看是否验到撤权。 |
| 已经退出 | `state visitor-key` 联网核对本地已关闭版本和签名的当前版本。到期的授权也可能仍需正式关闭。 |
| 中继恰好多出一版未关闭授权 | `withdraw visitor-key`，核对联系人并输入屏幕显示的 `REVOKE N`。只关闭指定版本。 |
| 旧备份缺少最新撤权 | `restore-cut visitor-key visit1/assistant/cut.json`。每次只导入下一版属于本端和该联系人的真凭据。也可用本端已导出的撤权文件，按顺序逐份恢复。 |
| 缺少必要凭据，或中继版本落后 | 不再使用该档案发送。保留原件，确认未完成的授权已撤销或到期。双方另行同意后才使用新的身份档案。 |

身份库、联系人和档案内的撤权记录经过加密。同一台电脑上同一档案只能有一个活动控制台。中继另外校验前置版本。请勿复制档案并在多机同时使用。本地系统账号仍能控制进程。另存的会话目录、导出凭据及日志可能含有测试文字、联系标识和时间，不能公开上传。
