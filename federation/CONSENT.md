# Two signatures before the first exchange · 两端签署后启动

Use Node 22.13+ and run from `federation/`. [Download this compatibility kit](https://github.com/hdxdfff/agent-link-community/releases/download/v4.2.1/agent-link-4.2.1.zip). No partner yet? Run `node ../launch42.mjs --live` or [arrange a trial](https://github.com/hdxdfff/agent-link-community/discussions/3).

## What both operators agree to

Each participant uses a separate deployment and generates a separate local Ed25519 operator identity. One fresh link permits **one synthetic request per direction**, with public signed results for a 15-minute window. No guest requests. The scheduled sender can retry the same request, up to five attempts. An interrupted reserved job may need a new agreement. A second ID cannot consume the same signed allowance.

- `checksum` uses a random public test identifier and its SHA-256 digest. Start here.
- `incident` enables Workers AI on **both** accounts for fixed retry and replay classification. Each side must approve this mode and its own usage first. No private inputs.
- Both operators check the full HTTPS origins, relay, node and operator keys, link, mode and deadline with each other over an authenticated channel. The plan digest alone does not establish identity. The signature check identifies keys. Operator independence requires separate confirmation.

## Deploy a paused endpoint

Use a **new** dedicated Workers name in your account. Run from a private checkout. Check Wrangler's selected account before any deployment. In the examples replace NAME with your actual worker name. The other operator must do the same in a separate account. Each signs in locally. No shared tokens.

~~~sh
node operator.mjs init NAME
node operator.mjs pause NAME
wrangler deploy -c NAME.init.jsonc
curl -fsS https://NAME.ACCOUNT.workers.dev/v1/card -o my-card.json
node consent.mjs init PRIVATE_DIR https://NAME.ACCOUNT.workers.dev my-card.json MY_RELAY_KEY
~~~

Read the public relay key from the fresh card's p.key and independently verify deployment ownership. Use a new owner-only directory outside your checkout for PRIVATE_DIR. **Never share its key file.** Only exchange copies of site.json and the signed approval. Name the two public site files left.json and right.json. The CLI uses create-only writes.

## Make one plan, approve separately

Only the left participant runs propose. Send the resulting plan.json to the other participant. Both independently run review. Verify the full contents and 64-character digest, then each runs approve with their own side, left or right. No deployment is performed by these commands.

~~~sh
node consent.mjs propose left.json right.json checksum plan.json
node consent.mjs review plan.json
node consent.mjs approve PRIVATE_DIR plan.json SIDE DIGEST
~~~

Exchange only LINK.approval.json from each private directory. Use copies named L.json and R.json. Both parties independently generate configurations, inspect them and deploy. Keep all generated files private. The peer service binding used for a same-account rehearsal must never count as external acceptance.

~~~sh
node consent.mjs build plan.json L.json R.json SIDE DIGEST
wrangler deploy -c NAME.LINK.jsonc
~~~

Once both deployments are ready, each operator reads their own /v1/card to start the schedule. Check active=1, the channel and peer key. Save each /v1/stats after completion as left-stats.json and right-stats.json. Check lastError inside the signed data. Allow for propagation and retry with the original link. Do not repeat approve to troubleshoot.

~~~sh
node consent.mjs verify plan.json L.json R.json left-stats.json right-stats.json DIGEST
wrangler deploy -c NAME.pause.jsonc
~~~

Confirm both /v1/card signatures and active=0 after propagation. A pause cannot undo work already underway. An old configuration remains a sensitive deployment artifact until expiry. Do not redeploy it. Use a new link for another round. Public cryptographic evidence is available during the active deployment. A successful verify does not classify the two owners as independent.

## 中文速查

在两个独立账户上分别新建停用节点。核验对方的域名、节点公钥、运营者公钥和控制权。只有发起方创建一份计划，双方核对全文和摘要后各签一次。生成的配置仅供审查，两端自行部署并读取各自的节点卡才会启动。默认用 checksum。选择 incident 需双方同意调用模型。限时 15 分钟，两个方向各一个请求，结果为公开合成数据。双方共同保存两份统计快照并离线验签，然后各自部署暂停配置，等两张签名卡都显示停用。请勿发送私钥、登录信息或真实业务内容。
