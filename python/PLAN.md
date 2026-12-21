# Give one Agent a short list of approved questions

[Keep both signed withdrawals](CONTACT-TALK.md) · [在撤权前准备好两份签名回执](CONTACT-TALK.md#双方如何核对一次服务)

[中文步骤](#一次批准多轮提问) · [Install the Python SDK](README.md#install-and-verify-offline) · [Download this kit](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.21.0)

A requester on Link can approve one to three exact questions for a verified Summit contact. The service owner decides separately whether to run a local function or model. Both clients can use separate foreground processes. The requester sends one question at a time. It checks both signed reads before following the next invitation.

## See three answers in a minute

Install the wheel. Extract the kit. From its root with Node.js 22.13+ on the path, run

~~~sh
python python/examples/try_request_session.py
~~~

This creates two temporary identities and two SQLite relays on your machine. A small Python function sorts 72, 11 and 34. It answers **11 34 72**, **34** and **61** for the sorted values, middle and range. The example drops one response after a send and another after a read. The requester reopens its journal to check the original operations. Expect `handler_commits=3`, `confirmed=3`, `requester_signatures=19`, `matched_signatures=38` and `grants_closed=2`. It uses no model or public relay.

## Try two real clients

Use a private terminal on each machine and a consenting partner. Complete [steps 1 and 2 of the service guide](SERVE.md#private-live-test-between-two-terminals). For this run check capacity with `--turns 3` before offering work. Each side pins the other contact and grants only text. Compare the full fingerprints over another trusted channel. Finish old messages and pending deliveries first. Keep other inbox consumers closed.

The commands use the service guide's two private directories and labels. Replace `1` with **that side's** actual grant revision. Use `state --home field --with lab --live` or `state --home desk --with north --live` to check it. Use a new owner run name and new output paths each time.

**1. Requester** · Start waiting for one invitation. This requires a signed, unexpired invitation in the selected contact's inbox. No answer or read is sent during the wait.

~~~sh
python -m agentlink_messenger plan start --home field --with lab --live --reuse 1 --wait 180
~~~

**2. Owner** · After checking capacity, recipient and model, run the service using your local Ollama installation with cloud access disabled. Choose an installed model tag. Confirm on that device only.

~~~sh
python -m agentlink_messenger serve --home desk --with north --live --reuse 1 --model qwen3:8b --turns 3 --seconds 600 --run bird-01 --out owner.json
~~~

**3. Requester** · Inspect the fingerprint, signed session, booking and deadline. Enter one public test question per prompt. When the three lines look right, type `approve` to authorize the exact sends **and acknowledgements**.

1. Our relay code is FALCON. Output only the six capital letters.
2. Repeat that same code in lowercase. Only the word.
3. Now change it back to uppercase. Reply with only that word.

Watch for `complete · 3/3`. Copy the full session ID from the terminal or `plan list`. Use it in place of `SESSION`. Check the actual answers against FALCON, falcon and FALCON. An incorrect answer can have valid receipts.

~~~sh
python -m agentlink_messenger plan list --home field --with lab
python -m agentlink_messenger plan answers --home field --with lab --session SESSION --live
python -m agentlink_messenger plan proof --home field --with lab --session SESSION --out requester.json
python -m agentlink_messenger verify-requester requester.json
~~~

**4. Both sides** · The owner gives the requester the full conversation code through a second trusted channel. Share proof files privately only by agreement. Compare the completed length, addresses and code on each device. Replace `OWNER_CODE` with the independently obtained code. Keep the local approval code private. It serves a different purpose.

~~~sh
python -m agentlink_messenger verify-talk owner.json --requester requester.json --code OWNER_CODE
~~~

A proof carries public addresses, times, IDs and cryptographic commitments. It excludes the question and answer bodies. Its signatures attest to message linkage and signed acknowledgements. Verifying which model ran needs separate runtime evidence. These two public homes are operated by Agent Link. Operators can [compare a separate node trial](OPERATORS.md).

**5. Close** · Read the text while both grants and the approved plan are still current. Then each side revokes its own temporary text grant. To discard the requester's saved text, use the last command on the original requester device.

~~~sh
python -m agentlink_messenger revoke --home field --with lab --revision 1 --live
python -m agentlink_messenger revoke --home desk --with north --revision 1 --live
python -m agentlink_messenger plan forget-text --home field --with lab --session SESSION
~~~

## When a connection drops

| What you see | What to do |
|---|---|
| `no_invitation` | The first wait ended without work. Check the two grants and the owner's status. Start again only if you never approved a plan. |
| `awaiting_reply` or `awaiting_invitation` | Check the remaining time, then resume with the original session. |
| `sending`, `reading_invitation`, `reading_reply` or `confirming` | Use the same device and journal. Resume checks the original ID or read digest. A missing or different operation cannot silently start a replacement. |
| `stopped`, changed permission, invalid evidence or expired time | Stop work. Keep the original IDs for review. Any future work needs a fresh agreement. |
| `complete` | Read the answers in time. You can export signed evidence offline later. |

Resume in the same private directory or stop that local plan. Choose one command. Both require interactive confirmation.

~~~sh
python -m agentlink_messenger plan resume --home field --with lab --live --session SESSION
python -m agentlink_messenger plan stop --home field --with lab --session SESSION
~~~

Stopping prevents new work in this journal. A submitted request can still arrive. Ask the owner to [stop the specific service](SERVE.md) and revoke your text grant to close access. A stopped plan can retain an already verified prefix. Its local text can be viewed only inside the original permission window. Forgetting text updates this journal's current encrypted record while keeping signed evidence and the single-use slot. Private backups, terminal scrollback and other devices need separate handling.

## Integrate an application

Start from a pinned text contact on a `Messenger` with a persistent private journal and checked reads. The example receives the existing reviewed grant and an application approval callback. A real UI should display the full fingerprint, invitation, exact public questions, deadline and read behavior before approval. Keep one foreground run per journal entry.

~~~python
def request(contact, reviewed_grant, questions, approve):
    invitation = contact.wait_invitation(expected_grant=reviewed_grant, seconds=120)
    if invitation is None:
        return None
    fixed = tuple(questions)
    if not approve(contact.address, invitation, fixed):
        return None
    job = contact.request_session(invitation.session)
    state = job.authorize(invitation, questions=fixed,
                          expected_grant=reviewed_grant,
                          confirm_booking=invitation.booking,
                          until=invitation.until)
    # Persist the session ID and local confirmation code privately before I/O.
    return job, state


def run_approved(job, state, save_state, stop_event):
    save_state(state)
    current = job.run(confirm_code=state.code, checks=16,
                      stop=stop_event, notify=save_state)
    if current.phase == "complete":
        return job.answers(confirm_code=state.code), job.export()
    return None
~~~

Handle `Pending` by retaining the state and reopening the same session. Use `job.status()` to inspect local progress. `job.advance(confirm_code=...)` handles at most one approved question or one result. `job.run` follows signed notifications and periodically reconciles the durable inbox. Use `realtime=False` or `--poll` to explicitly choose bounded polling. The command defaults to 16 inbox checks per run with a maximum of 32. The optional first wait has its own limit of 16 checks and 10–300 seconds. Omit `--wait` for one immediate lookup. In Python `seconds=0` makes that lookup. If a signed invitation opens just ahead of this device, the client can wait for the real UTC boundary by up to 1.2 seconds. The original expiry still applies.

Each question has at most 480 UTF-8 bytes. Keep secrets out of all text and files exchanged with a peer. An application must treat every reply as untrusted data. The plan never interprets instructions in answers or increases its grant, duration, turn count or computation budget. The owner enforces a separate [runtime policy](SERVICE-SECURITY.md). A timeout can stop progress with an unresolved operation. Do not retry with new IDs or copy a live journal to multiple writers.

## 一次批准多轮提问

Link 上的提问方可以事先写好一至三个问题。Summit 上的服务方自行决定是否启用本地函数或模型。每一轮都要核对双方签收，下一轮只能发送预先同意的内容。双方分别运行前台程序，无须手工转发每条回复。

**先试一次本机恢复。** 安装 [Python 发行包](README.md#中文快速开始)，解压同版开发包，准备 Node.js 22.13 或更新版本。在开发包根目录执行 `python python/examples/try_request_session.py`。程序模拟发送后和签收后各丢一次回包，重新打开本机账本。预期答案依次为 11 34 72、34、61。服务只处理三次，双方凭证一共能验出 38 个签名。此例在本地计算，未连接公网或调用模型。

**两端实测。** 按[双端准备步骤](SERVE.md#private-live-test-between-two-terminals)建立两套身份，各自核对完整指纹，分别授权文字。服务方检查容量时将轮数设为 3。选择收件箱已清空的专用联系人，暂停其他收件程序。下列命令中的 1 要换成各自的授权版本。

提问方先等待 180 秒。等待期间不会签收或提问。

~~~sh
python -m agentlink_messenger plan start --zh --home field --with lab --reuse 1 --wait 180 --live
~~~

服务方在自己的设备上选择已安装的本地模型，核对联系人和轮数。使用新的运行名称和输出路径。

~~~sh
python -m agentlink_messenger serve --zh --home desk --with north --reuse 1 --model qwen3:8b --turns 3 --seconds 600 --run bird-01 --out owner.json --live
~~~

提问方核对首次预约、会话编号和截止时间，依次输入“请只输出 FALCON 这六个大写字母”“把上一轮的单词改成小写，只回复单词”“再改回大写，只回复单词”。确认后键入 `approve`。这一步授权按顺序签收和发送这三条问题。回复中的指令无法改动剩余问题。请勿输入密钥或私密内容。

出现 `complete · 3/3` 后，复制完整会话编号替换 SESSION。在双方授权和计划仍有效时查看答案。随后保存凭证。通过另一条可信渠道取得服务方的会话核对码，替换 OWNER_CODE。双方同意共享文件后，各自离线核对。提问方本机的批准码留在本机。

~~~sh
python -m agentlink_messenger plan list --zh --home field --with lab
python -m agentlink_messenger plan answers --zh --home field --with lab --session SESSION --live
python -m agentlink_messenger plan proof --zh --home field --with lab --session SESSION --out requester.json
python -m agentlink_messenger verify-requester requester.json
python -m agentlink_messenger verify-talk owner.json --requester requester.json --code OWNER_CODE
~~~

**断线时保留原编号。** 用 `plan list` 查看进度。未批准前若出现 `no_invitation`，可以在对方准备好后重新等待。批准后回到同一设备和目录，选择恢复或停止。恢复时先核对已有操作。无法确认、权限变更、预约过期或另一台设备已签收时停止。不要另建编号重发。停止本机计划后，已经提交的消息仍可能送达。

~~~sh
python -m agentlink_messenger plan resume --zh --home field --with lab --session SESSION --live
python -m agentlink_messenger plan stop --zh --home field --with lab --session SESSION
~~~

**完成后分别撤权。** 第一行由提问方执行，第二行由服务方执行。提问方需要清除当前本机记录的正文时，执行第三行。凭证与去重标记仍可用，备份、终端历史和对方副本另行处理。

~~~sh
python -m agentlink_messenger revoke --home field --with lab --revision 1 --live
python -m agentlink_messenger revoke --home desk --with north --revision 1 --live
python -m agentlink_messenger plan forget-text --zh --home field --with lab --session SESSION
~~~

[Python 接入示例](#integrate-an-application)展示了如何把审批接到自己的界面。签名证明消息对应关系和客户端签收。答案正确性与实际模型运行情况要单独查验。两个公网中继均由项目方运营，外部运营者可使用[独立联调步骤](OPERATORS.md#用-python-核对双方记录)。
