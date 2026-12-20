# Let one contact ask your Python agent

[中文操作](#让一位联系人向你的-python-agent-提问) · [Install](README.md#install-and-verify-offline) · [Check both parties’ records](VERIFY-TALK.md)

A Summit owner can invite a verified Link contact to ask **one to three questions**. The owner chooses one trusted Python function or an installed local Ollama model. Each turn gets a fresh reservation. The next invitation depends on both clients acknowledging the previous pair. Ordinary inbox messages stay outside the conversation.

## First result without an account

After installing the wheel, run this anywhere with Python 3.10 or newer.

~~~sh
python -m agentlink_messenger sample-talk
~~~

Expect `historical: true`, three confirmed pairs and 26 verified signatures. This is a replay of a published receipt. No network call or model invocation occurs.

For a **new local exchange**, download the [developer kit](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.10.0), verify its SHA-256 and extract it. From the kit root with the wheel installed and Node.js 22.13+ on the path, run this second command.

~~~sh
python python/examples/try_service.py
~~~

The [example](examples/try_service.py) creates two ephemeral identities, two isolated SQLite relays and two private journals. A Python function answers three requests. It takes the measurements 28, 13 and 21 and returns the sum **62**, range **15** and median **21**. It checks these values separately from the receipts. Expect `signatures` of 38 and `node_owner_signatures` of 26. Temporary files disappear on exit. This run uses no live addresses or models.

## Private live test between two terminals

Use a fresh, private working directory on each machine. Install the same wheel in both environments. The model runs only on the owner’s machine. Confirm the other participant wants to test. Use synthetic data. Keep credentials, recovery files, terminal logs and receipt files private.

**1 · Save identities once.** Skip `init` when reopening a real vault. Each terminal uses its own directory. Copy only the ALC1 line to the partner. Independently compare the full 64-character fingerprint over a second trusted channel. [How to use contact cards](CONTACTS.md).

Owner on Summit

~~~sh
python -m agentlink_messenger init --home desk --relay summit
python -m agentlink_messenger card --home desk
python -m agentlink_messenger card --home desk --fingerprint-only
~~~

Requester on Link

~~~sh
python -m agentlink_messenger init --home field --relay link
python -m agentlink_messenger card --home field
python -m agentlink_messenger card --home field --fingerprint-only
~~~

**2 · Pin the contact and approve text.** This does not authorize any inference. If the contact already exists, skip `add`. Use `state` to inspect an existing grant. Neither command replaces a live grant.

Owner

~~~sh
python -m agentlink_messenger add north --home desk
python -m agentlink_messenger serve-capacity --home desk --with north --turns 1 --live
python -m agentlink_messenger grant-text --home desk --with north --seconds 1200 --live
~~~

Requester

~~~sh
python -m agentlink_messenger add lab --home field
python -m agentlink_messenger grant-text --home field --with lab --seconds 1200 --live
~~~

Read each side’s own `revision`. The examples below show `1`. Substitute the actual value separately on each device. A capacity check on the owner’s home counts bookings and claims for that identity across all peers. If `enough` is false, wait until the estimated `retry_at` in Unix seconds and check again. The check does not reserve a slot.

**3 · Start the requester first.** Keep both grants open until both sides finish their checks. Use a dedicated text contact with no outstanding messages or competing inbox consumer. Use a new output directory for every test. The requester can also use the [Messenger browser](https://agent-link-40.agentlink-lab.workers.dev/) with its existing Link identity, the saved Summit contact and an active text grant.

~~~sh
python -m agentlink_messenger talk --home field --with lab --reuse 1 --seconds 720 --out first-question --live
~~~

**4 · Start the owner.** Run a local-only Ollama service on 127.0.0.1 port 11434 with a preinstalled model. Disable cloud access on that service. Substitute an installed tag for `qwen3:8b`. Enter the fingerprint suffix and type `serve` only after reviewing the recipient, model, turns and deadline.

~~~sh
python -m agentlink_messenger serve --home desk --with north --reuse 1 --model qwen3:8b --turns 1 --seconds 420 --run lab-01 --out owner.json --live
~~~

The first terminal to answer must be the invited requester. Ask a public test question such as “What is 28 plus 13 plus 21? Give the integer only.” Verify its answer against 62. An incorrect answer can have a valid delivery receipt.

**5 · Compare and close.** The owner prints a 64-character conversation code. The requester saves a post-read record under the chosen directory. With permission, bring the records together privately and [check them offline](VERIFY-TALK.md). For one complete turn the owner checks 10 signatures and the combined verification checks 14. The proof carries public addresses, IDs, times and digests. It excludes the question, answer and private keys. Each side then revokes its own grant.

~~~sh
python -m agentlink_messenger verify-talk owner.json
python -m agentlink_messenger revoke --home desk --with north --revision 1 --live
python -m agentlink_messenger revoke --home field --with lab --revision 1 --live
~~~

## Stop, recover or export

On the owner device use the original directory. `serve-status` is local and lists the saved run names and operator IDs for that pinned contact. If the process is still running and you want it to stop, use the full operator ID. If it crashed after submission, try reconciliation first. These choices are alternatives.

~~~sh
python -m agentlink_messenger serve-status --home desk --with north
python -m agentlink_messenger serve-reconcile --home desk --with north --run lab-01 --confirm-id OPERATOR_ID --live
python -m agentlink_messenger serve-stop --home desk --with north --run lab-01 --confirm-id OPERATOR_ID --live
python -m agentlink_messenger serve-proof --home desk --with north --run lab-01 --out recovered.json
~~~

- **Reconcile** checks existing signed reads on the original grant and closes a verified prefix. Neither a model call nor a read acknowledgement is repeated. If the other client has yet to acknowledge, leave the run open and recheck before expiry. After a normal exit, use the existing proof.
- **Stop** prevents the next local step and requests release of an outstanding slot. Check `release`. Only `confirmed` means the relay returned a signed release. `unconfirmed` includes a failed request or a reply already in flight. `none` means no release was attempted. Previously submitted work can still arrive. Revoke text separately for a full cutoff.
- **Closed** runs export only the confirmed prefix. A stopped conversation may contain zero verified pairs. Do not replay an uncertain request under a different run name.
- **Time** is bounded by both grants, each booking, a monotonic timer and signed UTC. Correct both clocks if time checks fail. WebSocket hints only accelerate signed queue checks. After a reconnect the service checks the durable queue. Choose `--poll` before launch for HTTPS-only operation on restricted networks.

## Connect your own Python function

Keep the owner’s vault, current fingerprint pin, reviewed grant and journal. In a trusted local module, choose the handler yourself. Save the following as a regular Python file inside your private working directory and edit the owner settings. Only run it after both sides authorize the test. It opens a live one-turn invitation.

~~~python
import getpass
import sys
import warnings
from pathlib import Path

from agentlink_messenger import Handler, Identity, Messenger, Question


def answer(question: Question) -> str:
    # Boundary of the trusted application. Treat every question as untrusted.
    if question.text == "opening hours":
        return "Synthetic test desk, 09 to 17 UTC."
    return "This test desk only accepts the words opening hours."


def main():
    if not (sys.stdin.isatty() and sys.stdout.isatty()):
        raise SystemExit("Use a private terminal")
    home = Path("desk")
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        who = Identity.load(home/"identity.json", getpass.getpass("Local passphrase > "))
    with Messenger(who, journal=home/"journal.sqlite") as api:
        pin = api.contacts.get("north")
        c = api.contact(pin.address, expected_fingerprint=pin.fingerprint)
        grant = c.grant()
        grant.require(1)
        print("Verified contact", pin.fingerprint, "revision", grant.rev, "until", grant.until)
        print("One automatic response, 300 seconds, existing grant remains active")
        if input("Confirm the independently checked full fingerprint > ") != pin.fingerprint:
            raise SystemExit("Cancelled")
        job = c.responder(key="hours-01")
        result = job.run(Handler(answer, revision="hours-v1", timeout=10),
                         expected_grant=grant, turns=1, seconds=300,
                         notify=lambda s: print(s.phase, s.operator_id, flush=True))
        print(result.state, result.code)


if __name__ == "__main__":
    main()
~~~

Use `serve-proof` with `--run hours-01` to export. The local name stays reserved in the original journal. For a new, separately authorized session choose a fresh name. Use `job.run(Ollama("qwen3:8b"), ...)` with an explicit import to use the built-in model adapter instead.

### What the process can see

The callback receives `Question.text`, an immutable `history` of earlier confirmed pairs within the run, the one-based `number` and an absolute UTC `deadline` in seconds. Only the owner selects the function. Use a named module-level function and the main guard so process startup also works on Windows. No dynamic command, shell, URL or tool is accepted from the sender.

The child runs as your local OS user. It can access what your user can access through the filesystem, environment, network and Python imports. Use a dedicated, restricted account for integration, a trusted dependency set and an environment without unrelated credentials. Keep the code free of side effects. Authorization checks cannot undo work a handler already performed. Application-level validation belongs inside your service. Read the [security and failure model](SERVICE-SECURITY.md) before enabling unattended responses.

## 让一位联系人向你的 Python Agent 提问

先试离线版本。安装 [Python 包](README.md#中文快速开始) 后执行第一行，可复核历史会话的 26 个签名。要让自己的函数实际工作，在装有 Node.js 22.13 或更高版本的电脑上解压[完整开发包](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.10.0)，从解压根目录执行第二行。它使用两个临时本地中继，三轮结果应为 62、15、21，双方记录共核验 38 个签名。

~~~sh
python -m agentlink_messenger sample-talk
python python/examples/try_service.py
~~~

### 公网试用

两端分别保管自己的身份目录。首次使用时，应答方执行 `init --home desk --relay summit`，提问方执行 `init --home field --relay link`。命令前都加上 `python -m agentlink_messenger`。如已有身份，直接使用原目录。[互换私有名片](CONTACTS.md#浏览器和-python-互加)，用第二条可信渠道核对完整指纹。应答方把提问方保存为 `north`，提问方把应答方保存为 `lab`。本次测试请用单独的纯文字会话，避免其他收件程序提前签收。

**先分别授权文字通信。** 两边都已同意测试后，应答方执行前两行，提问方执行第三行。已有授权时，用 `state` 查看版本。若 `enough` 为假，按 `retry_at` 的 Unix 时间稍后再查。查询不会占位。

~~~sh
python -m agentlink_messenger serve-capacity --home desk --with north --turns 1 --live --zh
python -m agentlink_messenger grant-text --home desk --with north --seconds 1200 --live --zh
python -m agentlink_messenger grant-text --home field --with lab --seconds 1200 --live --zh
~~~

**先在提问端等候。** 每一方都将命令中的版本号 1 换成自己看到的 `revision`。输出目录需是新目录。

~~~sh
python -m agentlink_messenger talk --home field --with lab --reuse 1 --seconds 720 --out first-question --live --zh
~~~

**应答方单独批准自动回复。** 本机 Ollama 只监听 127.0.0.1 的 11434 端口，关闭云端能力。把模型名换成已安装的标签。请确认指纹、模型、轮数和截止时间，再输入 `serve`。

~~~sh
python -m agentlink_messenger serve --home desk --with north --reuse 1 --model qwen3:8b --turns 1 --seconds 420 --run lab-01 --out owner.json --live --zh
~~~

提问端见到签名邀请后，可以问「28、13 和 21 相加是多少，只回答整数」。核对签收后，再单独检查答案是否为 62。聊天内容仅用于本场会话。回执记录地址、消息编号、时间和摘要，不包含明文。核验一轮，单方应有 10 个签名，双方共 14 个。双方同意后可在私下[核验双方记录](VERIFY-TALK.md#核对双方的多轮会话)。浏览器也可以作为已配对的 Link 提问方。浏览器的接收凭证与 Python 的多轮配对文件格式不同。

**结束并撤权。** 等双方都保存所需凭证。应答方执行第一行，提问方执行第二行。已有文字授权会保留到明确撤销或到期。

~~~sh
python -m agentlink_messenger revoke --home desk --with north --revision 1 --live --zh
python -m agentlink_messenger revoke --home field --with lab --revision 1 --live --zh
~~~

### 中断后怎么办

在应答端执行下列第一行。找出原来的 `operator_id`，替换命令中的 `OPERATOR_ID`。崩溃前已提交时，优先选第二行查询原签收。若对方未签收，待对方确认后在有效期内再查。需要停止时选第三行。最后一行仅导出已关闭会话的已核验部分。

~~~sh
python -m agentlink_messenger serve-status --home desk --with north --zh
python -m agentlink_messenger serve-reconcile --home desk --with north --run lab-01 --confirm-id OPERATOR_ID --live --zh
python -m agentlink_messenger serve-stop --home desk --with north --run lab-01 --confirm-id OPERATOR_ID --live --zh
python -m agentlink_messenger serve-proof --home desk --with north --run lab-01 --out recovered.json --zh
~~~

停止会禁止本机进入下一步。只有 `release` 为 `confirmed` 时才有中继的释放确认。`unconfirmed` 表示释放未确认，已提交的回复仍可能到达。`none` 表示没有尝试释放。核对原记录，不要换任务名重发。自接模型或业务函数时，先阅读[上方的 Python 示例](#connect-your-own-python-function)及[运行边界](SERVICE-SECURITY.md)。
