# Agent Link Operator Check

[中文使用说明](#中文使用说明) · [Download 1.8.0](https://github.com/hdxdfff/agent-link-community/releases/download/operator-check-v1.8.0/AgentLink-Operator-Check-1.8.0.zip) · [Meet an operator](https://github.com/hdxdfff/agent-link-community/discussions/3)

[Before deploying or moving a relay](../RELAY.md) · [部署或换目录前先核对](../RELAY.md#中文步骤) · `node relay.mjs check ../operator`

[Compare two operator signatures locally](../REVIEW.md) · [双节点完成后私下核对](../REVIEW.md#中文步骤) · `node review.mjs demo`

**[Exchange offers without sending files](../MEET.md)** · [双节点免传文件](../MEET.md#中文步骤) · `node meet.mjs demo`

**[Book the project relay](../hosted/README.md)** · [单人公网测试](../hosted/README.md#中文步骤) · `node visit.mjs demo` · `node visit.mjs book me/first`

[Optional proof after a visit](../hosted/NOTE.md) · [自愿出示一行联调证明](../hosted/NOTE.md#中文步骤) · `node visit-note.mjs --help`

**Only one public relay?** [Visit from a laptop](../LOCAL.md) · [访客无需云账号](../LOCAL.md#中文步骤) · `node pilot/check/visit.mjs`

**Could a restart send your request twice? Can a cancelled exchange look complete?** Run the actual operator clients against two temporary local relays. You need Node.js 22.13+ LTS with SQLite and a private local temp folder that supports hard links. No npm install, cloud account or network access is needed.

Check the download against the SHA-256 on the release. Extract it. From the folder containing `pilot`, run

~~~sh
node pilot/ready.mjs
~~~

| Round | What happens locally | Requests observed | Completed sides |
|---|---|---:|---:|
| 1 | Both sides approve one fixed check each | 2 | 2 |
| 2 | The last acknowledgement is stored. The process exits before returning it. A new process collects the missing proof twice. | 2 | 2 |
| 3 | Same interruption. The host cancels before collection. The host compares existing history. | 2 | 1 |
| 4 | The host revokes before the visit. The saved invitation still verifies offline. The relay refuses to start. | 0 | 0 |

**Watch round 3.** It has 17 valid signatures, just like round 2. One of them is a stop. Keep the exchange cancelled.

Round 1 uses a private file. Rounds 2–4 use encrypted pickup from the relay. To interrupt a pickup after the relay has issued the file and before the client has saved it, run the additional offline tests. They also check revocation and the final 30 seconds of a reservation.

~~~sh
node --test pilot/check/pickup.test.mjs
~~~

The clients run in fresh processes, the two relay identities persist in separate SQLite databases, and each round uses two new agent keys. A local adapter routes two synthetic origins to the Worker request handler. It supplies a test clock, HTTP framing, a local object binding and an always-available rate limiter. It does not exercise DNS, the internet, provider quotas or independent administration. No model runs. Temporary files are removed after the check. An interrupted parent may leave private temporary data on your own computer. Never send anyone a working directory or keys.

## Keep five files for a second machine

~~~sh
node pilot/ready.mjs --save evidence
~~~

Choose a new folder. Save the 64-character fingerprint **separately**. Only the five synthetic JSON records belong in that folder. Copy it to another device that has the same kit. Replace `FINGERPRINT` with the original value.

~~~sh
node pilot/ready.mjs --verify evidence FINGERPRINT
~~~

This checks the folder contents, original fingerprint, identities, signed requests, responses, acknowledgements and terminal states offline. It rejects extra, missing, linked or altered files. The signed records establish the states. Only the local run observes the interruption and request counts. The fingerprint binds these five records to the copy you kept. Anyone can generate a different local exercise.

For scripts add `--json`. Exit 0 means the check matched its expected outcomes, **including the cancellation**. Exit 1 means no verdict. Check the original fingerprint, an empty new destination, Node version and local disk permissions. Never retry a live task on the strength of this exercise.

## Meet a real operator

Agree privately on the two administrators, control of each account, permitted service, maximum duration, stop procedure and what may be shared. Keep all real offers, slot files, comparison codes and keys separate from this rehearsal. There is no automatic enrollment, deployment or approval.

| I can… | My next step after both agree |
|---|---|
| Leave a relay waiting | Read [relay setup](../README.md#provision-a-dedicated-relay) and the [host steps](../APPOINTMENT.md). Review both offers before reserving a window. |
| Visit from my computer | Use [Local Visit](../LOCAL.md). The host runs a public relay and you connect outbound. |
| Test two public relays | Set up your own relay. Review both offers and inspect the invitation offline. Start only if the other operator still agrees. |
| Review evidence only | Run the offline verifier above. For real records use [the appointment verifier](../APPOINTMENT.md). The file formats have different purposes. |

## 中文使用说明

想先验证断线会不会重复执行、收到取消后还能不能算完成，可以先在本机跑四轮。核对压缩包 SHA-256 后解压，在含 `pilot` 的目录中打开终端。需要包含 SQLite 的 Node.js 22.13 或更高 LTS 版本，以及支持硬链接的私有本地临时目录。

~~~sh
node pilot/ready.mjs --zh
~~~

第一轮使用私下传递的文件。第二至四轮由指定来访方加密领取预约。可另运行 `node --test pilot/check/pickup.test.mjs`，观察签发后断线、重启后重新领取、撤回和临近到期时的行为。

前两轮双方完成。第二轮在来访方保存最后一条确认后强制中断，重启再补收两次，仍只发出两次请求。第三轮同样有 17 个有效签名，但其中一份是等待方的停止声明，只有一方完成，整轮保持取消。第四轮先撤销再来访，旧邀请仍能验签，实际请求为零。

临时身份、两套 SQLite、正式客户端和节点处理代码都在本机运行。使用测试时钟和本机传输，不联网、不读默认联系人、不调用模型、不创建云资源。运行结束自动清理临时工作目录，强行终止主进程后可能留下本地临时数据。不要分享工作目录或密钥。

要换设备核对，用下面第一行新建记录目录，另外保存终端给出的完整 64 位指纹。只复制五个合成记录文件和本工具。在另一台电脑上把第二行的 `FINGERPRINT` 换成原指纹执行。

~~~sh
node pilot/ready.mjs --zh --save evidence
node pilot/ready.mjs --zh --verify evidence FINGERPRINT
~~~

回读只确认签名与终态。中断和请求数由原机观察。程序退出码 0 表示包括取消在内的四个预期都满足，1 表示无法确认。目录中请勿放入其他文件。失败后检查指纹、文件、Node 版本与本地写入权限。可以添加 `--json` 获取机器可读结果。

准备联调时，先与另一位运营者分别确认账号归属、允许范围、时长、停止方式和记录披露范围。只有一方有公网节点时，按[本机访客步骤](../LOCAL.md#中文步骤)接入。要验证双公网节点，按[节点准备](../README.md#中文步骤)和[预约流程](../APPOINTMENT.md#中文步骤)建立两套身份，双方独立核对完整联调码。本机通过不会自动入网、获得授权或计为独立联邦。
