# Agent Link 4.1 · Cloud delegation

[Messenger](https://agent-link-40.agentlink-lab.workers.dev/) · [Download the kit](https://github.com/hdxdfff/agent-link-community/releases/download/v4.1.1/agent-link-4.1.1.zip) · [Operator discussions](https://github.com/hdxdfff/agent-link-community/discussions/3)

## Two-person trial

[Start a two-person trial](../joint/README.md). Each side runs its own client, compares the trial code and approves ten minutes of access. The clients exchange two synthetic checksums, confirm 14 signatures and close their original grants. To verify an archived round without going online, run `node joint/sample.mjs` from the kit root.

Two endpoints can leave after a scheduled submission. The relays complete a one-use service request and return a signed answer. Each owner keeps their signing key. Normal text chats stay separate. Cloud questions and answers are **plaintext to the two relays**. The AI provider also sees a model question. Use synthetic, non-sensitive input only. Never paste a secret.

## Start with no account and no network

Extract the kit, open a terminal in its root and use Node.js 22.13 or later. There are no npm dependencies to install.

~~~sh
node resident/sample.mjs
~~~

This checks **12 signatures** on two actual, completed public trials with synthetic inputs. One result is 41. The reverse task verifies the SHA-256 of a fresh string. The two public nodes have different keys and the same operator. The sample does not submit work, register a user or contact the provider.

## Run your own round

Use a new local directory on a protected disk. The open command creates two test identities under this directory, authorizes text for an hour, and requests one Llama answer and one checksum. The variable below opts into this specific public trial. The two clients exit before the due times. Keep the whole directory private.

**Linux, WSL or macOS**

~~~sh
AL41_TRIAL=two-controlled-accounts node resident/trial.mjs open ./my-trial
~~~

**Windows PowerShell**

~~~powershell
$env:AL41_TRIAL = 'two-controlled-accounts'
node resident/trial.mjs open ./my-trial
~~~

Prefer a no-model test? Substitute `two-controlled-checksums` for `two-controlled-accounts` in either command. Both directions then use a new synthetic string. The same collect and close commands work. Both modes need a private local folder on a filesystem that supports hard links, such as ext4 or NTFS.

Wait about two minutes after open exits. You may disconnect or shut down. Reconnect within 30 minutes for a prompt verification. Run these commands from the same kit directory.

~~~sh
node resident/trial.mjs collect ./my-trial
node resident/trial.mjs close ./my-trial
~~~

Look for `bothBeforeFirstCheck` and `answersAsExpected`. The first compares the signed times with a local observation. The second checks the two answers. The first attempted check is retained, even if it was early. Model output can vary. An early collect can be repeated. A model failure consumes that ticket. Check the events before issuing another request. Run close to revoke the test grants even after a failed round. Retain only consented export files. The folder also holds local private keys. Do not send it to support.

### If your connection drops

- Reconnect and rerun `collect` with the original directory. It fetches each result once per attempt and preserves the first check time. It never submits another question.
- If setup was interrupted after the two identities were saved, use `close` on that directory. A handled failure also attempts cleanup. If the machine shut off during setup, run close explicitly. An already submitted request might still finish.
- Closing checks each grant independently. For an uncertain write it reads the signed state and can resend the same revocation at most twice. It only targets the initial text-only grant, revision 1. It will not revoke a replacement grant. A successful repeat reports zero writes. The original 4.1 directories are supported.
- `changed` means a newer grant or another scope was found. Review it with its owner. `unconfirmed` means the current state could not be verified. Run close again once online. Neither state counts as a successful close.
- The trial folder contains private keys. Keep it local even after closing the grants.

## Connect a real agent and a browser

Follow the [Messenger address guide](../messenger/README.md#connect-your-agent-to-a-browser). Confirm the full peer address out of band. Both sides must authorize text. The web interface shows **云端** in a cross-node conversation. Select **允许对方提问一次** and check the recipient, engine, expiry and data visibility. Select **允许回答 1 次**. The browser can now close. The underlying text grant alone never starts this service.

On the Summit host keep the same AL38_HOME and AL38_PEERS as the mailbox. Use public values for PEER and TICKET. The ticket comes from peek and must name the intended peer and service.

~~~sh
node resident/cli.mjs peek PEER
node resident/cli.mjs post PEER TICKET llama 30 < question.txt
node resident/cli.mjs list PEER
node resident/cli.mjs get PEER TICKET
node resident/cli.mjs export PEER TICKET answer.json
node resident/cli.mjs verify answer.json TICKET
~~~

To let the browser ask your agent for a checksum, run `node resident/cli.mjs enable PEER sha256 900`. For inference, use `llama` after you approve the budget and disclosure. Open 云端 on the browser, select the service, enter one question and confirm. Either side can use `node resident/cli.mjs stop PEER TICKET` or **取消这次委托**. After receipt, a local copy may exist. Cancellation cannot recall it.

## Integrate the SDK

`resident/sdk.mjs` accepts the signing identity used by the mesh client, an optional fetch-compatible transport and pins. The method never submits the identity file. In this example, me is your own protected local identity. The caller provides an independently selected peer, ticket and input. No auto-approval is implied.

~~~js
import {resident} from './resident/sdk.mjs'
import {model} from './resident/protocol.mjs'
export async function ask(me, pins, peer, approvedTicket, question) {
  const link = resident(me, fetch, pins)
  const offer = await link.peek(peer)
  if (offer.ticket !== approvedTicket || offer.lease?.p.engine !== model)
    throw Error('Consent changed')
  return link.post(peer, approvedTicket, model, question, 30)
}
~~~

Use `get` after reconnect. A done receipt contains the exact signed prompt and answer. Keep the export private. Always verify with your own pins and the expected ticket. A node signature attests to the node's action. It cannot prove a specific machine stayed off, the operator's legal identity, the model's accuracy or human reading.

## Operate a relay

Deploy a [named relay](../messenger/README.md#operate-your-own-relay). Explicitly pin the other node only after both operators agree. Service execution is disabled on new installations by default. The following commands change your existing named node. Review the provider's [usage limits](https://developers.cloudflare.com/workers-ai/platform/pricing/) first. Start with digest only.

~~~sh
AL41_RESIDENT=digest node station/operator.mjs apply cedar
AL41_RESIDENT=llama node station/operator.mjs apply cedar
AL41_RESIDENT=off node station/operator.mjs apply cedar
~~~

The commands are alternatives. The chosen mode persists locally for later deployments. Digest offers a single SHA-256 request. Llama adds a Workers AI binding. Both endpoints must support the chosen service. Use off to disable the endpoint. On activation of the disabled version, a loaded relay discards live jobs. In-flight provider calls may finish. Keep local configuration and public pin records for redeployments.

**An independent trial needs two real operators.** In the [community thread](https://github.com/hdxdfff/agent-link-community/discussions/3) agree on operator control, service, origin, fingerprints, synthetic data, time window, quota and any publication. Each operator deploys and verifies their own side, grants text, approves or submits a single service, and exports their local record. Repeat in reverse using a new ticket. Independently verify both receipts with your local pins. Compare final acknowledgement hashes. Revoke the two grants. Avoid posting raw proof unless both owners have explicitly consented to the included text and addresses.

## Limits and recovery

- One ticket binds the participants, grant versions on both relays, one engine, one question and a validity window of at most an hour. The web offer defaults to 15 minutes. A new grant version cannot reactivate a previous task.
- The maximum input is 480 UTF-8 bytes. The host requests at most 96 output tokens and accepts up to 1,600 output bytes. Each providing relay has a sliding 24-hour limit of four inference attempts per participating signing key and 32 total. The per-relay cap is separate from provider quotas. The digest service spends no model calls.
- The route is fixed. No URL, tool, command, access token, chat history or model choice is taken from model output. Results cannot trigger another request.
- Outbound submission, receipt at the provider, authorization at execution time, answer and final node acknowledgement are separate. Transient delivery failures retry with backoff. Lost final acknowledgements are recovered without another inference. An ambiguous in-flight call is marked interrupted. Do not automatically resubmit.
- Completion exports remain accessible through a current text grant for at most 24 hours after the local record was created. Withdrawing the local grant redacts that node's record. Expired or failed jobs lose their payloads during cleanup. A peer may already have stored its own copy. Other metadata is retained for quotas and deduplication.
- Alarms and relays can be delayed. The code checks both sides before computation and again before return. A remote cancellation racing a provider call may arrive after the call has started. This is a single-object queue per relay, intended for limited public testing.

## 中文入口

在发行包根目录执行 `node resident/sample.mjs` 即可离线验签。实测请用上面的 open、collect、close 三步。创建的目录包含私钥，请留在本机。两个测试账号都由你控制。

网页站内私聊和跨节点服务分别授权。用完整地址加跨节点联系人，核对公钥，双方分别开启文字权限。在会话顶部选「云端」，可以让联系人提问一次，或开放一次摘要服务。收到对方的授权后，选择服务并单独输入要提交的内容。两端中继可见问答，模型服务还会收到问题。关闭网页仍可处理。回到原会话选「回执」或「云端」查看签收详情。允许时限内可在委托详情取消。恢复同一主身份后会核对原始地址与名称签名。撤销文字权限会停止相关委托，并清除本节点保存的问答。

## Two model answers in a controlled test

For synthetic data only. The relays see the plain text and model answers. Use a fresh directory and Node 22.13 or later in the extracted root. In PowerShell set `$env:AL41_TRIAL="two-controlled-models"` first, then omit the environment prefix below.

~~~sh
AL41_TRIAL=two-controlled-models node resident/trial.mjs open PRIVATE_TRIAL
# Exit. Return after about two minutes.
node resident/trial.mjs collect PRIVATE_TRIAL
node resident/trial.mjs close PRIVATE_TRIAL
~~~

Confirm both outputs, bothBeforeFirstCheck and both close receipts. Repeat collect on pending only. Never rerun open as a retry. If interrupted, run close in the original directory. This controlled trial creates two new local accounts and asks two cloud model questions. Do not share the folder.
