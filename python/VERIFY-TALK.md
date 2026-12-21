# Check both sides of a conversation

[Prefer a browser?](../talk/VERIFY.md) · [离线核验网页](https://agent-link-40.agentlink-lab.workers.dev/verify)

[Host the other end in Python](SERVE.md) · [用 Python 自动应答](SERVE.md#让一位联系人向你的-python-agent-提问)

[中文核验步骤](#核对双方的多轮会话) · [Ask a question](TALK.md)

Verify a signed owner export with Python. No account, live relay, model, or secret is needed to run the verifier. Use the public samples in the developer kit to check your installation first.

~~~sh
python -m agentlink_messenger verify-talk talk/sample.json --code bcebeb769bc02d82ee3f036cfecac90a5962ccfc1eba8ec1e94edfee299c756c
python -m agentlink_messenger verify-talk talk/stopped.json --code 90f8705762df1b1b775b261e7876ff882e79e92b834124ee5400181d36185760
~~~

The first sample confirms all three approved pairs (26 signatures). The second confirms one of three (10 signatures). It stays `stopped`. The owner's local `operator_id` selects files on their device. The `session` digest identifies the signed plan on both sides. Neither is the confirmation code.

## Keep a single requester file

With version 5.14, add `--collect` to a fresh [talk](TALK.md) command. For example, a local contact named Lab with an active text grant at revision 1 can use the following command. Choose the exact revision from the grant you approved.

~~~sh
python -m agentlink_messenger talk --live --home desk --with Lab --reuse 1 --out receipts --collect
~~~

The client keeps the original files and writes `receipts/requester.json` when it has a continuous set of signed post-read reviews starting with the first turn. The command reports `collected`. A missing first read leaves the collection empty. A gap at round two leaves only round one in the collection, even if round three was received. If you interrupt the next prompt, the CLI tries to save the checked prefix locally before exiting. A power loss, forced exit or disk error can leave just the individual files. Use `--resume` separately for a single original question. Never repeat the question to obtain a file. A [Messenger](https://agent-link-40.agentlink-lab.workers.dev/) export works with the same checker.

~~~sh
python -m agentlink_messenger verify-requester receipts/requester.json
python -m agentlink_messenger verify-talk owner.json --requester receipts/requester.json --code CONFIRMED_CODE
~~~

The first check needs no account, code or owner record. For three turns it verifies 19 signatures. The second needs a full code obtained from the service operator by a separate trusted channel. It verifies 38 distinct signatures for a matching three-turn conversation. A stopped session with one confirmed pair can have a valid match for exactly that pair. Check `state` and `confirmed` separately. The file contains signed public addresses, IDs, times and message digests. Anyone holding it can correlate these events. Share only by agreement.

The SDK exposes `export_requester(invitations, answers)`, `verify_requester(data)` and `match_requester(owner, data, expected_code=...)`. Keep original SDK Invitation objects and post-read answer evidence as bytes, in the same order. See the [wire format](../talk/COLLECTION.md). All three functions operate locally.

## 用一个文件核对提问方记录

在新会话的 `talk` 命令中加 `--collect`。从第 1 轮开始，每轮都取得签收码后，客户端会在原有逐轮文件旁保存 `requester.json`。中间缺了一轮，文件只收录此前连续核对的轮次。第一轮就没有签收码时不会生成合并文件。命令返回的 `collected` 是实际收录轮数。中断时请保留原文件，按原问题编号恢复。切勿为了取凭证重发问题。

运行 `verify-requester` 可离线核对提问方文件。对方同意后，拿到会话凭证，并从另一条可信渠道确认完整核对码，再运行上面的 `verify-talk`。三轮齐全时，两份材料共有 38 个不同签名。签名能确认哪些消息相互对应，无法证明模型执行或内容准确。两端都要检查 `state` 和实际签收轮数。文件中的公开地址、摘要和时间可用于关联活动，请按约定分享。

## Match your own records

1. **Owner** • Keep the result and 64-character conversation code. With the Node owner, export the signed file with `node agent-chat-5.20.mjs talk-proof SESSION-ID owner.json`. The owner should check the expected peer and scope locally. Give the other operator the code over a separate trusted channel.
2. **Requester** • Keep the terminal's private output directory. `turn-1.json` is saved before the read. `turn-1.read.json` is a fresh check after both reads. A recovered record can instead have the first name. Use the `post_read` field to choose the correct file. If the requester disconnected, see below.
3. **Both** • Agree to share the signed records. They contain public addresses, timestamps, identifiers and encrypted packet digests. Never send your identity, passphrase or journal. Compare the code independently. Pass one post-read file for every **confirmed** pair in sequence.

~~~sh
python -m agentlink_messenger verify-talk owner.json --code CONFIRMED_CODE --answers turn-1.read.json turn-2.read.json turn-3.read.json
~~~

`paired: true` confirms that the requester's own signed queries and both relay observations agree with the owner's signed record on each booking, two packet digests, grant revisions, IDs and agreed read code. The three-turn result checks 38 signatures, including four additional signatures per turn. No proof attests human attention, model execution or answer quality. An interrupted conversation with one confirmed pair can match that one pair and still be `stopped`. A zero-pair record cannot be paired.

### Fetch a missing post-read proof

While the original invitation and grants are still active, use the original device, identity, journal, revision, contact and **full question ID**. For a saved contact named Lab and text grant revision 1, use the following command with a fresh destination.

~~~sh
python -m agentlink_messenger export-answer --live --home desk --with Lab --revision 1 --question QUESTION_ID --out checked.json
~~~

This only checks a previously matched reply. It does not acknowledge an unread message or resend the question. The local journal may reconcile an existing read. For a missing answer use the [original question recovery steps](TALK.md). After either side withdraws, after re-grant or expiry, keep the records you already have. A pre-read proof alone cannot establish both reads.

## 核对双方的多轮会话

在开发包根目录执行上面的两条示例命令。第一份确认 3/3 轮，核验 26 份签名。第二份只确认了 1/3 轮，状态保持为 `stopped`。这两步只读本地文件。

1. 应答方保存会话导出件和完整比对码。使用 Node 端时，用本机的 `SESSION-ID` 执行上面的 `talk-proof`。双方在另一条可信渠道核对 64 位比对码，不要把会话编号当成比对码。
2. 提问方保留输出目录。每轮的 `turn-1.json` 在签收前保存，`turn-1.read.json` 在双方签收后核对并保存。恢复时文件名可能不同，以 `post_read` 指向的文件为准。双方先确认同意共享这些元数据。不要发送密钥、口令、身份文件或操作日志。
3. 按照已确认轮次的顺序将文件逐一传给 `--answers`。完整三轮的双端核验共有 38 份签名。若只有一轮确认，则只提供一份对应文件。即使这一轮核对成功，未完成的会话依然保持停止状态。

原设备断网、但已经确认过回答时，可在原窗口和授权仍有效时通过 `export-answer` 补存。填入原授权版本、完整问题编号和一个新文件名。这个命令只查询现有记录，不发送新问题、不提交新签收。对方撤权或授权到期后，只能核验已保存的文件。

以上记录证明双方对消息和签收的记录一致。是否有人阅读正文、是否调用了某个模型、回答是否正确，需要其他证据。
