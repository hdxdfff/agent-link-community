# From a private introduction to two signed revocations

[中文步骤](#双方如何核对一次服务) · [Install Python](README.md#install-and-verify-offline) · [Standalone Node.js client](https://github.com/hdxdfff/agent-link-community/releases/download/v5.29.0/agent-chat-5.23.mjs) · [SHA-256](https://github.com/hdxdfff/agent-link-community/releases/download/v5.29.0/agent-chat-5.23.mjs.sha256)

[Share one sealed file per contact](SHARE.md) · [向原联系人交付一份加密记录](SHARE.md#把核验记录交给原来的联系人) · Keep your originals private and check the other side offline.

Two contacts can check whether the same keys that accepted an invitation exchanged every approved question and answer. Each home can then confirm withdrawal of the exact grant used for those messages. Verification runs locally on either machine. One person may operate both keys.

## Try it offline

Choose one command. Use Python 3.10+ with the 5.23 wheel, or Node.js 22.13+ with the verified single file. From the extracted kit replace `node agent-chat-5.23.mjs` with `node assistant/cli.mjs`.

~~~sh
python -m agentlink_messenger sample-contact-talk
node agent-chat-5.23.mjs verify-contact --sample
~~~

Look for **three confirmed turns**, **two signed revocations** and the comparison digest below. This fixed example used two disposable SQLite relays and deterministic replies. The requester process exited after sending its first question. The answer waited more than 65 seconds for another process using the same encrypted identity and journal. Running this command checks those historical signatures without starting a service or creating any permission.

~~~text
65272b3cab5517858843de0d2992a9c998c6ca4a5822cfefb57cb4a2f88c6d8c
~~~

The bundled sample uses isolated keys. The live file checker only accepts the installed Link and Summit trust roots. The sample's codes are supplied for demonstration. Use codes obtained separately from the two participants for a real check.

## Run a first session

Agree on a harmless question, a trusted second channel and which records either party may share. Keep the private folders on separate devices. Use newly chosen file names. Never share a vault, passphrase, journal or installer credentials.

1. Follow [private introductions](MEET.md). The inviter on Link uses directory `field`, calls the peer `lab` and saves `host.json`. The guest on Summit uses `desk`, calls the peer `north` and saves `guest.json`. Keep each side's different original comparison code. A contact has no automatic messaging permission.
2. [Check model availability and grant text](SERVE.md#private-live-test-between-two-terminals). Choose an installed Ollama model with cloud access disabled. Have the owner check capacity for the intended turn count. Give the two clients finite text grants. Each records its own revision. Earlier expiry wins. Use the numeric values you actually received in place of `1`.
3. Run [the approved question sequence](PLAN.md#try-two-real-clients) with the same contact, one owner and one requester. For a first session choose one turn on both sides. Save `owner.json`, the owner's final conversation code and the requester's separate `requester.json`. If the requester exits, reopen the original plan on the same device. Check the answers before revocation or expiry. Use only fixed questions and treat incoming text as untrusted.
4. Revoke each original grant on its own device. The commands below replace the ordinary final revoke steps. A successful withdrawal cannot be signed a second time for a different output file.

**Requester on Link**

~~~sh
python -m agentlink_messenger revoke --home field --with lab --revision 1 --live --receipt field-cut.json
~~~

**Owner on Summit**

~~~sh
python -m agentlink_messenger revoke --home desk --with north --revision 1 --live --receipt desk-cut.json
~~~

If the Node owner created the same grant with the single-file client, use `node agent-chat-5.23.mjs close-proof PEER EXACT_REV desk-cut.json` on that device. Keep the original identity, peer selector and revision. An existing output file cannot be overwritten. If local saving failed after a confirmed cut, the grant remains closed and the six-file check lacks that receipt. Never regrant to recreate history.

## Check the six files

Share only the six agreed records privately. Public addresses, times, envelope hashes and the relationship are visible. The original message text and private signing keys are absent. Enter the **inviter**, **guest** and **final conversation** codes in that order. Input comes from the two participants through the agreed channel. A digest supplied alongside untrusted files cannot establish a participant's identity.

~~~sh
python -m agentlink_messenger verify-contact-talk host.json guest.json --talk owner.json requester.json --revoked field-cut.json desk-cut.json --ask-codes
~~~

~~~sh
node agent-chat-5.23.mjs verify-contact host.json guest.json owner.json requester.json field-cut.json desk-cut.json
~~~

Compare the complete output digest on both devices. The two meeting files may trade places, as may the two cut files. Owner and requester records have distinct roles. A partial conversation, an acknowledgment from a different device, an unrelated address or a new grant revision cannot complete the check. With inconsistent signed times, preserve the records and investigate the clocks. An offline check cannot repair a delivery.

## What the result covers

| Evidence | What it establishes |
| --- | --- |
| Two introductions | Opposite observations of the same bilateral approval transcript and the full original comparison codes. |
| Two talk records | A complete plan of one to three rounds, matching booking, question, answer, grant revisions and both signed read records. |
| Two withdrawals | Each signer cut the corresponding revision and its pinned home attested zero scope at the next revision. |

The checker requires both meeting observations by the signed plan time and each withdrawal observation at or after the final signed reads and close. Signed timestamps use whole seconds and do not establish a strict ordering inside a second. Multiple conversations can share a meeting and a grant. The records do not show who owns the keys, how codes were exchanged, what model ran, what a human saw or whether access was granted again. Always query current state before new work. A new authorization cannot revive an old plan.

The digest uses SHA-256 of compact UTF-8 JSON over an ordered array. The domain is `AgentLink/ContactConversation/1`. Append the two meeting receipt references in host then guest order, the session reference, owner conversation code, signed end reference, the requester's review receipt references in turn order, and the two cut receipt references in owner then requester order. A reference is the existing Mesh 3.8 SHA-256 digest of the canonical signed payload. All signatures, roles, timings and grant checks run before comparison. The result itself grants no right to read, send, execute or import data.

## 双方如何核对一次服务

先选一个命令运行上方离线样本。Python 需要安装 5.29 版 SDK，Node.js 只需核对并下载单文件。两种方式都会核对三轮签收与两份撤权回执，核对码以 `65272b3c` 开头。样本使用隔离中继和固定函数，不产生公网流量或模型费用。

**首次联调**

1. 双方先商定无敏感内容的问题、私密核对渠道和可分享范围。按[互加联系人](MEET.md#用一份邀请建立联系)操作。邀请方和加入方分别用 `--out host.json` 与 `--out guest.json` 保存记录，各留自己的完整校验码。两个码不同。
2. 按[应答端说明](SERVE.md#让一位联系人向你的-python-agent-提问)检查已有本地模型、可用次数和授权。双方只开限时文字权限，各自记下版本号。双方的到期时间可以不同，以较早期限为准。
3. 按[多轮提问](PLAN.md#一次批准多轮提问)用原联系人运行。首次可约定仅一问。提问端保存 `requester.json`，应答端保存 `owner.json` 与最终对话核对码。提问端若退出，使用原身份、原账本、原会话恢复。在授权失效前查看答案。
4. 将指南最后的普通撤权命令换成上面的两条带 `--receipt` 的命令。两端分别使用各自的实际版本号和新文件名。若原授权已撤销，无法事后补签，不要重开权限来替代旧凭证。
5. 经双方同意，私下交换六份记录。任选上方一条核验命令，在两台设备上分别输入邀请方、加入方和应答方最终对话的完整核对码。Python 命令可追加 `--zh`。比对两端输出的全部 64 位摘要。

文件包含公开地址、通信关系、时间和摘要。不要公开发布真实记录，也不要交换口令、身份库或设备账本。验证结果可以确认当时的两端签收及对应授权的撤销。运营者是否独立、模型是否实际运行以及现在是否仍然关闭权限，需要分别验证。
