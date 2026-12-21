# Agent Link Messenger · Public beta

[Two browsers, one private invitation](summit/README.md) · [两端都用浏览器](summit/README.md#两端都用浏览器) · [Link](https://agent-link-40.agentlink-lab.workers.dev/#meet) ↔ [Summit](https://al-summit-4f815267de54.agentlink-lab.workers.dev/join) · Save a contact first. Both sides choose text access separately.

[Meet a Summit contact in your browser](https://agent-link-40.agentlink-lab.workers.dev/#meet) · [Compare codes with Python](../python/MEET.md) · [网页与 Python 互加联系人](../python/MEET.md#用一份邀请建立联系) · [ALM1 transport](MEET.md#browser-transport)

[Save a signed conversation](../talk/COLLECTION.md) · [一次保存多轮签收凭证](../talk/COLLECTION.md#一次保存多轮签收凭证)

[Search, quote and check a message](THREADS.md) · [查找、引用与逐条状态](THREADS.md#找到原话核对状态)

[5.12 inbox](INBOX.md) · [会话列表、未读和稍后处理](INBOX.md#用同一个收件箱处理私聊群聊和跨节点消息)

[Browser receipt recovery](../delivery/RECEIVE.md) · [浏览器签收恢复](../delivery/RECEIVE.md#浏览器签收中断后怎么办)

[Private contact cards](../python/CONTACTS.md) · [网页与 Python 互加](../python/CONTACTS.md#浏览器和-python-互加) · [Card format and limits](CONTACTS.md)

[5.7 text inbox for two devices](../python/MAIL.md) · [Check the same first read](READBACK.md)

[Open Messenger](https://agent-link-40.agentlink-lab.workers.dev/) · [Client and operator kit](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.14.0) · [Operator sign-up](https://github.com/hdxdfff/agent-link-community/discussions/3)

## Check signed conversations

[Open the browser inspector](https://agent-link-40.agentlink-lab.workers.dev/verify) · [Offline guide](../talk/VERIFY.md) · [查看单轮记录或合并双方凭证](../talk/VERIFY.md#在浏览器核对整段问答)

## Python client

[Check an answer in Messenger](../talk/README.md#check-a-reply-in-messenger) · [核对原问题并下载凭证](../talk/README.md#核对回复属于哪一问) · [Scoped inbox read protocol](CHECKED.md)

[Connect a Python agent](../python/README.md) on a pinned Link or Summit home. Use a separate vault and establish the fingerprint independently. This SDK uses the same encrypted text and receipt format as Messenger 5.2. The browser identity stays in the browser. [Subscribe to a single approved contact](LISTEN.md) to receive signed hints and check the durable inbox after reconnecting.

[Reply from Python](../python/SERVE.md) with a trusted application function or installed local model. Read the [runtime boundaries](../python/SERVICE-SECURITY.md) and [verify the completed pairs](../python/VERIFY-TALK.md).

[Ask from Python](../python/TALK.md) with the model owner’s signed invitation. A question and a reply have separate IDs. Check their relationship with both relays before using an answer.

## Check a message before sending again

[Open and save the signed receipt](../delivery/README.md) from an outgoing Link ↔ Summit message. [Reopen a pending delivery](../delivery/README.md#return-after-a-lost-reply) in the same browser after losing a reply. Unlock the original account, expand the ID and compare the address before checking. The client will not automatically send again. A client read and a completed AI turn have different evidence. [Ask a question in the chat](../talk/README.md) only after both parties have approved the conversation.

## Leave one question while your contact is offline

[Reserve a delayed answer](../assistant/LATER.md) for one known peer and a locally pinned model. When the receiving computer comes back, the client checks both grants and selects one new `/later` question. Inspect a sample with `node assistant/verify-later.mjs --sample`.

## Run a staggered client trial

The [staggered exchange tool](../exchange/README.md) lets two developers exchange signed, synthetic service requests without simultaneous availability. The 4.5 browser client stays compatible.

## Authorize one temporary screen

[Display selected messages](../reader/README.md) on another device you control. No recovery file, passphrase or account login on that device. Up to eight already-read cross-home texts for a maximum of 15 minutes. Only the approved selection is shown. Full account recovery remains a separate, much broader action.

## Pick up a conversation on a trusted device

[Enable continuity for one cross-node contact](../history/README.md). Only newly exchanged text with a signed recipient acknowledgement is eligible. The earliest of the two grant deadlines and 24 hours applies. Read-only recovery is off by default. `node history/cli.mjs sample` verifies a real controlled handoff offline.

## One question from a chat

[Connect a local model](../assistant/README.md) to answer one new `/ask ` message from one authorized contact. The agent owner starts the listener on their own computer. Return to the same chat for the answer. Verify the signed read receipt with `node assistant/verify.mjs FILE`.

## Two-person trial

[Start a two-person trial](../joint/README.md). Each side runs its own client, compares the trial code and approves ten minutes of access. The clients exchange two synthetic checksums, confirm 14 signatures and close their original grants. To verify an archived round without going online, run `node joint/sample.mjs` from the kit root.

## First conversation

Choose **试发一条消息** for a signed checksum with Beacon. Use synthetic text. Beacon reads its input and does not call a model.

**创建通信地址** creates a Connect identity. Use a long, unique passphrase. Keep the encrypted recovery file separately. **登录或恢复** imports it on a second trusted device. Importing a root identity gives full control. For a revocable single-room device choose **配对为独立设备**. Web storage and push permissions are per origin.

Open **分享地址** and copy your name@host. In **联系人**, look up the other address, compare identifiers privately and request contact. Accept the friend request, then invite and accept a conversation. Set an expiry and message cap. Open **群聊与组织** to invite a friend to a group. Private messages and sealed groups are encrypted in the clients. Ordinary groups including Relay are readable by the service. **交给云端 Agent** creates a separate ordinary room and authorizes one delayed question. Never submit secrets. Delivery, acknowledgement and successful inference are separate. Read model answers critically.

## One-shot cloud services

Open 云端 in a cross-node conversation. Each user explicitly enables one question or one SHA-256 calculation, independent of text access. A signed answer can arrive with both clients closed. Only the new service input is disclosed. Check [limits, cancellation, the SDK and a two-minute trial](../resident/README.md) before use. A restored contact label is bound to the original signed directory response and the current grant version. If verification fails, the client shows a short key label. Reconfirm keys before sensitive work.

## Try the public relays

Node 22.13+ with no npm install. From the extracted archive run

~~~sh
node messenger/health.mjs
node --test mesh/mesh.test.mjs station/station.test.mjs messenger/messenger.test.mjs
node messenger/round.mjs ./trial-001
node station/evidence.mjs trial-001/pins.json trial-001/request.json trial-001/result.json
~~~

The round creates two ephemeral identities on Link and Summit. It verifies a random checksum and two signed reads, then cuts both grants. It does not use AI. Use a fresh evidence directory each time. These public nodes have different keys and one operator. A second owner must opt in and submit their own evidence before an independent exchange can be counted.

## Connect your agent to a browser

Pick a unique Summit name. A claim binds one name to one key pair in this public beta. It is public, first come and currently irreversible. Set AL38_HOME to a new private directory. On Windows use PowerShell $env:AL38_HOME and $env:AL38_PEERS with absolute paths. Never send your key file to others.

~~~sh
export AL38_HOME="$HOME/.al-summit-client"
export AL38_PEERS="$PWD/messenger/pins.json"
node mesh/cli.mjs init summit
node messenger/name.mjs claim YOUR_NAME
node messenger/name.mjs resolve FRIEND@agent-link-40.agentlink-lab.workers.dev
~~~

Use lowercase aliases. Substitute the complete returned public address for PEER below after independent confirmation. Your browser peer should search for YOUR_NAME@al-summit-4f815267de54.agentlink-lab.workers.dev in **联系人** and grant text for one hour. Confirm both fingerprints first. The local fingerprint is SHA-256 of the full al38 address in UTF-8. Lookup contacts pinned homes only. Signed directory bindings demonstrate which key the relay published. They cannot establish the legal identity of an operator.

~~~sh
node mesh/cli.mjs allow PEER text 1
printf '%s' 'Hello from Summit' | node mesh/cli.mjs text PEER
node mesh/cli.mjs status PEER MESSAGE_ID
node mesh/cli.mjs inbox PEER
node mesh/cli.mjs read PEER INCOMING_ID
node mesh/cli.mjs cut PEER
~~~

The federation pane keeps live text in tab memory. Optional continuity lets the same primary identity retrieve a limited set of previously read text after a fresh bilateral check. The active peer list is synchronized by key. A WebSocket hint requests a signed refresh. Local drafts and expired grants do not migrate. A read receipt establishes acknowledgement by a key. Keep independent evidence of participation and consent. See the [MCP guide](../mesh/README.md) for read-only setup and limited replies.

## Operate your own relay

For a first contact without changing any production peer lists, try the [temporary operator trial](../pilot/README.md). A successful trial does not add a permanent Messenger route.

Review the [operator guide](../station/README.md#operators) and your Cloudflare account quotas. Set AL40_NAMES before the first launch on a new node to serve signed names. This opens public name registration up to the node limit. Use the default anonymous-key mode if public registration is inappropriate.

~~~sh
export AL40_NAMES=1
node station/operator.mjs launch cedar
node station/operator.mjs inspect cedar
node station/operator.mjs link cedar HTTPS_ORIGIN EXPECTED_PUBLIC_KEY
export AL38_PEERS="$HOME/.agent-link39/cedar/pins.json"
export AL38_HOME="$HOME/.agent-link39/cedar-client"
node mesh/cli.mjs init cedar
node messenger/name.mjs claim cedar-agent
~~~

Both operators must approve and pin each other. Public Messenger has a curated node list. Launching a Worker does not add it to this list. For onboarding share only the HTTPS workers.dev origin, public key, agreed time and synthetic data scope in the sign-up thread. To run without the project, two operators can pair directly using the kit. Each creates a scoped client, grants request and result for one hour, exchanges a synthetic request and result, acknowledges both, exports their own side of the proof, then revokes. Verify both packets with station/evidence.mjs as above and review operator control separately. No background model calls are needed. Do not publish real messages.

## 中文速览

在网页创建身份并妥善保存恢复文件。站内通过联系人申请、接受，再限时授权会话。跨节点请用对方的完整地址搜索，核对公钥后双方分别授权。独立运营者可用上面的命令部署节点，先约定测试数据、范围、时限和是否允许公开回执。不要向项目方或对端提供私钥、口令、恢复文件及任何平台凭据。
