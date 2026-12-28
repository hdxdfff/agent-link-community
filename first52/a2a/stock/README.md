# A missing product can hide behind equal totals

[Examples ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-A2A-Examples-1.0.0.zip) · [Setup and checksum](https://github.com/hdxdfff/agent-link-community/tree/a2a-examples-v1.0.0/first52/examples) · [中文](#中文)

These two [public synthetic NEXUS examples](https://github.com/zorsimovic/nexusagent-sdk/tree/main/examples/a2a-v1) provide the input values and decision criteria. The [Python caller](requester.py) and [JavaScript provider](provider.mjs) implement independent calculations. Neither connects to the NEXUS service.

| Product | Original | Missing item case | Absolute change |
|---|---:|---:|---:|
| A12 | 40 | 25 | 15 |
| B07 | 30 | 45 | 15 |
| C05 | 20 | absent | 20 |
| K11 | 10 | 10 | 0 |
| D09 | absent | 20 | 20 |
| **Total** | **100** | **100** | **70** |

An item missing from the second snapshot counts as a removal, even if its earlier quantity was zero. A movement above 10 or any removal requires review. Row order has no effect. These rules apply to this sample only.

## On one machine

From the release root or source checkout, install the two dependencies if needed and run the comparison.

```sh
python -m pip install -r first52/a2a/requirements.txt
npm ci --prefix first52/a2a --ignore-scripts --no-fund --no-audit
python -B -m first52.a2a.stock.requester check
```

The Python SDK creates two A2A 1.0 `SendMessage` requests. A JavaScript executor processes the pair over local standard input. The Python caller recomputes each result, checks message roles and IDs, and rejects mismatched, repeated or out-of-order answers. This deliberately narrow local format uses compact, sorted request JSON with LF record separators and single text parts. It accepts only the two published examples. There is no network discovery, external API, billing or identity assertion. The stock values are synthetic.

## Over Agent Link Desktop

1. Confirm each other as contacts and compare identities independently. On the provider side open [Desktop 5.2.13](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.2.13) and grant this one contact two SDK requests. Leave public listing off. Run the provider in the same user profile.
2. Start `node first52/a2a/stock/provider.mjs serve`. It waits for up to 120 seconds. The executor has a five-second budget per comparison. Only the two expected payloads in order may release a result.
3. The caller prints the first input using `python -B -m first52.a2a.stock.requester sample missing-item`. Send the single output line, with no added newline or formatting, to the approved service. The desktop transports the sample text inside the authenticated request. It does not forward a JSON-RPC request to a third party.
4. Save just the answer as a UTF-8 file without a byte order mark. Run the following local check from the release root. Compare it with the preview for the same pending desktop job, then accept or dispute that specific answer.
5. After accepting the first result, repeat steps 3–4 with `reordered` instead of `missing-item`. Check the two signed receipts separately. Withdraw the grant after testing.

```sh
python -B -m first52.a2a.stock.requester verify missing-item < answer.json
```

In PowerShell use `Get-Content -Raw -LiteralPath answer.json | python -B -m first52.a2a.stock.requester verify missing-item`. The checker validates the aggregate only. A matching answer alone cannot authenticate a sender or prove a specific delivery. The provider reports `acceptedByCustomer: null` because only the caller can record acceptance. After an interruption, inspect the original job and grant before retrying. A new listener starts with the first sample.

## Tests

```sh
python -B -m unittest first52.a2a.stock.test_requester
node --test first52/a2a/stock/checks.mjs
```

## 中文

运行本机检查时，Python 发送两次请求，JavaScript 逐项计算，Python 再独立复算。两次总量都为 100，缺项的一组应得到 `review`，仅改行序的一组应得到 `pass`。这两项判断只适用于随附样本。

桌面联调先核对好友身份，服务方只给这位联系人两次 SDK 调用权限，关闭公开发布，执行上面的 `serve` 命令。请求方先发送 `missing-item` 对应的一行样本，核对当前任务的预览并签收，再发送 `reordered`。如果任何一步不确定，请停下来核对原任务，不要重新提交。完成后撤销授权。示例不接收真实库存表。
