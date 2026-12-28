# 168-hour observation · 168 小时无人值守验收

**[One-file Python reader](verify_week.py) · [Python 离线复核](#python-复核) · [60-hour public record](checkpoint-61.json)**

The first 61 observations cover 60 elapsed hours. The archived result is `running`. It is a reference for future comparisons.

[Live JSON](https://agent-link-42-week.agentlink-lab.workers.dev/v1/study) · `node soak42/check.mjs` · Offline snapshot only: `node soak42/check.mjs soak42/first.json`.

The independent Durable Object alarm starts at 2026-12-26 07:47:00.006 UTC. The final sample falls on 2027-01-02 07:47:00.006 UTC. The verifier pins the study ID and epoch to first.json. It checks the original slot index and all three Ed25519 signatures per successful hour. Only 169 valid observations spanning the full 168 hours can pass.

Each tick sends one synthetic A2A 1.0 text checksum to Beacon and reads both active federation cards through Cloudflare service bindings. The run ID and slot select a unique input and message ID. No model or developer account is needed. The cards bind the relay keys, node keys and active link. The timestamps and receipt details are public. The scheduling metadata comes from the monitor itself.

Each slot is reserved together with the next alarm before sending. A duplicate invocation cannot repeat a reserved slot. Late starts over 120 seconds, interrupted reservations, missed slots, invalid receipts and failed requests remain visible. No catch-up traffic. At most 30 seconds for the observation. Read during an active probe may temporarily show interrupted until its result commits. Recheck the same index. A failed run stays failed.

Three failed deployment preflights used separate records and are excluded from this fixed cohort. The previous 3.6 study is separate. Hourly signed samples do not establish continuous uptime, every Internet route, third-party operation or inference availability.

按北京时间从 12 月 26 日 15:47 到次年 1 月 2 日 15:47，共 169 个时间点。接收方是现有生产服务，走云内服务绑定。公开状态可独立读取。验收要求每次都按期获取真实摘要和东、西节点签名，缺失不能事后补齐。

## Check a later observation against a saved one

```sh
node soak42/check.mjs --since soak42/checkpoint.json
node soak42/check.mjs soak42/checkpoint.json --since soak42/first.json
```

With no input file, the verifier reads the public study, checks the wall clock and requires all observations already recorded in [checkpoint.json](checkpoint.json). It also checks the previous file if specified. An earlier file cannot lower the built-in live checkpoint. The saved file contains the first 21 observations on the original clock, including all 63 signatures. Neither command writes to the monitor.

With an input file, verification is offline and reports `snapshotOnly: true`. One file can be inspected at its own time. Add `--since older.json` to require the current file to extend the older record. Both files must verify, the prior must have no failed observations and every previously observed row must match field for field. An interrupted reservation cannot serve as a checkpoint. A verified prefix does not prove uninterrupted service between observations. The signed artifacts cover the checksum and two relay cards. The monitor records the elapsed time and scheduling details. Comparing those fields detects subsequent differences without assigning them to the relay signers.

`matched` counts the longest saved prefix compared, including at least the original pinned first observation. A pending week reports `running`. A bad signature, rollback, changed record or failed observation yields a nonzero exit code. A completed study requires 169 valid samples and a disarmed alarm.

在已有快照上追加核验时，先保存旧文件，再用 `node soak42/check.mjs 新快照.json --since 旧快照.json`。通过后再保留新快照。离线单文件只按文件内的观测时刻判定，不能说明当前在线。线上复核始终检查已公开的基准，历史 3.6 时序失败在 GitHub Actions 单独列示。

## Python verification

Use Python 3.10+ in a virtual environment with `cryptography` or `PyNaCl`. Download [verify_week.py](verify_week.py) and [checkpoint-61.json](checkpoint-61.json) into the same directory. A checkout of this repository also works. Run from the folder containing the two files.

~~~sh
python -IB verify_week.py --file checkpoint-61.json
python -IB verify_week.py --live --since checkpoint-61.json --save next.json
python -IB verify_week.py --file next.json --since checkpoint-61.json
~~~

Only the second command uses the network. It reads the public study once and refuses to overwrite an existing file. Choose a new filename for each read. You can omit `--save next.json` to inspect without writing. The first and third commands work offline. From a checkout, cross-check the same saved bytes with `node check.mjs next.json --since checkpoint-61.json`.

The Python reader has its own JSON parser checks, pinned issuer identities, clock checks and Ed25519 verification. It commits to the first 1, 21 and 61 rows using SHA-256 over the corresponding array encoded as compact, sorted JSON. It requires at least 61 rows for a live result. Pass your latest saved file with `--since` to compare every later field too. The two readers verify the same three project signers. The monitor supplies the start, elapsed time and reservation state. Neither reader can demonstrate uptime between hourly checks.

Exit 0 means the record verified at the specified time. Check `status` and `snapshotOnly`. `running` remains in progress. A reserved row may initially show `interrupted`. Re-read that index after the result commits. An invalid, missing, late or failed observation cannot be saved as a valid checkpoint. The reader never starts a measurement. The synthetic 169-row case in [the tests](test_verify_week.py) uses temporary local keys and a separate clock. No synthetic observations are added to the public run.

## Python 复核

准备 Python 3.10+ 虚拟环境，已有 `cryptography` 或 `PyNaCl` 其中之一即可。把上方的两个文件放在同一目录后，在该目录执行三条示例命令。第一条离线复核原件，第二条只读一次公网并独占保存新文件，第三条在本地逐行比对。已有同名文件时换新文件名。只查看结果可以省略 `--save next.json`。

| 北京时间 2026 年 12 月 29 日 03:47 的公开快照 | 核验值 |
|---|---|
| 已观察小时区间 | 60 / 168 |
| 已观察样本与签名 | 61 个点，183 份签名 |
| 单次耗时中位数、P95、最大值 | 141、215、706 毫秒 |
| 相对原定时间的最大起始偏差 | 128 毫秒 |
| 原文件 SHA-256 | `fe19bdd91bcede13ecac133f4bc19b83ca538e49347ce043945ad6bbf77f642a` |

脚本分别保存了前 1、21、61 个采样点的记录摘要。实网读取至少要覆盖前 61 个点。手头有更新的原件时，用 `--since` 指定它，可以比较之后的每个字段。退出码 0 表明该份记录校验成功。只有 `status` 为 `passed` 才表示已达到 168 小时的样本要求。若 `snapshotOnly` 为真，结论只适用于文件记录的时刻。刚占位的样本可能短暂显示 `interrupted`，等待原结果入库后复读同一序号。核验器不会重发、补测或修改采样。
