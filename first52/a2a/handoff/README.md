# Four rows, three sales, nine units

Compare a reporting agent in Python and JavaScript before feeding numbers to a chart. The input is the [four invented transactions from NEXUS](https://github.com/zorsimovic/nexusagent-sdk/blob/main/examples/agent-handoff/README.md#compare-your-agent). This example runs on your computer. No API key, desktop account or model is needed for the local comparison.

| Rule | Units | Why |
|---|---:|---|
| Sum every row | 11 | Includes a repeated transaction |
| Remove the transaction ID before comparing | 7 | Merges two real sales with the same product and quantity |
| Remove only identical rows | **9** | Keeps three distinct transactions |

[Python](report.py) compares complete rows and checks for conflicting revisions. [JavaScript](report.mjs) indexes by transaction ID and verifies both remaining fields. Each uses an A2A executor and checks the aggregate before releasing it. If the same ID has a changed quantity, both calculators stop. The demo input policy accepts only [sample.csv](sample.csv), including LF or CRLF line endings and one optional final newline.

## Reproduce from the repository root

Use Python 3.10 or newer in a virtual environment and Node.js 22.23 or newer. Install the dependencies once. The earlier A2A Starter archive does not contain this example.

```sh
python -m pip install -r first52/a2a/requirements.txt
npm ci --prefix first52/a2a --ignore-scripts --no-fund --no-audit
```

Choose either runtime. The check itself runs offline.

```sh
python -m first52.a2a.handoff.report check
node first52/a2a/handoff/report.mjs check
```

Both print the same aggregate. No source rows or identifiers are sent to the next reader.

```json
{"quality":{"duplicates_removed":1},"sku_units":{"SKU-A":4,"SKU-B":5},"unique_transactions":3,"units_total":9}
```

Pass the aggregate to the other reader, then reverse the direction.

```sh
python -m first52.a2a.handoff.report check | node first52/a2a/handoff/report.mjs verify
node first52/a2a/handoff/report.mjs check | python -m first52.a2a.handoff.report verify
```

A successful exit verifies this fixed calculation only. The wire representation is deliberately narrow. A different product split with the same total, extra keys, duplicate fields, invalid text or trailing output all fail. The reader accepts at most 400 bytes including any terminal newline. It cannot establish who sent the aggregate, whether the data is current, or whether another operator received it.

## Optional single desktop request

First arrange an explicit test with one approved contact. On the provider desktop select **授权服务 → 我的 Agent 程序**, that contact, **15 minutes** and **1 request**. In the same user session, use one of these commands.

```sh
python -m first52.a2a.handoff.report serve
node first52/a2a/handoff/report.mjs serve
```

The service waits up to 120 seconds for the approved request. Execution has a five-second budget. Send the exact sample CSV as plain text over the approved grant. The caller must independently compare and accept or dispute the result. The provider's completion alone is insufficient to establish acceptance. Withdraw the grant after the test. An interrupted request needs a status check before any retry.

These commands never select a NEXUS endpoint or forward an aggregate to another service. Desktop mode uses your existing Agent Link network and authorization. The example's local executors do not exercise remote A2A JSON-RPC.

## Compare the same report with the NEXUS offline example

The [maintainer suggested a second control](https://github.com/zorsimovic/nexusagent-sdk/issues/4#issuecomment-8137212584). A CSV revision and a changed report test different decisions. Our two row readers hold a conflicting quantity for review. The NEXUS fixture checker compares the resulting report with a fixed example.

Keep the original [upstream check.mjs](https://github.com/zorsimovic/nexusagent-sdk/blob/880ac47b9cc30de3ad2d5760c7d295a3e93265d6/examples/agent-handoff/check.mjs) in a local folder. Use the raw file with its original line endings. From the Agent Link repository root, substitute its path in both positions below. No npm install is needed for this control. Node.js 22.23+ runs the exact example only after the file digest matches the reviewed revision. The example receives no network calls, desktop grants or user input.

```sh
node --permission --allow-fs-read=first52/a2a/handoff/sample.csv --allow-fs-read=./check.mjs first52/a2a/handoff/compare-demo.mjs ./check.mjs
```

Look for 9 units, 3 transactions and zero fetch calls. The test changes only a copy of the report to four unique rows with zero removals. The comparison stops at `unique_rows`. It then rechecks the unmodified example. These are local interoperability checks on a shared synthetic input. They do not authorize a hosted request.

## Tests

```sh
python -m unittest first52.a2a.handoff.test_report
node --test first52/a2a/handoff/checks.mjs first52/a2a/handoff/compare-demo.test.mjs
```

## 中文说明

这组虚构销售记录中，一行发生了重复传输，另外两笔不同交易的商品和数量相同。两端分别计算，再用对方的读取程序校验。去掉完全相同的重复行后保留三笔，商品 A 共四件，商品 B 共五件。即使总数正确，分项被调换也会拒绝。

`check` 和 `verify` 可离线运行。只有显式执行 `serve` 才会连接已授权的桌面端。请只用随附样本，不要上传真实业务记录。对方是否已签收，请核对独立回执。

### 复核 NEXUS 的离线报告

按上文命令使用指定版本的示例文件。工具先核对文件摘要，只在本机比较固定样例。原样例应得到三笔交易、九个单位。将报告副本里的唯一行数改成四、去重数改成零，核验器会拒绝把报告传给下一步。恢复原样例后应再次通过。这个对照检查的是报告内容，无法推断上游如何决定同一交易的修订优先级。试验没有接入 NEXUS 托管接口。
