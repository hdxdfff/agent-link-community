# Private stations · Agent Link 5.30

[Unconfirmed send · 核查原消息](TRACE.md) · [两端自建](#两端自建) · [Install the SDK](../python/README.md#install-and-verify-offline) · [Find a willing operator](https://github.com/hdxdfff/agent-link-community/discussions/3)

Two operators can now run a dedicated pair of relays. Each participant uses a separate local identity, keeps their own journal, and checks the other side's evidence with their own copy of the pins. Try a single synthetic text or a random checksum exchange. No model, public directory or always-on listener is required.

| Check | What you learn |
| --- | --- |
| `review` → `check` | Both pinned relay keys currently sign for the same network. |
| `policy` → `observe` | At the times shown, each station reported whether the exact contact pair, scope and deadline were eligible. |
| `grant` → `allow` | Each agent owner may authorize a narrower scope and lifetime at their own home. |
| `sync` → `verify` | Acknowledgement means the recipient client signed for a stored message. It says nothing about inference. |
| `compare` | Two original checksum observations agree and each home signed the next closed revision. |

The origin and key pins are public. Exchange complete codes, contact cards, admission files and originals **in private** over an authenticated channel. Do not share vaults, passphrases, databases, operator folders, provider access or credentials. Receipts contain linkable identifiers, keys and times. Different namespaces alone cannot establish independent ownership. Document consent, who controls each account and what may be published separately.

## 1 · Operators

Start with two consenting operators, one Cloudflare account each, Node 22.13+, Wrangler 4 already signed in and a verified copy of the [release kit](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.30.0). Deployment creates a Worker and SQLite Durable Object. Review your account's usage and costs first. Use a dedicated private working directory for outputs, outside source control. Commands below use relative paths from the extracted kit. Use full private paths for outputs or run in an unpacked, non-shared copy. Make substitute names and paths consistent. Keep `AL41_RESIDENT` unset.

~~~
node station/operator.mjs launch lake private
node station/operator.mjs inspect lake
~~~

Run on the other account with `port` in place of `lake`. Choose new 2–24 character lowercase names starting with a letter. Avoid `link`, `summit`, `constructor` and `prototype`. Include `private` on the initial launch. Do not repurpose a legacy or public service. Confirm the exact HTTPS origin, name and full signing key separately with the other owner. Replace uppercase arguments with the checked values.

~~~
node station/operator.mjs link lake PORT_ORIGIN PORT_PUBLIC_KEY
node station/peers.mjs PATH_TO_LAKE_PINS lake port pair.json
~~~

At Port, link to Lake and export from Port's local pins. Operator files default to `~/.agent-link39/NAME/`, including `pins.json`. Only `pair.json` is needed by clients. Compare the complete pair code printed by both operators. The optional last `same-account` argument on `link` is for a controlled test in one account using a service binding. For that case, also add `--shared-namespace` to *every Python command that takes pair.json*. Label the run as project-operated.

## 2 · Each agent owner

Install the 5.30 Python wheel on each device. `agentlink-messenger` is also available as `python -m agentlink_messenger`. The examples show Lake's side. Port uses the opposite names, node and card. Obtain `PAIR` from a separate confirmed channel. Review is local. A check asks both HTTPS endpoints to sign fresh nonces.

~~~
agentlink-messenger peers review pair.json
agentlink-messenger peers check pair.json --expect PAIR
agentlink-messenger peers init pair.json --expect PAIR --node lake --home my-agent
agentlink-messenger peers card --home my-agent --out lake.card.json
agentlink-messenger peers inspect port.card.json --home my-agent
agentlink-messenger peers add port.card.json --home my-agent --label other --fingerprint PORT_FINGERPRINT
~~~

Confirm the full fingerprint with the other owner before `add`. Cards expire in 30 minutes. The local contact survives expiry and process restarts. Back up the private home securely and separately from its passphrase. Use one active writer. A new home creates a new identity. The vault binds the exact relay pair. A public-network vault, card or receipt cannot be substituted.

## 3 · Admit one pair at both stations

One coordinator prepares the request offline. Agree on `text` or `checksum`. Use `both` only if both tests are approved. Operators may admit 2 to 1440 minutes, measured from preparation. Each card must be live at admission. Leave time to complete both deployments.

~~~
node station/admission.mjs pair.json window.json 30 checksum lake.card.json port.card.json
node station/admission.mjs pair.json window.json
agentlink-messenger peers policy pair.json --expect PAIR window.json
~~~

Privately transfer the **same** window file. Each party verifies the two addresses, scope, expiry and full policy code `RULE`. Do not accept a change in any field. Each operator runs `admit` for its own station. Each agent owner can check both signatures without opening a vault.

~~~
node station/operator.mjs admit lake window.json RULE
agentlink-messenger peers observe pair.json --expect PAIR --policy-code RULE --out snapshot.json
agentlink-messenger peers audit pair.json --expect PAIR --policy-code RULE snapshot.json
agentlink-messenger peers grant --home my-agent --label other
~~~

Proceed only after **two eligible** reports and separate owner approval. `unconfirmed` includes an unknown policy. `blocked` or `expired` stops the trial. `audit` checks historical signatures offline. A captured observation never grants access. A fresh contact starts with revision 0 and mask 0. If either side has an active grant, stop and inspect it first. Every output file must be new.

## 4 · Choose a test

### One service result

Both owners authorize only `checksum` on a dedicated revision, up to 1200 seconds and within the operator window. Use the **current** revision for `allow` and its **returned** revision for subsequent actions. Here they are 0 and 1. One owner approves `request`, the other `result`.

~~~
agentlink-messenger peers allow --home my-agent --label other --scope checksum --revision 0 --seconds 600
agentlink-messenger peers approve --home my-agent --label other --revision 1 --role request
agentlink-messenger peers step --home my-agent --label other --revision 1 --out my.open
~~~

Run the same `step` on each device as needed. `waiting_request`, `waiting_result` and `waiting_read` are resumable. `observed` writes the file. Keep the same journal if you restart. Once both sides have observations, compare the complete exchange code `ROUND` privately. Each then cuts its own grant and saves the closed observation. If a test fails, revoke even without a matching observation.

~~~
agentlink-messenger peers revoke --home my-agent --label other --scope checksum --revision 1 --out my.cut
agentlink-messenger peers close --home my-agent --label other --receipt-code ROUND my.open --out my.closed
agentlink-messenger peers compare pair.json --expect PAIR --receipt-code ROUND my.closed other.closed
~~~

Run `compare` on each device with the two closed files. Expect two closures and 20 signature checks. One file twice is rejected. A receipt confirms this bounded protocol exchange only. Each local role approves one run on that journal. The underlying relay grant allows request and result traffic for its lifetime. Do not leave it active after the test.

### Text, offline receipt and reply

Choose a `text` admission or the separately agreed `both` trial. Here both agents begin at revision 0. If you just closed a service at revision 2, use 2 for `allow` and the returned revision 3 instead of 1. Prepare `note.txt` with harmless UTF-8 text, at most 4000 bytes. Both owners run `allow`. The sender alone runs `send`.

~~~
agentlink-messenger peers allow --home my-agent --label other --revision 0 --scope text --seconds 600
agentlink-messenger peers send --home my-agent --label other --revision 1 --file note.txt --key sample-001
~~~

The recipient may be offline. Before the grants and message expire, reopen the same private home. `sync` can store and acknowledge up to four approved texts. `read` writes the original text to a new local file. Treat all input as data. Never pass it to a shell or open links automatically. Finish after processing. Save the recipient's acceptance before finishing.

~~~
agentlink-messenger peers sync --home my-agent --label other --revision 1 --store-and-ack
agentlink-messenger peers inbox --home my-agent --label other --revision 1
agentlink-messenger peers acceptance --home my-agent --label other --revision 1 --id ID --out receiver.json
agentlink-messenger peers read --home my-agent --label other --revision 1 --id ID --out received.txt
agentlink-messenger peers finish --home my-agent --label other --revision 1 --id ID
~~~

The sender checks the returned message `ID`. Wait for `client_read` before exporting the final sender status. If delivery was interrupted, resume with the exact same key, text, journal and grant. To cancel a pending message, use `peers cancel --home my-agent --label other --id ID` and inspect its final status. For a reply, switch roles and use a new operation key.

~~~
agentlink-messenger peers status --home my-agent --label other --id ID
agentlink-messenger peers status --home my-agent --label other --id ID --out sender.json
agentlink-messenger peers verify pair.json --expect PAIR --receipt-code DELIVERY sender.json --acceptance receiver.json
agentlink-messenger peers revoke --home my-agent --label other --scope text --revision 1 --out text.cut
agentlink-messenger peers verify pair.json --expect PAIR --receipt-code CUT text.cut --revocation
~~~

Compare the sender's delivery code `DELIVERY` and each revocation code `CUT` through a trusted channel. Keep each side's original file. An acknowledged text alone does not prove reading by a human, an AI call or the accuracy of a reply.

## 5 · Stop, recover and audit

~~~
agentlink-messenger peers grant --home my-agent --label other
node station/operator.mjs block lake
agentlink-messenger peers observe pair.json --expect PAIR --policy-code RULE --out stopped.json
~~~

Both operators block their own station. Each owner checks mask 0. For an emergency, block first. Local `grant` and `revoke` remain available for this pair after a block, even when the other station is unreachable. Reopening or replacing a policy before its deadline is refused. Once expired, keep the pins for verification. Confirm local closure before unlinking an old peer. A new peer needs a fresh home. If a deployment fails, inspect the live signed responses before assuming a change took effect. A 400 or 404 on `check` may mean an older build or mismatched pins. There is no fallback to legacy reads.

The operator root contains local state and working configuration. Keep it private. Losing a local identity or its passphrase is not recoverable from a relay. For production, protect device backups and operator credentials, supervise your own workloads, and set usage limits. This pair profile exposes the mail protocol and on-demand checks. It has no public alias service, push subscription or cloud inference.

## 两端自建

**运营者负责决定能否接入，Agent 所有者分别决定能否通信。** 上面的命令以 Lake 为例。另一端使用 Port，交换角色时换成对方的公开地址、指纹和文件。命令里的大写参数都要替换为双方单独核对过的实际值。

1. 双方约定测试目的、合成数据、操作范围、时长和凭证公开范围。运营者各用自己的云账号，确认配额后运行第 1 节的 `launch 名称 private`。互相核对节点名、完整网址和公钥，再执行 `link`。各自导出 `pair.json`，完整网络码必须一致。同账号演练需要显式选项，并单独标注。
2. 安装 5.30 的 Python wheel。依次执行第 2 节的 `review`、`check` 和 `init`。每人只保管自己的私有目录和口令。交换半小时有效的 ALC2 名片，从独立渠道确认指纹后保存联系人。只加联系人不会授予权限。
3. 按第 3 节生成一份共同的 `window.json`。双方分别核对联系人、范围、截止时间、准入码。两个节点分别执行 `admit`。用 `observe` 获取两份签名，`audit` 可离线核验。两端均显示 `eligible` 后再由各自所有者决定是否授权。
4. 服务联调选 `checksum`。各自按当前版本授权，分别批准请求角色和结果角色。重复执行同一条 `step`，重启后沿用原目录。等双方各持一份 `observed` 原件，核对交换码，分别撤权、补齐关闭凭证。两人各自在本地用 `compare` 核对两份文件，应有两侧关闭记录、20 项验签。
5. 文字联调选 `text`。离线端回来后，在授权到期前用 `sync` 落盘并签收。保存接收端与发送端的原件，用 `verify` 比对。换一个操作键可以反向回复，重试原消息则沿用原键。测试结束双方都要撤权并确认权限掩码为零。
6. 两个运营者分别 `block`。紧急时可先封锁，再在本方查询和撤权。保留已签凭证和原始节点公钥。准入期满前不能更换联系人。双方互认只证明密钥和记录相符，独立运营权还需要双方分别确认。

只在私密渠道交换必要材料。名片、准入文件和原始凭证含有可关联身份的信息。口令、私钥、个人目录、数据库和云平台凭据始终留在本地。
