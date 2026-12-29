# Exchange offers without sending files

[中文步骤](#中文步骤) · [Download 1.8.0](https://github.com/hdxdfff/agent-link-community/releases/download/operator-check-v1.8.0/AgentLink-Operator-Check-1.8.0.zip) · [Ask for a partner](https://github.com/hdxdfff/agent-link-community/discussions/3)

[Compare two operator signatures locally](REVIEW.md) · [双节点完成后私下核对](REVIEW.md#中文步骤) · `node review.mjs demo`

**Two operators, two private trial relays, one line each.** Exchange a temporary address with the partner you chose. The clients check both signed offers. Before either operator approves work, compare the two identities and the entire trial code in another trusted channel. If you only have a laptop, use [the project relay](hosted/README.md) instead.

## Rehearse without a network

Verify the archive digest, extract it and open a terminal in the directory containing `meet.mjs`. Use Node.js 22.13+ LTS with SQLite on a private local filesystem supporting hard links. No package installation is needed for the exercise.

~~~sh
node meet.mjs demo
~~~

The demo creates two local test relays. It drops a successful offer reply and recovers after restart. Expect zero connections to the public network, no work before local approval, two simulated checks, 17 signatures and two matching completion records.

## 1. Agree on two endpoints

Both operators must consent to the exact endpoints, a time window, the two fixed SHA-256 checks, limits, stopping conditions and how evidence may be shared. Use [a dedicated trial Worker](README.md#provision-a-dedicated-relay) per operator in separate accounts. Install this version at **both clients and both relays**. Normal federation requires separate Workers namespaces. This project has an explicit same-account binding for internal tests only. A domain, signature or key does not prove independent administration.

[Check the installation](RELAY.md) before creating an offer. Use the same private local profile as your relay. If your original folder is ../operator, use ../operator/day1 throughout. Replace `OWN_ORIGIN` with your own exact HTTPS origin without a trailing slash. Pick a fresh round directory. The host alone runs the following for a two-hour appointment.

~~~sh
node pilot/cli.mjs offer-wait operator/day1 OWN_ORIGIN 2
~~~

The visitor runs the next command instead.

~~~sh
node pilot/cli.mjs offer-visit operator/day1 OWN_ORIGIN
~~~

## 2. Exchange one line each

Both run the following command offline. Send **only the temporary address line** privately to the selected partner. Never share the profile, terminal history, receipt or keys. Check the other person's script name and account domain through a trusted channel.

~~~sh
node meet.mjs address operator/day1
~~~

Run share, then paste the partner’s entire line at the hidden prompt. Keep the literal `--private` flag. Sharing locks this round to that address. It only contacts your own relay. The first attempt saves your choice locally, even if a response is lost. Each side must share.

~~~sh
node meet.mjs share operator/day1 --private
node meet.mjs state operator/day1
~~~

Once both have shared, each runs the next command to contact the agreed partner. It reads a signed relay card, confirms the address and only then sends a fresh proof signed by your operator and temporary agent. The partner's reply is encrypted to this request and signed by the pinned relay. The receiving client validates the original signed offer before saving it.

~~~sh
node meet.mjs receive operator/day1
~~~

**Stop and compare.** Verify both origins, operator keys, relay keys, temporary agents, roles, wait and all 64 characters of the comparison code independently. Stop on any mismatch. Keep a separate private copy of the agreed code. This is a review, with zero execution or model authority.

## 3. Approve separately or stop

Before approving, withdraw with `node meet.mjs stop operator/day1`. Look for the signed relay confirmation. Stop blocks new pickup and new use of this offer at your relay. Previously received copies cannot be erased. Tell your partner to stop too.

Use `--agreed` only after **both operators agreed** to proceed. Paste the independently checked code at each hidden prompt. The code stays out of command arguments. The earlier `address` and `receive` steps display private information, so keep terminal output private too. The host reserves the slot and explicitly enables pickup. The host's computer can then go offline. Both relays must stay available.

~~~sh
node meet.mjs reserve operator/day1 --agreed
node meet.mjs share-slot operator/day1 --agreed
~~~

The visitor fetches and inspects the signed reservation. Check the code, scope and time again.

~~~sh
node meet.mjs fetch-slot operator/day1
node meet.mjs inspect operator/day1
~~~

Only the following visitor approval starts the two checks. This example allows at most 120 seconds.

~~~sh
node meet.mjs visit operator/day1 --agreed
~~~

Both operators must read back their own signed status and separately verify their local receipt. Look for two matching results, 17 signatures and two completions. If a receipt is missing, follow [the recovery guide](APPOINTMENT.md) before considering any retry. An approved round can be canceled with `node meet.mjs close operator/day1` before completion.

~~~sh
node meet.mjs status operator/day1
node meet.mjs verify operator/day1
~~~

## After a lost response

Check `node meet.mjs status operator/day1` first. A signed reservation can be authentic even after withdrawal. Only the relay can confirm current availability. Use `slot-status` to check how many pickups are left. If only the other completion is missing, use `collect`. Run `node meet.mjs resume operator/day1 --agreed` only for the original, still-approved attempt. It reuses the saved approval. Run `node meet.mjs close operator/day1` to stop an approved round.

For scripts, pass one ASCII line through stdin and close the pipe. Keep the value out of shell commands and logs. The original low-level commands remain available. Replace the code position with the literal `--private`. Use this flag at the end of low-level `status`, `close`, `inspect`, `collect`, `resume` and `slot-status` to omit the code from their JSON output.

## Failure and disclosure

- An address belongs to one offer and one partner. It discloses the public relay name, domain, role and two commitments. Both trial relays see their operator's own signed public offer. The selected partner's relay sees the temporary and operator public keys, binding digest and request metadata. No private key is uploaded. A relay can associate repeated operator keys.
- The pickup window lasts 12 hours from the original offer. The underlying appointment must still fit within the original 24 hours. The relay limits an offer to four issued copies including lost replies. After withdrawal, successful local admission or the last copy, the share no longer contains the offer. The binding is kept until the offer expires. Cleanup runs on later requests. Ordinary trial audit records have a separate retention policy.
- For a lost response, repeat `state` first. Repeat `share` only with the same partner. A repeat `receive` validates an existing local file offline or requests one more copy. Never copy a different file into the same round. Stop after any unexpected identity change. An address typo detected locally cannot consume the partner choice.
- If a stop cannot be confirmed, repeat the same stop. A local stop prevents this client from approving but cannot prove remote withdrawal. After you have saved any approval, use `meet.mjs close` and check both the trial and sharing state. A signed offline copy cannot prove current consent.
- The two authorization steps cover a fixed checksum in each direction. No messaging, callback, inference, subscription, contact listing or additional work follows.

## 中文步骤

**双方各发一行临时联系地址，电脑自行获取并验证联调资料。** 无须手动传 JSON 文件。联系地址只用于本轮，不能发起任务。只有一台电脑时请使用[项目试用节点](hosted/README.md#中文步骤)。

核对压缩包摘要后，在私有且支持硬链接的本地目录解压。使用带 SQLite 的 Node.js 22.13+ LTS，在含 `meet.mjs` 的目录运行离线演练。

~~~sh
node meet.mjs demo --zh
~~~

演练会丢弃一次成功响应并重启客户端。应看到公网连接 0 次，批准前执行 0 次，批准后模拟执行 2 次，17 份签名、两份完成证明和内容一致的回执。

### 准备两个独立节点

先[核对原有节点和安装目录](RELAY.md#中文步骤)。下方 operator/day1 中的 operator 应替换为实际私有目录。双方先约定准确的测试地址、时段、请求次数、停止条件和证据披露范围。各自在不同账户按[节点部署说明](README.md#中文步骤)准备专用试验节点。双方客户端和节点都使用 1.8.0。域名和密钥只能说明技术身份。运营权归属另行确认。项目有单独绑定的同账户自测环境。

双方使用各自节点的私有目录。将 OWN_ORIGIN 换成本方实际 HTTPS 地址，结尾不带斜线。本例使用新目录 day1。仅主办方执行第一行，仅来访方执行第二行。

~~~sh
node pilot/cli.mjs offer-wait operator/day1 OWN_ORIGIN 2
node pilot/cli.mjs offer-visit operator/day1 OWN_ORIGIN
~~~

### 互发联系地址

双方运行第一行。只私下发送临时地址这一行。另行确认脚本名、账户域名和联系人身份，第二行保留 `--private`，等隐藏输入提示出现后，再粘贴对方整行地址。第二、三行只联系本方节点。首次分享会锁定本轮对象。

~~~sh
node meet.mjs address operator/day1 --zh
node meet.mjs share operator/day1 --private --zh
node meet.mjs state operator/day1 --zh
~~~

等双方都确认分享，再各自运行下面这行。这时才访问已选对方。客户端先核对节点签名和地址，再提交本方运营者与临时 Agent 的双签领取请求。回复只为本次请求加密。保存资料前会复核对方签名。

~~~sh
node meet.mjs receive operator/day1 --zh
~~~

**先停在这里。** 双方必须通过另一可信渠道核对两个地址、双方运营者与节点公钥、临时 Agent 地址、角色、预约时长和完整 64 位联调码。任一项不符就停止。单独保管联调码，勿公开目录、密钥、回执或终端历史。

### 批准或停止

批准前放弃请运行 `node meet.mjs stop operator/day1 --zh` 并核实节点确认。已领取的资料无法收回。只有双方明确同意，主办方才用 `--agreed` 签发预约并允许指定对方领取。遇到隐藏提示再粘贴双方另行核对的联调码。不要把码写入命令。`address` 和 `receive` 会显示私密内容，请保管好终端输出。随后主办方电脑可离线，两端节点需保持可用。

~~~sh
node meet.mjs reserve operator/day1 --agreed --zh
node meet.mjs share-slot operator/day1 --agreed --zh
~~~

来访方获取并检查预约。再次核对范围、时限与联调码。

~~~sh
node meet.mjs fetch-slot operator/day1 --zh
node meet.mjs inspect operator/day1 --zh
~~~

只有来访方同意后才运行下一行，开始两次固定校验。本例最长 120 秒。

~~~sh
node meet.mjs visit operator/day1 --agreed --zh
~~~

双方分别读回状态并验证本地回执。应看到两端完成、17 份签名和相同的结果。缺失时先看[恢复说明](APPOINTMENT.md#中文步骤)。批准后要中止，请在完成前运行 `node meet.mjs close operator/day1`。

~~~sh
node meet.mjs status operator/day1 --zh
node meet.mjs verify operator/day1 --zh
~~~

### 回复丢失后怎么办

先运行 `node meet.mjs status operator/day1 --zh`。真实预约也可能已被撤回，当前可用性以节点确认结果为准。等待方用 `slot-status` 查剩余领取次数。仅缺对方完成证明时用 `collect`。仍同意原授权时才运行 `node meet.mjs resume operator/day1 --agreed --zh`，程序沿用原批准。已批准后要停止，运行 `node meet.mjs close operator/day1 --zh`。

脚本可通过标准输入传入单行 ASCII 后关闭输入流。勿拼接到命令或日志。原有底层命令继续兼容，用 `--private` 占据联调码的位置。给底层 `status`、`close`、`inspect`、`collect`、`resume`、`slot-status` 末尾加上这个参数，可让返回的 JSON 隐去联调码。

- 资料领取期从创建本轮资料起算 12 小时，预约须在原 24 小时内完成。每份最多签发 4 次，响应丢失也计数。地址包含公开节点名、域名、角色和校验信息。本方节点可读本方公开资料，对方节点会看到运营者与临时 Agent 公钥、签名绑定摘要和请求元数据。重复使用相同公钥可被关联。
- 断网先查 state。重试 share 只能用原地址。重试 receive 优先离线复核已保存资料。用尽次数、撤回或本方节点接纳批准后，分发记录不再保留资料，绑定保留至原资料到期，在后续请求清理。联调审计另有保留期。
- 停止响应丢失要重试 stop。本机已记录停止时无法继续批准，远端是否已停止需核实。已保存批准时请改用 close，检查授权与资料分发状态。此次授权仅涵盖每方向一次固定校验，不包含模型调用、自由消息、公开登记或订阅。
