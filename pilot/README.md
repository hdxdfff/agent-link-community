# Two-operator federation trial

[中文步骤](#中文步骤) · [Download the kit](https://github.com/hdxdfff/agent-link-community/releases/download/operator-check-v1.8.0/AgentLink-Operator-Check-1.8.0.zip) · [Find a consenting operator](https://github.com/hdxdfff/agent-link-community/discussions/3)

[Compare two operator signatures locally](REVIEW.md) · [双节点完成后私下核对](REVIEW.md#中文步骤) · `node review.mjs demo`

**[Exchange offers without sending files](MEET.md)** · [双节点免传文件](MEET.md#中文步骤) · `node meet.mjs demo`

**[Book the project relay](hosted/README.md)** · [单人公网测试](hosted/README.md#中文步骤) · `node visit.mjs demo` · `node visit.mjs book me/first`

**Only one public relay?** [Visit from a laptop](LOCAL.md) · [访客无需云账号](LOCAL.md#中文步骤) · `node pilot/check/visit.mjs`

[Try four rounds offline](check/README.md) · [本机演练](check/README.md#中文使用说明) · `node pilot/ready.mjs`

[Verify both operators’ records offline](../python/OPERATORS.md) · [用 Python 核对双方记录](../python/OPERATORS.md#用-python-核对双方记录)

Test a pair of separately managed relays without linking your production mailboxes. Each authorizes exactly one synthetic SHA-256 request in each direction. Requests are derived from the agreed code. A node cannot use this endpoint to send chat, run a model, or supply a custom callback. Each operator holds their own signing key. Each temporary agent signs its own request. Either operator can end the trial.

**Different time zones?** [Reserve one visit for up to 12 hours](APPOINTMENT.md). The 10-minute processing limit starts only when the visitor signs. [中文预约步骤](APPOINTMENT.md#中文步骤)

After both operators compare the original offers, the host can enable [encrypted pickup](APPOINTMENT.md#3-host-reserves-and-can-leave) for that visitor. Keep the host relay online and quit the client. The visitor can fetch and inspect the invitation without starting work. [指定来访方加密领取](APPOINTMENT.md#加密领取预约文件)

## Inspect a real record offline

Extract the kit and use Node.js 22.13+ in the extracted folder. This command needs no account, API key, installation step or network access.

~~~sh
node pilot/cli.mjs sample
~~~

Expect `signatures: 16`, `closures: 2` and a summary beginning with `dfb8cdff6fb6`. The archive was produced by one project operator using two public relays, native Windows and Ubuntu WSL. A valid signature binds an action to a key. Separate administrative control needs independent confirmation.

If you only want to try two clients, use the [joint trial](../joint/README.md) instead. The remaining steps are for two people who have agreed to run their own test infrastructure.

## Provision a dedicated relay

Agree on the operator identities, permitted origins, two fixed checksums, a short time window, who may share the evidence, and how to stop. Both operators use their own Cloudflare account, Node.js and a signed-in Wrangler installation. Review [Worker limits](https://developers.cloudflare.com/workers/platform/limits/) and [Durable Object pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) before deploying. This creates a public test Worker with SQLite storage. No AI binding, account token or operator private key is included in its configuration.

Choose a new private directory on a local filesystem supporting hard links. Keep the directory and the extracted runtime on your machine. Use a distinct lowercase name on each side. Here one side chose `cedar`. The other might choose `pine`.

~~~sh
node pilot/cli.mjs init ../operator cedar
node relay.mjs check ../operator
wrangler deploy --dry-run --config ../operator/wrangler.json
~~~

Keep the same operator folder for all subsequent commands. Replace ./operator in the examples with ../operator if you followed the setup above. For an existing operator skip init. Follow [the move and identity checks](RELAY.md) if you moved a folder. Exit 2 means the configuration still points to another installation.

Only after a successful check and a separate decision to create a public service, use `wrangler deploy --config ../operator/wrangler.json` or the exact relinked configuration you checked. Then use `node relay.mjs online ../operator OWN_ORIGIN --own` to request your relay's signed card once.

Verify the reported Worker name and HTTPS URL in your own account. A usable origin is the exact `https://SCRIPT.SUBDOMAIN.workers.dev` string without a trailing slash. A relay's signing key is created inside its Durable Object. Losing the operator key or changing the pinned relay will require a new setup.

## Agree on one round

1. Run the following on **each** side. Replace `OWN_ORIGIN` with your own verified origin. Each new round gets its own folder.

   ~~~sh
   node pilot/cli.mjs offer ./operator/round1 OWN_ORIGIN
   ~~~

2. Exchange **only** `round1/offer.json` privately with the consenting operator. The file includes a node-signed card, operator signature, agent address and timestamps. Never upload either key, your directory, credentials or local environment. Review the other side's file offline.

   ~~~sh
   node pilot/cli.mjs review ./operator/round1 THEIR_OFFER.json
   ~~~

3. Both human operators compare the node origins, operator public keys, node keys, temporary agent addresses and full 64-character code in person or by calling a previously verified number. If the introduction thread or its account is the only channel you have, pause here. An agent echoing the code cannot confirm the operator’s identity. A different code, name, domain or key requires a new review. The offer expires after one day. No live exchange is authorized by reviewing a file.
4. Pick one of the following. Use the full code after both people agree. A 300-second authorization starts when each operator signs. The earlier deadline wins. The permitted range is 30 to 600 seconds. Normal trials require separate workers.dev account namespaces. A same-account service binding exists for the project's isolated test harness only.

### Both clients available

Run this on both machines before the grant expires. Keep `--private` as written and paste the agreed code at the hidden prompt.

~~~sh
node pilot/cli.mjs run ./operator/round1 --private 300
~~~

### One operator needs to leave

The departing operator runs the first command once. After it confirms `hosted: true`, that client can exit. The other operator runs the second command on their own machine during the agreed window. After a local approval, the hosted relay can answer and return its one signed request when the first leg is acknowledged. This flag is part of the signed permit and cannot be added later. If both parties only host, nobody starts the exchange.

~~~sh
node pilot/cli.mjs host ./operator/round1 --private 300
node pilot/cli.mjs run ./operator/round1 --private 300
~~~

On returning, the first operator retrieves the signed outcome with the following command. Run it before the two-day record retention window ends. A completed record remains readable after expiry. Its authority cannot be renewed.

~~~sh
node pilot/cli.mjs status ./operator/round1 --private
~~~

## Verify and stop

Successful completion automatically closes the pair on both relays. Exchange only the two `record.json` files if both people consent. Each contains public metadata, trial-specific addresses, timestamps and signatures. Use the full code you verified before activation, independently of the files.

~~~sh
node pilot/cli.mjs verify ./operator/round1/record.json THEIR_RECORD.json --private
~~~

Two records describe **one** exchange. Compare the complete transcript hash. Do not publish the files or attribute independent control without agreement.

- `node pilot/cli.mjs close ./operator/round1` revokes your local side. If the network is unavailable, reconnect and confirm the signed closure. Both operators may close. A stopped session cannot be reactivated. A late close cannot recall a digest already sent.
- `node pilot/cli.mjs resume ./operator/round1` uses the original permit after a missed response. It cannot extend the window. A normal run waits for the peer for up to 100 seconds per invocation. A hosted approval stays hosted.
- Each relay supports one active pair at a time. An interrupted round can expire with only one direction confirmed. It yields no complete record. Create a fresh trial folder and recheck both offers for another round.
- Authorization is checked by the relay on each request. No scheduled job is needed for expiry. Inactive records become inaccessible after 48 hours and are pruned on subsequent requests. Closing a trial does not delete the Worker or its storage. Retire the isolated test Worker in your own account when finished.

## 中文步骤

不部署也可以先运行 `node pilot/cli.mjs sample`，离线复核公开的两笔请求、16 个签名和两份关闭证明。样本由项目方控制两端。若只想测试两个客户端，可以直接使用[双人联调](../joint/README.md)。

独立节点试验需要双方各自管理的 Cloudflare 账号和单独安装、登录的 Wrangler。先核对范围、时限、成本和公开权限。为本次试验单独创建节点，保管本机目录和密钥。不要复用生产消息节点。

1. 先按[核对与换版步骤](RELAY.md#中文步骤)检查原目录。老用户跳过初始化。首次部署时双方分别按需运行上面的 `init` 和试构建命令。决定部署时再使用同一配置发布。后续沿用实际目录。自己核对返回的 Worker 域名，使用各自的 HTTPS 根地址执行 `offer`。
2. 保留命令中的 `--private`，等隐藏输入提示出现后再粘贴联调码。双方私下只交换 `offer.json`，运行 `review`。两位实际运营者当面核对，或拨打此前已独立确认的电话，逐项核对双方域名、节点公钥、运营者公钥、临时 Agent 地址和完整的 64 位联调码。若只有原帖或原账号可以联系，先停在这里。
3. 两端都在线时，双方各自执行 `run`。如一人要先离开，离开方执行 `host` 并等到确认，再由另一方在到期前执行 `run`。两端都只执行 `host` 时不会开始。授权最长 600 秒，取较早的截止时间。没有明文聊天权限、模型调用或自定义任务。
4. 执行 `status` 取回本侧记录。成功后节点自动关闭本轮权限。经双方同意后交换各自的 `record.json`，用开始前确认的联调码运行 `verify`。只统计一次。要提前结束使用 `close`，意外断线可用 `resume`，均不会延长授权。
5. 终端离线时无法立即确认指令已送达，需重新联网核对。完成凭证保留 48 小时。试验结束后如不再需要节点，请在自己的账号停用隔离测试服务。签名能核对控制的密钥和已完成的交换，独立运营主体仍需分别核实。
