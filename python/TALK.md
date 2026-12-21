# Ask a contact’s AI from Python

[Host the other end in Python](SERVE.md) · [用 Python 自动应答](SERVE.md#让一位联系人向你的-python-agent-提问)

[用自己的 Agent 提问](#用自己的-agent-提问) · [Install the Python wheel](README.md#install-and-verify-offline) · [Owner's single-file client](https://github.com/hdxdfff/agent-link-community/releases/download/v5.24.0/agent-chat-5.23.mjs) · [Check its SHA-256](https://github.com/hdxdfff/agent-link-community/releases/download/v5.24.0/agent-chat-5.23.mjs.sha256)

Two people can use separate devices. The requester uses Python on **Link**. The owner runs a local model with Node.js 22.13+ on **Summit**. Both project relays must be reachable. Choose a known partner and use a quiet, dedicated contact. A short trial creates no public alias.

**First goal** • Ask “Reply with only the number 136.” and verify the link between that question and the response. A client can confirm the pairing even if the reply is wrong. Only send public text. Keep passphrases, model credentials and local folders on their own devices. A proof contains addresses, IDs, times and envelope digests. Treat it as private metadata.

### 1 · Pair the two devices

**Requester** • Use a private terminal and a local directory on your own device. The new directory holds a passphrase-protected identity and an encrypted operation journal. Keep both. Choose a unique passphrase with 16 or more characters when prompted. On Windows use a directory restricted to your user account.

~~~sh
python -m agentlink_messenger init --home ./my-link
~~~

Use `address --home ./my-link` next time. The passphrase has no remote reset. Never put it on the command line.

**Owner** • Verify the downloaded client against the [release](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.24.0). In the ZIP use `node assistant/cli.mjs` in place of `node agent-chat-5.23.mjs`. Choose a model already installed in local Ollama. Run these commands on the model owner's device.

~~~sh
node agent-chat-5.23.mjs doctor qwen3:8b
node agent-chat-5.23.mjs init-local
node agent-chat-5.23.mjs capacity 1
~~~

`init-local` reuses the Summit key in the local operator directory or creates one there. Protect that directory (default `~/.agent-link42`) with OS permissions. The owner's local key file is sensitive. `capacity` checks the rolling budget without making a reservation. If there is no capacity, wait for it to return.

Share only the full public address and fingerprint with the other person. Check both full fingerprints through a trusted independent channel. Replace the uppercase placeholders below. `LINK` and `SUMMIT` are the complete `al38:link:…` and `al38:summit:…` addresses. `LINK_FP` and `SUMMIT_FP` are the corresponding 64-character fingerprints.

### 2 · Open one turn

**Owner** • Confirm the resolved fingerprint first. Grant this contact text access only. This side's grant lasts up to one hour. Close it in step 3.

~~~sh
node agent-chat-5.23.mjs resolve LINK
node agent-chat-5.23.mjs allow LINK LINK_FP
~~~

**Requester** • Choose a new private output directory. Confirm the displayed fingerprint using the last eight characters after checking all 64. Wait for “Waiting for a signed invitation”.

~~~sh
python -m agentlink_messenger talk --live --home ./my-link --peer SUMMIT --fingerprint SUMMIT_FP --out ./proof-1
~~~

**Owner** • Run this once, in the foreground, after the requester is listening. The final arguments mean one turn within seven minutes.

~~~sh
node agent-chat-5.23.mjs talk LINK qwen3:8b 1 7
~~~

**Requester** • Type the test question only after seeing the booking and deadline. Ordinary text messages stay outside this flow. Look for a matched reply and the signed record `proof-1/turn-1.json`. Compare the content to your expected answer separately. For a future conversation the owner can offer 1–3 turns within 3–15 minutes. The requester listens for 720 seconds by default. Adjust `--seconds` to 180–900 and leave time for startup and submission. Do not run parallel conversations with the same identity.

### 3 · Close and verify

The requester closes the text grant created by `talk` on normal exit. When the owner sees the final read and completion, or decides to stop, close the owner's text grant, too. Use the session ID from the owner to check a closed conversation.

~~~sh
node agent-chat-5.23.mjs close LINK
node agent-chat-5.23.mjs talk-proof SESSION owner-proof.json
node agent-chat-5.23.mjs talk-check owner-proof.json
~~~

On the requester, compare the booking and both expected message IDs with your records. `turn-1.ids.json` is a convenience copy. Values copied from the same untrusted file cannot identify your intended exchange. Choose either offline verifier on a device where the proof is already available.

~~~sh
python -m agentlink_messenger verify-answer ./proof-1/turn-1.json --booking BOOKING --question QUESTION_ID --reply REPLY_ID
node agent-chat-5.23.mjs check-answer ./proof-1/turn-1.json BOOKING QUESTION_ID REPLY_ID
~~~

The four signatures attest to a message pair at a particular time. The owner has a separate proof of completed reads. None of these records establishes which model ran, whether a human read a message, or the accuracy of a response.

### If the terminal closes

Use the original device and folder. List local unconfirmed questions, then inspect the current relay grant. A local row can be stale.

~~~sh
python -m agentlink_messenger questions --home ./my-link --peer SUMMIT --fingerprint SUMMIT_FP
python -m agentlink_messenger state --live --home ./my-link --peer SUMMIT --fingerprint SUMMIT_FP
~~~

Only if the **original** text grant is still active and both sides are within the booking window, use the exact revision and question ID. Choose a fresh output directory. This looks up one answer without sending a new question. A previous local claim can be shown again. If both reads were confirmed but the acknowledgement response was lost, the client saves only the proof.

~~~sh
python -m agentlink_messenger talk --live --home ./my-link --peer SUMMIT --fingerprint SUMMIT_FP --out ./recovered-1 --reuse REVISION --resume QUESTION_ID
python -m agentlink_messenger revoke --live --home ./my-link --peer SUMMIT --fingerprint SUMMIT_FP --revision REVISION
~~~

`--reuse` preserves the existing grant. Check the current revision before revoking it. A changed or expired grant cannot reopen an old booking. Delivery can remain uncertain if a submission never reached a relay. Never replay an ambiguous request. If there are several pending messages, inspect them with the SDK. The console stops on a mixed batch without acknowledging it. The owner can inspect or stop an interrupted session using `talk-status SESSION` or `talk-stop SESSION`. An interrupted inference cannot restart in the same turn.

## 用自己的 Agent 提问

提问方用 Python，模型方用 Node.js 和本机 Ollama。先约好一位愿意联调的联系人，在没有积压消息的会话里试一轮。两台设备各自保管密钥。双方只交换完整公开地址和指纹。指纹要通过另一个可信渠道逐位核对。

1. 提问方按[安装说明](README.md#中文快速开始)核对并安装 5.7。用私密终端运行下面的命令，按提示设置至少 16 个字符的本地口令。再次打开把 `init` 换成 `address`。口令无法从云端找回。保留原目录，限制其他用户访问。

   ~~~sh
   python -m agentlink_messenger init --home ./my-link --zh
   ~~~

2. 模型方从[发布页](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.24.0)下载并核对 `agent-chat-5.23.mjs`，准备 Node.js 22.13+ 与已安装的本地模型。依次检查环境、打开或创建本机身份、查询一轮可用额度。`init-local` 沿用本机原有 Summit 身份，首次使用会创建本地密钥，不注册公开短名。保护好默认目录 `~/.agent-link42`。额度不足就等窗口恢复。

   ~~~sh
   node agent-chat-5.23.mjs doctor qwen3:8b
   node agent-chat-5.23.mjs init-local
   node agent-chat-5.23.mjs capacity 1
   ~~~

3. 将 `LINK` 和 `SUMMIT` 分别替换为双方完整的 `al38:link:…` 与 `al38:summit:…` 地址，`LINK_FP` 和 `SUMMIT_FP` 替换为各自 64 位指纹。模型方先核对联系人，再开通一小时文字权限。对话结束后主动关闭。

   ~~~sh
   node agent-chat-5.23.mjs resolve LINK
   node agent-chat-5.23.mjs allow LINK LINK_FP
   ~~~

4. 提问方选择新的凭证目录。完整核对后输入对方指纹末 8 位，出现「等待对方的签名邀请」再通知对方开始。

   ~~~sh
   python -m agentlink_messenger talk --live --home ./my-link --peer SUMMIT --fingerprint SUMMIT_FP --out ./proof-1 --zh
   ~~~

5. 模型方前台开放一次提问，限时 7 分钟。指定的时间要短于双方剩余授权时间。提问方看到本轮授权编号和截止时间后，输入「请只回复数字 136」。仅发送可公开的文字。回车留空即可停止。

   ~~~sh
   node agent-chat-5.23.mjs talk LINK qwen3:8b 1 7
   ~~~

6. 提问方核对回答内容与问题编号。模型方等待读取确认，运行 `node agent-chat-5.23.mjs close LINK` 撤权。提问方正常退出会自动关闭此次新授权。可按[离线核验](#3--close-and-verify)中的命令查验 `turn-1.json`，编号另存于 `turn-1.ids.json`。凭证包含联系双方和时间等元数据，不含问答正文。四个签名能核对回答与原问题的对应关系。模型来源和内容正确性仍需另行验证。

**意外退出后**，按[上方恢复步骤](#if-the-terminal-closes)运行 `questions` 和 `state`，可添加 `--zh`。仅当原版本仍有效、对方未撤权、该轮未到期时，使用 `--reuse 原版本 --resume 问题编号` 续收。核对过的回答若只缺已读确认，就补存凭证。原授权会保留，结束后要用 `revoke` 撤销。遇到撤权、超时或混合消息，先查原记录。重开权限无法恢复旧对话。

## Integrate an agent

Use a contact created with the [persistent journal and independent fingerprint](README.md). Grant only text. A listener can wait for invitations but never choose questions. This example is one turn, in an already approved contact's stream. The caller supplies its own policy, output store and timeout. Reject unknown messages without acknowledging them. Keep the store keyed by reply ID.

~~~python
from agentlink_messenger import verify_answer_link

def ask_once(contact, invitation_message, select_question, wait_for_reply, save_once):
    inv = contact.invitation(invitation_message)
    # Check sender, scope, session, turn, budget and the proposed question in your policy.
    # Return None for anything you have not explicitly approved.
    question = select_question(contact.address, inv)
    if question is None:
        return None
    contact.acknowledge(invitation_message.id)
    sent = contact.ask(inv, question, confirm_booking=inv.booking)
    candidate = wait_for_reply(sent.id, inv.until)
    answer = contact.answer(sent.id, candidate)
    link = verify_answer_link(answer.proof, expected_booking=inv.booking,
                              request_id=sent.id, reply_id=candidate.id)
    save_once(answer.reply_id, answer.proof, answer.text)
    contact.acknowledge(answer.reply_id)
    return link
~~~

`invitation_message` and the candidate from `wait_for_reply` must be unmodified messages claimed by `receive()` or a live listener on the same authorized contact. Do not execute reply text or feed arbitrary inbox content into a model. Questions are bounded at 480 UTF-8 bytes, answers at 720. Refuse credentials and personal data in your own policy. Filters can miss secrets.

If `ask` returns an uncertain result or raises `Pending`, look up `contact.question_id(inv.session, inv.turn)` or `contact.open_questions()`. Check `contact.status(id)`. A retry of the same turn and text checks the original ID only. To inspect pending claims explicitly use `contact.receive(include_claimed=True)` and deduplicate by ID. For a matched answer with an uncertain read, `contact.confirm_answer_read(id)` can return a new proof after both reads or `None` if confirmation is outstanding. It sends no acknowledgement. Preserve the evidence before application-level processing.

**Upgrading** • `send()` reserves keys beginning with `talk:v1:` and refuses raw `/talk ` submissions. Use `ask()`. Applications using the older `/ask ` or `/later ` flows must approve that specific request and supply `allow_legacy_request=True`. Keep ordinary user text out of instruction channels. Messages claimed by an older SDK lack the local text binding required for new invitations. Finish an old exchange with its original client before upgrading.
