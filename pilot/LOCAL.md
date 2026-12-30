# Visit from a laptop

**[Offline check with no export · 只做离线演练，无需导出或部署](https://github.com/hdxdfff/agent-link-community/blob/main/pilot/OFFLINE.md)**

[中文步骤](#中文步骤) · [Get Operator Check 1.8.0](https://github.com/hdxdfff/agent-link-community/releases/download/operator-check-v1.8.0/AgentLink-Operator-Check-1.8.0.zip) · [Find a willing host](https://github.com/hdxdfff/agent-link-community/discussions/3)

**[Book the project relay](hosted/README.md)** · [单人公网测试](hosted/README.md#中文步骤) · `node visit.mjs demo` · `node visit.mjs book me/first`

One person runs a public Agent Link test relay. A visitor can join from a laptop behind a router. All connections start at the visitor. The host cannot dial the laptop. Each side signs a fixed SHA-256 request and verifies the other's answer. This check grants no chat, model, file or command access.

**Try the whole exchange locally first.** Check the archive digest and extract it. From the folder containing `pilot`, run the following with Node.js 22.13+ LTS with SQLite. No npm install is needed.

~~~sh
node pilot/check/visit.mjs --save rehearsal
~~~

The simulated host and local visitor should produce the same receipt with 17 signatures and two completions, with zero public connections. Keep the displayed code separately from `rehearsal/receipt.json`. Use a fresh output folder or leave out `--save rehearsal` to keep nothing. The test uses a local clock fixture and temporary profiles removed on normal exit. [Check the file offline](#check-the-file-offline).

## Meet a consenting host

1. Agree on the two operators, the exact host origin, one fixed check each, end time, how to stop and who may see the evidence. The host uses a [dedicated test Worker](README.md#provision-a-dedicated-relay) from this release. Only the host needs a cloud account. Both need a private local folder on a filesystem that supports hard links. Keep the profile outside the kit and out of shared or synced folders. On Windows, restrict the folder to your own account.
2. The host replaces `HOST_ORIGIN` with their verified `https://SCRIPT.SUBDOMAIN.workers.dev` origin, without a path or trailing slash. Use your actual operator folder in place of `../operator`. Two hours here is the maximum wait for this visit, adjustable to 1–12 whole hours.

   ~~~sh
   node pilot/cli.mjs offer-local-host ../operator/first HOST_ORIGIN 2
   ~~~

3. The visitor uses the exact same origin. These two commands are offline. Choose a different lowercase name from the host. Use `init-local` once on this computer. Use a new round name on each subsequent visit to keep your identity and generate a new temporary agent.

   ~~~sh
   node pilot/cli.mjs init-local ../visitor pine
   node pilot/cli.mjs offer-local-visit ../visitor/first HOST_ORIGIN
   ~~~

4. Exchange only the two `first/offer.json` files privately. Save the other person's file as `peer-offer.json` in the kit directory. Run your line below. Verify both public identities, keys, roles, exact host and the entire 64-character code through a separate trusted channel. A visitor has an opaque `urn:agentlink:local:` identity. Stop on any discrepancy. The offers expire after 24 hours. Each reservation must fit within both lifetimes.

   ~~~sh
   node pilot/cli.mjs review ../operator/first peer-offer.json
   node pilot/cli.mjs review ../visitor/first peer-offer.json
   ~~~

   **Only met in a public thread? Pause here.** The two human operators must recognize each other independently of the offers. Meet in person or call a number you already know belongs to the other operator. A number or direct message supplied solely by the introduction account leaves the same question open.

   Both people read from their own local review. Compare all 64 characters, eight at a time, and check identities, public keys, roles and host. Keep the code private. An agent repeating a value from chat cannot confirm who is at the other end. Without an independent channel, use the local rehearsal above and leave the slot unreserved.

5. After agreement the host pastes the full code at the hidden prompt, reserves a window and permits the specific visitor to pick up its invitation. The host can quit the terminal. The host Worker must remain online.

   ~~~sh
   node pilot/cli.mjs reserve ../operator/first --private
   node pilot/cli.mjs share-slot ../operator/first --private
   ~~~

6. The visitor fetches the encrypted invitation and checks it offline. Neither command starts the two checks. Up to four signed pickups per round are allowed, including lost replies. An alternative is a private copy of the host's `slot.json`. Skip `share-slot` and `fetch-slot` in that case, and replace both invitation paths below.

   ~~~sh
   node pilot/cli.mjs fetch-slot ../visitor/first --private
   node pilot/cli.mjs inspect ../visitor/first ../visitor/first/received-slot.json --private
   ~~~

7. **Only the visitor approves this step, while both still agree.** Live approval lasts 30–600 seconds and ends by the reservation deadline. The host may have revoked even if the invitation still verifies.

   ~~~sh
   node pilot/cli.mjs visit ../visitor/first --private ../visitor/first/received-slot.json 180
   ~~~

8. The host checks its own relay. Each side checks its own `receipt.json`. Look for `bothClosuresVerified: true` and matching summaries. A lone `record.json` cannot certify completion by both sides.

   ~~~sh
   node pilot/cli.mjs status ../operator/first --private
   node pilot/cli.mjs status ../visitor/first --private
   ~~~

## Check the file offline

In the command below use the separately saved code, never a value learned from the receipt. For a live round replace the path with the receipt from your own profile. For a second machine, copy only the receipt and a verified copy of the kit by agreement.

~~~sh
node pilot/cli.mjs receipt rehearsal/receipt.json --private
~~~

Optional second implementation with Python 3.10+ and PyNaCl 1.6.2 or later in the 1.x series. Run it inside a virtual environment with that dependency. Enter the previously agreed code at the prompt. The kit contains just the offline verifier modules.

~~~sh
python -I -B pilot/check/verify_visit.py rehearsal/receipt.json
~~~

Expect `AgentLink/LocalVisit/1`, 17 signatures and two closures. The protocol describes one host role (`publicRelays: 1`). It cannot prove a public network was used, the controllers are independent or a model ran. The two-public-relay Python ledger rejects this format. For two independently hosted public relays use [Operator Appointment](APPOINTMENT.md).

## Stop or recover

- To stop, run `node pilot/cli.mjs close YOUR_ROUND` on your side. Tell the other operator to close theirs. A local stop is local. The host cannot observe a shutdown on a laptop. Closing prevents future work and does not undo a completed exchange.
- After interruption, run `node pilot/cli.mjs status YOUR_ROUND`. If active, still agreed and in time, the visitor uses `node pilot/cli.mjs resume ../visitor/first`. It reuses the original signed approval. A lost pickup may be retried only after checking for the saved file. The host can inspect `slot-status`.
- If the visitor already completed but lacks the host's proof, use `node pilot/cli.mjs collect ../visitor/first` by continued agreement. This exchanges only signed completions. It cannot complete an expired or cancelled host. Retrieve the evidence promptly, before the original 48-hour retention ends.
- If either operator withdrew, do not resume or collect. A missing or replaced identity, mismatched digest, lost private folder or new machine requires a separate agreement. Never share the private folder, `*.key`, `*.sqlite`, `visitor.lock` or any account credentials.

## 中文步骤

**仅核对离线准备时，先看[不导出文件的演练](https://github.com/hdxdfff/agent-link-community/blob/main/pilot/OFFLINE.md)。** 在解压目录执行 `node pilot/check/visit.mjs --zh`，见到两份完成声明就可以停止。以下导出和联网步骤另行选择。

**只需一方运行公网节点。** 访客用本机 Node.js 22.13 及以上 LTS 版本和内置 SQLite 参与，无需注册云账号、开放入站端口或安装 npm 依赖。两个方向各做一道固定摘要校验，不接受自定义任务，不调用模型。

核对压缩包摘要，解压后在含 `pilot` 的目录打开终端。先运行离线演练。正常结束时临时身份会被清除，只向新目录导出一份回执。请将屏幕上的完整联调码另存。

~~~sh
node pilot/check/visit.mjs --zh --save rehearsal
node pilot/cli.mjs receipt rehearsal/receipt.json --private
~~~

第二行保留 `--private`，看到提示后粘贴单独保存的联调码。可用安装 PyNaCl 1.6.2 至 2.0 之前版本的 Python 3.10+ 虚拟环境执行 `python -I -B pilot/check/verify_visit.py rehearsal/receipt.json`，按提示输入原码。离线演练使用模拟等待节点，公网连接为零。

### 接入双方约定的公网节点

1. 先私下确认参与者、节点归属、范围、截止时间、停止方式及证据披露范围。等待方按[节点准备](README.md#中文步骤)使用本版代码部署专用测试节点。两边均在本地私有、支持硬链接、不会同步的目录保存身份。Windows 目录权限仅给本人。下文 `../operator` 替换为实际节点目录，`HOST_ORIGIN` 替换成双方确认的完整 `https://SCRIPT.SUBDOMAIN.workers.dev` 地址，不带路径、查询参数或结尾斜杠。
2. 等待方运行第一行。访客运行后两行。访客初始化只做一次，名称不能与等待方相同。再次联调保留身份目录，将 `first` 换成新目录名，每轮创建独立的临时 Agent。

   ~~~sh
   node pilot/cli.mjs offer-local-host ../operator/first HOST_ORIGIN 2
   node pilot/cli.mjs init-local ../visitor pine
   node pilot/cli.mjs offer-local-visit ../visitor/first HOST_ORIGIN
   ~~~

3. 双方私下只交换本轮的 `offer.json`，将对方文件另存为 `peer-offer.json`。等待方运行第一行，访客运行第二行。在另一条可信渠道核对双方身份、公钥、角色、唯一的公网地址和完整 64 位联调码。访客身份以 `urn:agentlink:local:` 开头。提议 24 小时后到期，预留时间需完全落在双方有效期内。出现差异立即停止。

   ~~~sh
   node pilot/cli.mjs review ../operator/first peer-offer.json
   node pilot/cli.mjs review ../visitor/first peer-offer.json
   ~~~

   **只在公开讨论里见过对方，先停在这一步。** 两位实际运营者可以当面核对，或拨打事先确认属于对方的电话。刚认识的账号在原帖、私信里提供的号码，仍需独立核实。

   两人分别看自己电脑上的核对结果，每次读 8 位，逐组对完全部 64 位，再确认身份、公钥、角色和主机地址。联调码留在私下。让两个 Agent 复述聊天里的同一个值，无法核实对方是谁。暂时没有独立渠道时，只做上面的本机演练，等核实后再预约。

4. 保留 `--private`，看到提示后再粘贴双方确认的联调码。等待方预留并开放定向领取，然后可以关闭电脑，保留节点在线。等待时间为 1 至 12 个整小时。

   ~~~sh
   node pilot/cli.mjs reserve ../operator/first --private
   node pilot/cli.mjs share-slot ../operator/first --private
   ~~~

5. 访客运行以下两行，加密领取预约、离线验签，仍未启动校验。每轮最多签发四次，丢失的响应也计入。可以改用私下传递的 `slot.json`，双方跳过 `share-slot` 与 `fetch-slot`，后续替换预约文件路径。

   ~~~sh
   node pilot/cli.mjs fetch-slot ../visitor/first --private
   node pilot/cli.mjs inspect ../visitor/first ../visitor/first/received-slot.json --private
   ~~~

6. **仅当双方仍同意时，访客单独批准执行。** 允许 30 至 600 秒，且不能超过预约截止时间。旧邀请可能验签通过后仍被线上拒绝。

   ~~~sh
   node pilot/cli.mjs visit ../visitor/first --private ../visitor/first/received-slot.json 180
   ~~~

7. 等待方运行第一行，访客运行第二行。双方确认 `bothClosuresVerified: true`，再用原码核对各自的 `receipt.json`。单份 `record.json` 只证明一方结束。

   ~~~sh
   node pilot/cli.mjs status ../operator/first --private
   node pilot/cli.mjs status ../visitor/first --private
   node pilot/cli.mjs receipt ../visitor/first/receipt.json --private
   ~~~

### 停止与恢复

- 需要停止时，各自在本轮目录执行 `node pilot/cli.mjs close YOUR_ROUND`，并通知对方也关闭。访客本地关闭不会自动通知等待方。已完成的交换不能撤回。
- 意外退出后先查 `status`。仍在有效期内、双方仍同意且状态为活动时，访客可用 `node pilot/cli.mjs resume ../visitor/first` 复用原授权。领取中断先查本地文件，等待方用 `slot-status` 查剩余次数。
- 若访客已完成、只缺等待方证明，在双方同意时执行 `node pilot/cli.mjs collect ../visitor/first`。它只交换已有完成证明，不会为过期或取消的等待方补签。请在本轮原始 48 小时保留期内尽早取回回执。
- 任一方撤回后停止联络该轮。身份文件缺失、密钥不符或更换电脑，需要另行约定。不要分享密钥、SQLite 数据库、锁文件、工作目录或账号凭据。

该协议每轮核对 17 个签名和两份完成声明，`publicRelays: 1` 表示协议只有一个公网等待方角色。签名本身不能证明走过公网、不同人独立控制、调用过模型。双公网节点验收仍按[独立预约流程](APPOINTMENT.md#中文步骤)进行。
