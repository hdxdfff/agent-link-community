# Two valid signatures can describe different outcomes

A visitor durably commits the last acknowledgement. It exits before returning the response. The host still sees an active exchange. Can a reader call it a joint completion?

[Data only](cases) · [Format for writing a reader](FORMAT.md) · [Node.js](read.mjs) · [Python](read.py) · [中文说明](#中文说明)

These are two separate, synthetic trials run by one project. Each used two Node.js processes, two SQLite databases, fresh disposable keys and an IPC transport with no network listener. The processes run the [trial relay](../worker.mjs). The host role changes sides between trials. All hostnames in the records are test labels. Do not contact them.

## What the records prove

| Record supplied | Host statement | Visitor statement | Verified signatures | Shared completions | Exit |
|---|---|---|---:|---:|---:|
| Either visitor record only | Unknown | Complete | 16 | 0 | 2 |
| Stop record + matching closure | Closed, empty summary | Complete | 17 | 0 | 2 |
| Recover record + matching closure | Complete | Complete, same digest | 17 | 1 | 0 |
| Record + other trial’s closure | Inconsistent | No verdict | — | — | 1 |

In both trials the signed transcript contains two approved fixed checksum requests and their two acknowledgements. The visitor has signed the transcript summary. A signed cancellation binds the agreement and deadline but contains **no transcript digest**. Removing that stop from the input leaves the host outcome unknown. A failed second file invalidates the comparison. No result here authorizes a retry.

### Inspect the cases offline

Run in this directory with Node.js 22.23+ or replace `node read.mjs` with `python3 -IB read.py` using Python 3.10+ with `cryptography>=41` installed. The fixed Python reader is self-contained. Neither command needs network access. The two exit codes 2 below represent valid histories without a joint completion.

```sh
node read.mjs 34895e99337b44a96e125718b1422aeb7883d109df8361d873a5fbbbc8f1d620 cases/stop-record.json
node read.mjs 34895e99337b44a96e125718b1422aeb7883d109df8361d873a5fbbbc8f1d620 cases/stop-record.json cases/stop-closure.json
node read.mjs 6aa76718da442cdf46196f47f9ca5cb7bdf2ec62c8dd9f0ac3dd511c38257ac1 cases/recover-record.json cases/recover-closure.json
```

Compare the code against the value both owners approved **before** the trial. Never trust a comparison code supplied only by the record under review. The codes above apply only to this public fixture. Check the artifact hashes against [the manifest](cases/SHA256SUMS) in the agreed source revision.

| Trial | Expected transcript SHA-256 |
|---|---|
| Stop | `143e658022eacaa6b414f1dfd7dc026d1c808e0516e9ec7be74d223d8c0a6ffb` |
| Recover | `7645e4831fa626077a26f88a31cb5c15b08136e8cadf92fffc751effce066759` |

To review your own trial use `CODE record.json [closure.json]`, supplying the other side's closure as a separate file. A dual-completion `CODE receipt.json` is also supported. The host-only case requires a record that already contains its signed completion. The cancellation case specifically uses the visitor record and the host stop. An expired or unsupported record returns 1. Treat any unexpected exit, missing output or unknown status as inconclusive. The JSON tells you whether a matching pair of completion statements is present. Always apply current permission and cancellation checks separately.

Exchange only pre-approved files in private. They include linkable public keys, addresses and times. Keep the key files, SQLite database, client folders and real user data local. For the host’s check of the original local offer, slot and approval as well, see [appointment history](../APPOINTMENT.md#check-an-earlier-exchange-after-the-host-cancelled).

### Reproduce with new keys

From this directory in an installed source checkout, choose a new output directory. The experiment uses two new local child processes per trial, exits the visitor with code 72 immediately after SQLite confirms the commit, then restarts both relays from their own databases. Only the simulation writes temporary key material. Its scratch directory is removed on normal exit. The test code does not open a port or accept remote input.

```sh
node replay.mjs new-run
node --test read.test.mjs
python3 -IB test_records.py
python3 -IB cross_check.py
```

Replaying generates new public records and prints their new codes. The signed times, keys and digests will differ. The supervisor observes two `ask` and two `ack` hops per trial. After restart, the stop trial sends no relay hop. The recovery trial exchanges only a `closed` proof while the host is still active. The two observation files describe this harness run and are not input to either reader. They cannot prove the crash, physical routing, packet counts or real-world operator independence to an outside party.

### Independent reproduction

A useful review can use only the four record and closure files in [cases](cases), the two fixed codes above and [the format](FORMAT.md). No account or live test required. Compare each full pair, each visitor alone and each mismatched pair. If you voluntarily report a result, give the revision, reader version and the six verdicts. Do not publish any private trial files. A local reproduction does not register an operator or authorize further messages.

## 中文说明

两次实验都在本机完成。来访端将最后一次确认写入 SQLite 后，进程在回复前退出。两端分别从自己的数据库重启。第一轮等待端执行取消。第二轮等待端仍在授权期内，双方只补齐签署完成的证明。两轮各有 17 份有效签名，只有第二轮能证明双方共同完成。

在本目录直接运行上方三条读取命令。第一条只给来访端记录，得到 `visitor-only`。第二条补上等待端的停止记录，得到 `cancelled`。第三条使用另一次实验的两份完成记录，得到 `complete`。前两条正常返回 2，第三条返回 0。配错文件、内容损坏或联调码不一致时返回 1，不能将失败降级为单方通过。

原来约定的联调码必须单独保存。样本只用于复核历史，任何判定均不开放任务权限。操作者本人、计算因果、真实路由和长期在线情况需要另外取证。
