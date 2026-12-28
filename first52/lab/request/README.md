# Two valid receipts, one unresolved request

**New companion.** Keep the stop acknowledgement and replace acceptance with a dispute. [Run the decision-swap and ordering checks](../decisions/README.md). This compares the signed statements behind two identical review summaries. [Ubuntu](../decisions/runs/ubuntu.json) · [Windows](../decisions/runs/windows.json) · [Outside review](https://github.com/probityai/agent-evidence-vectors/issues/352#issuecomment-8137423641). The original scorer below remains unchanged.

A provider signs that it saw a stop. The caller also signs acceptance of an answer to the same request. Should a reader choose either ending?

**Test one claim.** Given the pinned Agent Link desktop fixtures, each reader must verify both records, recognize their shared claim and return `review_required` in either order. Seven distinct signed statements survive deduplication. An invalid second file invalidates the comparison. An exit code of zero alone cannot settle the request.

[Request format and comparison rules](https://github.com/hdxdfff/agent-link-community/blob/71befdbfdb1c7f70abd25f85358c12a7ad8d9518/first52/REQUEST.md#portable-comparison-rules) · [Fixture inputs](https://github.com/hdxdfff/agent-link-community/tree/71befdbfdb1c7f70abd25f85358c12a7ad8d9518/first52/request-cases) · [Input byte counts and hashes](inputs.json)

## Reproduce in this folder

Scoring the two retained runs takes Python 3.10+ with the standard library. Read the reports as data. A local comparison takes no account, network access or live model.

```sh
python -IB score.py runs/ubuntu.json
python -IB score.py runs/windows.json
python -IB test_score.py
```

For a fresh run use Python 3.10+ with cryptography 41+ in that interpreter's environment and Node.js 22.23+ on PATH. Use `python3` if appropriate. Download the [published 1.3.0 ZIP](https://github.com/hdxdfff/agent-link-community/releases/download/first-link-mcp-v1.3.0/AgentLink-First-Link-MCP-1.3.0.zip) into this folder. Retain the ZIP intact. The capture script executes the two released readers after checking the whole archive against this pin.

```text
71127 bytes   application/zip
b4bf5dd32da914ccc5ed2dded42aac41ae01b868414f7762a8eadadb502604a8
```

```sh
python -IB capture.py AgentLink-First-Link-MCP-1.3.0.zip local.json
python -IB score.py local.json
```

Use a new output name each time. Record the capture hash before scoring. Capture saves the complete UTF-8 stdout and stderr strings with original line endings, exit status, runtime versions and input fingerprints. It only accepts the public ZIP. The script reads no personal exports. Score reads at most 128 KiB and never runs report content. Exit 0 means all 34 match, 1 identifies failed case/reader pairs, 2 means the report or manifest could not be scored. The comparison accepts JSON member reordering, rejects duplicate names and distinguishes booleans from numbers.

## Expected behavior, per reader

| Condition | Checks | Signed statements | Decision |
| --- | ---: | ---: | --- |
| One stop, acceptance or dispute | 3 | 3, 5, 5 | The documented individual outcome |
| Same file supplied twice | 3 | 3, 5, 5 | Same outcome, one distinct record |
| Acceptance and dispute in both orders | 2 | 6 | Conflict |
| Stop plus either decision in both orders | 4 | 7 | Conflict |
| Wrong original code with one or two valid files | 2 | No verdict | Fail the command |
| Changed acknowledgement signature alone or on either side of acceptance | 3 | No verdict | Fail the command |

The comparison counts unique signed statements across both records. A valid conflict reports `signaturesVerified=true`, `verified=false`, `state=review_required`, `outcome=conflict`. All reports describe history only. Authorization is `none`, inference is unchecked and execution and billing effects remain unknown. A failed command must exit 1 with an empty stdout and the expected reader diagnostic. A crash is a failed check.

The changed fixture is a local derivative. Replace just the first ASCII character of the synthetic acknowledgement signature with A, or B if already A. The wrong-code control changes the first character of the fixture code to 0, or 1 if already 0. No tests require private material.

## Frozen evidence and limits

The same project owns the synthetic producer, both reader implementations, scoring policy and both environments. The maintainer knew the published intended outcomes, inspected some outputs and [froze both captures](https://github.com/hdxdfff/agent-link-community/tree/d3dcc87243768661ea7330838d5ea21ed6758f56/first52/lab/request/runs) before adding the scorer. These are disclosed-answer, same-operator checks on one Windows machine and its Ubuntu WSL environment. Each file below is an application/json capture. Reader binaries and fixture inputs are pinned to the [released source](https://github.com/hdxdfff/agent-link-community/tree/baff335f3bf9e0acd171d5127758b9fa666c004d/first52) and ZIP above.

| Capture | Python / cryptography / Node.js | Checks | Bytes | SHA-256 |
| --- | --- | ---: | ---: | --- |
| [Ubuntu](runs/ubuntu.json) | 3.12.3 / 47.0.0 / 22.23.5 | 34/34 | 13485 | `b3560e60339d9090e3caebb72ec7019acdabe1b9ccfaba1cf23f3b9557f073c1` |
| [Windows](runs/windows.json) | 3.11.9 / 51.0.1 / 24.15.0 | 34/34 | 13520 | `53f1150fc249d9bf85cb5d6f285c53ae6afb8dd09920b26434af5d7e4b5762cd` |

All 68 checks were exercised. Retaining only the first or last result fails 14 checks per capture. Returning the acceptance record for every input fails 30. Both readers agreeing on a false grant fails twice. See [control tests](test_score.py).

A matching report establishes agreement with this fixture contract. Anyone can write a matching JSON file. This comparison cannot authenticate its operator, prove production admission or show that real work or costs stopped. There is no external operator or CI adoption claim. For an independent comparison report the fixed revisions, your role, environment, capture hash, denominator and any mismatches. Share only synthetic evidence you have reviewed.

## 中文复跑

同一请求里，服务方确认看到了停止通知，调用方也确认接受了结果。两份记录分别验签通过，合并后应交由人工核对，顺序不影响结论。先用上方三条命令检查留存结果。需要复跑时，下载原版 ZIP，运行 `capture.py` 保存本机报告及摘要，再用 `score.py` 检查。两个环境均由我方控制。样本不会授予执行权限，也不能说明实际计算或计费是否停止。
