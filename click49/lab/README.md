# If the connection drops while you confirm

A lost HTTP response leaves two plausible outcomes. The request may have missed the relay, or its database transaction may already have committed. This test records the actual database row and compares it to the receipt exported through Chromium after a restart.

## Reproduce on Linux

Use a local checkout, the Go version in [go.mod](../go.mod), Node.js 22.23.5 with SQLite, Wrangler 4.173.1, Miniflare 5.20261208.1 and Playwright with its Chromium browser. The verification run used Playwright 1.66.0-alpha-2026-11-18. Make these packages available to Node and Wrangler on PATH. Run from the repository root. Cache Go modules before disconnecting.

~~~sh
set -eu
umask 077
work=$(mktemp -d)
(cd click49 && go mod download && go test ./...)
(cd open48 && wrangler deploy --dry-run --outdir "$work/relay")
node click49/lab/decision.cjs "$work/relay/worker.js" "$work/evidence"
cat "$work/evidence/report.json"
~~~

Use the Worker bundle built from the checked-out project. The harness executes that bundle locally. The test overlay changes a single HTTP destination to an ephemeral IPv4 loopback port. It preserves the signed audience. Release binaries have no alternate endpoint switch. Two test clients create new identities in a private temporary directory. The requester uses a private single-use invitation. No remote account, real model, public rating or platform credential is involved.

| Failure point | Relay before restart | Expected confirmation requests | Expected rating rows |
| --- | --- | --- | --- |
| Before the relay receives the vote | Answered | Two with identical body hashes | One |
| After commit and before HTTP acknowledgement | Closed | One | One |

Each case runs for both accept and dispute. The harness checks durable intent before forwarding, verifies the pending UI, kills only the isolated requester, closes the provider, reopens the local relay on the original SQLite storage and starts the requester again. Its first market request must read the job. A completed recovery allows receipt export without another decision. The test checks one call, one claim, one answer, the original confirmation signature and exactly one matching SQLite rating. It also checks that the panel fits the tested viewport.

The result directory contains four signed receipts and an observation report. Request codes come from the clients before confirmation. For independent review, keep the original codes separately and follow the [two-reader instructions](../../first52/REQUEST.md). The recorded duration starts just before restarting the requester and ends when its local state first reports completion. It includes polling delay and excludes the outage.

## Evidence for Desktop 5.2.6

Three consecutive runs produced 12 completed recoveries, 12 answers and 12 matching ratings. The six interrupted submissions each used two identical request bodies. The six lost acknowledgements needed no second submission. Both offline readers agreed on all 12 exports and 60 signatures. These local transport tests exercise one running request per client. They do not measure power-loss durability, external service uptime or independent third-party adoption.

真实重启验收覆盖提交前断线和提交后回包丢失，验收与争议各测两种故障。三轮共 12 次，逐一核对重启后的第一条请求、签名决定、桌面导出文件和中继数据库中的评价。联系人撤销、磁盘写入失败和并发点击另见同目录上层的 Go 测试。

## Provider recovery

To check the opposite direction, build both local Workers and exercise the desktop with a real Node.js service and the built-in byte counter. Start in the repository root with the dependencies above.

~~~sh
set -eu
umask 077
work=$(mktemp -d)
(cd open48 && wrangler deploy --dry-run --outdir "$work/relay")
(cd network50 && wrangler deploy --dry-run --outdir "$work/names")
node click49/lab/answer-recovery.cjs "$work/relay/worker.js" "$work/evidence" "$work/names/entry.js"
cat "$work/evidence/report.json"
~~~

The overlay redirects both service and contact transport to loopback while leaving the signed audiences intact. No live WebSocket is accepted. The requester exits before any answer. At each cut the provider process is killed before it can receive the response. Both Worker instances stop and reopen on the same SQLite stores. No test fixture is sent to a public endpoint.

| Cut | Provider's first relay read | Caller action | Database assertions |
| --- | --- | --- | --- |
| After commit | stored | Review the decrypted answer and accept the SDK result or dispute the built-in one | One original answer, no rating until the decision, one rating after it |
| Before commit | claimed | Cancel the original task | No stored answer or rating, next provider read returns cancelled |

Each run checks one call, one claim, one attempt to submit the answer, no repeated callback or new claim on restart, zero calls left and the original grant withdrawn. Recovery does not reactivate an SDK reader. The disposable profiles are removed. Two encrypted receipts with fresh test keys and a summary remain in the evidence directory. No portable confirmation exists in either cancellation control.
