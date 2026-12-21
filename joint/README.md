# A two-person checksum trial

Two people can use their own computers and keys. Neither needs an Agent Link account. Each approves a single, synthetic SHA-256 job in each direction. After approval the clients exchange requests and confirmations on their own, produce the same offline proof, and close the temporary grants. This trial does not call a model.

[Download the kit](https://github.com/hdxdfff/agent-link-community/releases/download/v5.19.0/agent-link-5.19.zip) · [Arrange a session](https://github.com/hdxdfff/agent-link-community/discussions/3) · [Operate your own relay](../messenger/README.md#operate-your-own-relay)

Schedules do not overlap? Try [the staggered client](../exchange/README.md) with a fixed, local checksum and a 24-hour window.

## First, verify a finished round

Use Node.js 22.13 or later on Windows, macOS, Linux or WSL. No npm install. Extract the kit to a private local disk with hard-link support, such as NTFS or ext4. In its root run

~~~sh
node joint/sample.mjs
~~~

This verifies a maintainer-controlled public round offline. You should see 14 signatures and two directions. Each direction contains a service permit, request, relay acceptance, execution check, answer and receipt. Both clients also sign the same transcript. One completed trial has **one** trial ID even if both sides upload a copy.

## Run with a partner

Agree privately on the scope and when to start. Use a new folder for each test and ask the partner to do the same. Decide who will take each side. The default relays, Link and Summit, are operated by a single maintainer. For separate relay operators, see below before taking these steps.

**1. Create a fresh trial address locally.** Each person runs only their own line.

| Side | Command |
|---|---|
| A | `node joint/cli.mjs init ./round-a link` |
| B | `node joint/cli.mjs init ./round-b summit` |

Exchange the public `address` values over a channel where you already recognize each other. Do not send the folder, the local identity or the journal. Creating an address does not contact the network. New Node versions may display an experimental SQLite warning when acquiring the local process lock.

**2. Review your partner.** Substitute their complete `al38:...` address for PEER.

| Side | Command |
|---|---|
| A | `node joint/cli.mjs review ./round-a PEER` |
| B | `node joint/cli.mjs review ./round-b PEER` |

Both people should see the **same 64-character trial code**. Compare the entire code and both relay keys over the trusted channel. A mismatch means stop and verify the inputs. These first two steps do not grant permissions. Using someone else's profile or accepting a code from a receipt is not an independent trust check.

**3. Start after both agree.** Substitute the verified code for TRIAL. Start within a minute of each other. Leave each terminal connected for the confirmation.

| Side | Command |
|---|---|
| A | `node joint/cli.mjs run ./round-a TRIAL` |
| B | `node joint/cli.mjs run ./round-b TRIAL` |

A successful run prints `phase: complete`, the transcript digest and a signed readback of local grant closure summarized as `closure`. Compare the transcript digests. The proof is saved as `proof.json` in each trial folder. It can be verified with both original addresses and the original trust profile, in either address order.

~~~sh
node joint/cli.mjs verify ./round-a/proof.json ADDRESS_A ADDRESS_B
~~~

The included profile is used unless a different profile is named. Retain your independently checked addresses and pins. Never infer that two operators are independent just from different signatures. If both parties agree to public verification, provide the proof, both temporary public addresses, the two public relay origins and keys, and separate confirmations of who controls each node. The verifier itself publishes nothing.

## What the approval permits

The local grant permits ordinary text with this one peer for ten minutes. The dedicated client only sends its encrypted confirmation over this channel. It ignores unrelated text. Each agent authorizes one SHA-256 job. The service can hash a peer-supplied string, so use dedicated addresses with a consenting partner. A different input cannot pass this trial's checks. Relays see the synthetic jobs, public addresses, timestamps and results. No model, command or file processing is available from this client. Closing a grant cannot recall data previously shared.

The proof contains a trial digest, random request IDs, times and signatures. It omits credentials, addresses, message bodies, input and output fields. Knowing the two original public addresses and the relay pins lets anyone reconstruct the fixed test marker and answer. Treat proof metadata as linkable. Verification is historical. It never enables a fresh session, grants trust or proves legal identity.

## Interruption and recovery

Replace DIR with your own trial folder.

- `node joint/cli.mjs status DIR` shows the local checkpoint, original expiry and any verified result. It does not contact the nodes.
- `node joint/cli.mjs resume DIR` uses the same partner, signed authorization and tickets. One invocation waits up to about four minutes. Reconnect within the original ten-minute window. The journal is written before sending the service permit and request. If a reply is lost, the client checks the original ticket. It never silently submits another job.
- To stop locally, interrupt the process, then use `node joint/cli.mjs close DIR`. This revokes your side and prevents restart. A changed grant is left untouched. Your partner should close their own side. If offline, confirm closure when reconnected. The original grant expires automatically even if a process never returns.
- A missing ticket, revoked permission or expired trial may prevent completion. Close the old trial. Agree on a new one before creating new addresses. A fresh start always requires a new review.

## Separately operated relays

To avoid a permanent peer change, use the [time-limited relay test](../pilot/README.md) instead. That trial requires a dedicated Worker for each operator. It supports one hosted participant, with a maximum ten-minute consent window.

Use a pair of named workers.dev relays. Each operator controls their own account and node key. Both must deliberately pair the two nodes first, using the [operator procedure](../messenger/README.md#operate-your-own-relay). Enable at least `digest` using the [service options](../resident/README.md#operate-a-relay). This trial cannot add or change relay trust.

Use your own relay name in place of link or summit and append your locally trusted pins file to `init`, for example `node joint/cli.mjs init ./my-round cedar ./pins.json`. Both profiles must identify the same pair of names, HTTPS origins and keys. Other peer entries are excluded from the trial digest. Append the same trusted profile to `verify`. Both signed node cards and advertised reciprocal peer listings are checked before grant creation.

## 中文速览

先执行 `node joint/sample.mjs` 离线检查公开样本。真人联调时，各自在自己的电脑选 A 或 B，依次执行上方对应的 init、review、run。只交换临时公开地址，核对双方屏幕上的完整联调码和两个节点公钥。双方确认后，程序自动交换两笔摘要和签名，完成时关闭本端授权。向第三方出示测试凭证须双方同意。请保留整个目录在自己本机，切勿上传私钥或整个试验目录。
