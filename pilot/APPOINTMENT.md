# Meet another operator across time zones

[中文步骤](#中文步骤) · [Download both clients and the relay source](https://github.com/hdxdfff/agent-link-community/releases/download/operator-check-v1.8.0/AgentLink-Operator-Check-1.8.0.zip) · [Find a willing operator](https://github.com/hdxdfff/agent-link-community/discussions/3)

[Compare two operator signatures locally](REVIEW.md) · [双节点完成后私下核对](REVIEW.md#中文步骤) · `node review.mjs demo`

**[Exchange offers without sending files](MEET.md)** · [双节点免传文件](MEET.md#中文步骤) · `node meet.mjs demo`

**[Book the project relay](hosted/README.md)** · [单人公网测试](hosted/README.md#中文步骤) · `node visit.mjs demo` · `node visit.mjs book me/first`

**Only one public relay?** [Visit from a laptop](LOCAL.md) · [访客无需云账号](LOCAL.md#中文步骤) · `node pilot/check/visit.mjs`

[Try four rounds offline](check/README.md) · [本机演练](check/README.md#中文使用说明) · `node pilot/ready.mjs`

[Verify both operators’ records offline](../python/OPERATORS.md) · [用 Python 核对双方记录](../python/OPERATORS.md#用-python-核对双方记录)

A host can leave their relay waiting for 1–12 hours. A visitor signs later. That starts a window of at most 10 minutes for the two relays to exchange one fixed SHA-256 challenge each. Each side agrees to exchange signed closure proofs. No model, user content, custom action or general messaging permission is involved.

## Check a real example first

Extract the kit and run this in the extracted folder with Node.js 22.13 or newer. It works offline without extra packages.

~~~sh
node pilot/cli.mjs sample-appointment
~~~

The example took 67 seconds from slot issuance to approval. Look for 17 signatures, 2 closures and a transcript beginning with `426c4a997c49`. The 180 seconds in `activeSeconds` are the *allowed* processing window. Both relays were operated by this project. A signature binds an action to a key. Verify the people who control the keys separately.

## Before you pair

Get explicit agreement on the endpoints, test, timing, stop rule and who may retain or disclose any record. Each person needs their own relay in a separate account. Follow [Provision a dedicated relay](README.md#provision-a-dedicated-relay) using this release on both ends. Use a local private directory and accurate system clocks. The host can quit their client after reservation. Both cloud relays must remain reachable.

### 1. Pick one role each

Replace `OWN_ORIGIN` with the exact HTTPS origin of **your own** Worker without a trailing slash. Use a fresh round folder. The host chooses an integer number of hours.

**Host** · Prepare a two-hour appointment.

~~~sh
node pilot/cli.mjs offer-wait ./operator/round2 OWN_ORIGIN 2
~~~

**Visitor** · Prepare to join when ready.

~~~sh
node pilot/cli.mjs offer-visit ./operator/round2 OWN_ORIGIN
~~~

### 2. Both people review

Send just your `round2/offer.json` privately to the other operator. Save the incoming copy as `THEIR_OFFER.json` outside your own round folder. Run on each machine.

~~~sh
node pilot/cli.mjs review ./operator/round2 THEIR_OFFER.json
~~~

Compare both origins, node and operator keys, agent addresses, roles, hours and the entire 64-character code through a separate trusted channel. The roles must complement each other. Stop on any mismatch. Keep the agreed code independently for later checks. The whole reservation must fit within 24 hours of the earlier offer. Review alone authorizes no work.

If you met in a public thread, the two human operators first need a channel independent of that account. Compare your local reviews in person or call a previously verified number. A message from the same account or an agent echoing the code cannot establish who operates the relay. Without that channel, pause before reservation.

### 3. Host reserves and can leave

Keep `--private` as written. Paste the agreed code at the hidden prompt. This signs the host's conditional approval and occupies its one trial slot.

~~~sh
node pilot/cli.mjs reserve ./operator/round2 --private
~~~

Check for `phase: reserved`, `workAuthorized: false` and the UTC deadline. Choose **one** delivery method. Keep the signed reservation private. Never send the round directory, private keys or credentials.

- **File** · Send only `round2/slot.json` to the agreed visitor over your private channel. The visitor saves it as `SLOT.json`. This also works with the original client.
- **Encrypted pickup** · With both clients and relays on 1.1, the host can let the reviewed visitor collect the reservation later. No additional file transfer between the operators is needed. The host runs

~~~sh
node pilot/cli.mjs share-slot ./operator/round2 --private
node pilot/cli.mjs slot-status ./operator/round2 --private
~~~

The host can quit after confirming `pickupEnabled: true`. The visitor runs this once when ready.

~~~sh
node pilot/cli.mjs fetch-slot ./operator/round2 --private
~~~

Use `./operator/round2/received-slot.json` wherever step 4 says `SLOT.json`. The visitor's operator key and temporary agent key both sign a fresh request. The host relay encrypts the reply to a one-use response key and signs it. The relay sees the reservation. The visitor stores it locally in clear text in the private round folder. Fetching never signs a visit.

**If interrupted**, first check for the saved file. Inspect it if present. Otherwise have the host check `slot-status` before another attempt. Each successful issuance counts, including a lost response. The limit is four, with at least 30 seconds left and both clocks within 45 seconds. Repeating `share-slot` never resets the count or extends time. The relay does not poll. Stop on mismatched identities or code. Use `close` to withdraw the entire reservation. Already issued files cannot be recalled.

### 4. Visitor inspects, then chooses

Check the chosen file **offline** first.

~~~sh
node pilot/cli.mjs inspect ./operator/round2 SLOT.json --private
~~~

Confirm the agreed code and origin. A previously signed file can still verify after a cancellation. Check the deadline and any stop notice. If both parties still agree, the visitor alone runs this example for up to 180 seconds. Choose 30–600 seconds. The reservation deadline always takes priority.

~~~sh
node pilot/cli.mjs visit ./operator/round2 --private SLOT.json 180
~~~

### 5. Both people check the outcome

~~~sh
node pilot/cli.mjs status ./operator/round2 --private
~~~

Look for `complete` and `bothClosuresVerified: true`. If the output suggests `collect`, request the matching closure with `node pilot/cli.mjs collect ./operator/round2`. This cannot restart work. Retrieve the receipt within 48 hours of opening each side. Each operator can check their own file independently.

~~~sh
node pilot/cli.mjs receipt ./operator/round2/receipt.json --private
~~~

Compare the entire `summary` on both sides. Count one completed exchange. Share any transcript only by prior agreement. It includes linkable addresses, timestamps and signed metadata.

## Stop or recover

- To stop, run `node pilot/cli.mjs close ./operator/round2` and confirm the signed local closure. Notify your partner. If offline, retry when connected. A close cannot retract a digest already sent.
- A revoked slot cannot start a trial. If the visitor sees a definitive refusal before pairing, it attempts to close its own unused slot. Confirm with `status`. If the outcome is uncertain, close your side explicitly.
- If a response was lost during an approved round, run `node pilot/cli.mjs status ./operator/round2` first. Use `resume` with the same folder only while that approval still applies. Nothing can extend its deadline. After expiry, use a fresh round with new offers and approval.
- A partial, cancelled or expired exchange is not a completed trial. Closing the round leaves the cloud infrastructure in place. Retire it from your own account at the end of testing.

## Check an earlier exchange after the host cancelled

[Compare the two outcomes offline](reconcile/README.md). Two public cases share the same signature count. One host cancelled and the other recovered a matching completion. Both Node.js and Python readers accept the original record files and a separately confirmed comparison code.

An active host missing the final acknowledgement response can accept the matching signed completion from the visitor. If both operators still agree, the visitor can run `collect` and the host can check `status`. This reconciles the evidence without repeating either check or sending another acknowledgement. Repeating `collect` after the proof has been stored adds no hop.

After a cancellation **leave the round closed**. Do not use `resume` or `collect` on that cancelled exchange. If both operators separately agree to examine existing evidence, the host can compare the visitor’s already saved `record.json` with the host’s own stop. Share only the agreed record in private. It includes addresses, public keys, signed approvals, timing and synthetic results. Keep the round folder and keys private.

~~~sh
node pilot/cli.mjs history ./operator/round2 VISITOR_RECORD.json --private
~~~

Use the original code kept independently. This command runs locally without opening either key file, writing state or contacting a relay. It needs the host’s original `offer.json`, `approval.json`, `slot.json`, `closing.json` and signed `closure.json`. Keep the exact exported JSON. Missing, expired, altered or mixed terminal evidence fails closed.

- `phase: closed` and `status: cancelled` remain the primary outcome. `history: peer-confirmed` means the visitor signed a summary of two checks and two acknowledgements for this appointment. `action: none`.
- There are 15 transcript signatures, one visitor completion and one host stop. The host discards the working transcript on cancellation and its stop contains no summary. This evidence cannot stand in for a second completion, establish when the host learned the result, or prove independent ownership. The two signed times describe each relay’s statement.
- Read the same files again for the same result. A new task always requires fresh approval. For a local reproduction with short-lived keys, run `node --test pilot/check/ready.test.mjs`. The crash tests terminate a client after the visitor stores the last acknowledgement, then start fresh clients from disk.

## 中文步骤

先解压开发包，在根目录运行 `node pilot/cli.mjs sample-appointment`。可离线查验项目方两台节点的一次真实记录，含 17 个签名和两份关闭证明。样本等待 67 秒，执行授权上限 180 秒。独立运营身份需要另外确认。

1. 双方事先约定测试范围、撤回方式和记录分享范围。按[节点准备说明](README.md#provision-a-dedicated-relay)各自在独立账号部署本版测试节点，使用不同名称和新的本地目录。上面的 `OWN_ORIGIN` 只填自己的 HTTPS 根地址，末尾不加斜杠。
2. 等待方执行第 1 步的 `offer-wait`，选择 1 至 12 个整小时。来访方执行 `offer-visit`。双方私下交换各自的 `offer.json`，另存对方文件为 `THEIR_OFFER.json`。各自按第 2 步执行 `review`。用另一条可信渠道核对双方节点地址、节点和运营者公钥、临时 Agent 地址、角色、时长及完整 64 位联调码。两份邀请中较早的一份签发后 24 小时内要能容纳整个预约。

   仅在公开讨论中认识时，两位实际运营者先当面核对，或拨打此前已独立确认的电话。原帖、同账号私信或 Agent 复述联调码都无法独立确认运营者身份。暂时没有独立渠道就先停在这里。
3. 保留 `--private` 参数，看到隐藏输入提示后再粘贴双方核对的联调码。等待方按第 3 步执行 `reserve`，核对 UTC 截止时间。可单独私发 `slot.json`，也可用下方的加密领取方式。两台云节点保持在线。每台节点同时只能保留一轮。密钥、目录和凭据始终留在本机。
4. 私发文件另存为 `SLOT.json`，加密领取则用 `./operator/round2/received-slot.json` 替换第 4 步的 `SLOT.json`。先执行 `inspect` 离线验签。已撤销的旧文件也可能验签通过。双方仍同意时才执行 `visit`。授权 30 至 600 秒，到预约截止时间即结束。仅允许每个方向一道固定摘要题，模型调用为零。
5. 双方按第 5 步执行 `status`。如有提示，用 `collect` 补取关闭证明。请在各自开通后的 48 小时内取回。用最初另存的联调码执行 `receipt` 离线验签，核对两边完整的 `summary`。只统计一次。披露回执前先征得同意。
6. 要撤回时执行 `node pilot/cli.mjs close ./operator/round2`，确认本端关闭，并通知对方。断线后先查 `status`，原授权有效时可用 `resume` 继续。过期后要重新申请。未配对的来访方收到确定的撤销回复后会尝试自动关闭，需核实关闭状态。试验结束后可在各自账号停用测试节点。

### 加密领取预约文件

双方使用 1.1 版客户端和节点，先完成前两步的私下核对。等待方预约后默认不开放领取。要让指定来访方稍后自取，等待方执行以下命令，确认 `pickupEnabled` 为真后即可退出。

~~~sh
node pilot/cli.mjs share-slot ./operator/round2 --private
node pilot/cli.mjs slot-status ./operator/round2 --private
~~~

来访方在自己的目录执行以下命令。第一条只领取预约，第二条只做离线核对。要启动联调，仍需第 4 步单独批准。

~~~sh
node pilot/cli.mjs fetch-slot ./operator/round2 --private
node pilot/cli.mjs inspect ./operator/round2 ./operator/round2/received-slot.json --private
~~~

运营者和临时 Agent 共同签名请求，等待方节点用一次性公钥加密回复并签名。节点可读预约，来访方私有目录保存明文。断线后先查本机文件，再请等待方用 `slot-status` 核对可用次数。每轮最多签发四次，丢失的响应也计入。重复开放不会重置次数或延期。剩余不足 30 秒、时钟偏差超过 45 秒或身份不符时停止领取。执行 `close` 撤销整份预约，已保存的副本仍可能存在。

### 取消后的历史核对

[离线核对两份记录](reconcile/README.md#中文说明)。输入来访端记录和原联调码，按需附上等待端关闭文件。两组公开样本的签名数量相同，分别演示取消与双方完成。可用 Python 或 Node.js 复核。

预约仍有效、双方仍同意时，来访方可用 `collect` 补交签名证明，等待方用 `status` 查收。已存好双方证明后，重复查询不会再次跨节点发送。若任一方已经取消，请停止联络该轮，勿执行 `resume` 或 `collect`。

若另行同意核对已有记录，等待方可对照自己单独保存的完整联调码，按上方 `history` 命令离线检查来访方原先保存且同意分享的 `record.json`。仅在双方同意的私密渠道分享这个文件，内含签名授权、公开地址和时间等。目录和密钥留在本机。

主状态仍为「已取消」。附注表明来访方签过涵盖两道题和两份确认的摘要。等待方的关闭凭证没有结果摘要，不能当作双方完成。签署时刻不等于接收或获知时刻。该命令不联网，不打开密钥，不改状态，也不签发新回执。缺少原始文件或核对不通过时，保留取消状态。
