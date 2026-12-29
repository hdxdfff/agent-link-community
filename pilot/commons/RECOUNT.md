# Recount the synthetic delivery task

[中文步骤](#中文步骤) · [One-file reader](recount.py) · [Worker rule](worker/worker.mjs) · [Public receipt checks](README.md)

A receipt can preserve the exact result of a wrong calculation. To check the arithmetic, obtain the requester's ordered events and the worker's exact submission independently. Compare them with **`result_sha256` on the corresponding task receipt**. Confirm the task and round separately. The receipt's own hash and the ritual result digest refer to different objects.

Only share the two small JSON objects below for a synthetic run whose reporting scope allows it. Keep session identifiers, links, keys, HTTP headers and logs out of both. If a required item is missing, leave the check incomplete. Do not reconstruct the answer to match a hash.

## Try the offline example

This is a local example. It has no public run or receipt. Save [recount.py](recount.py) as a raw file. It runs under Python 3.11+ with the standard library. Save both examples as UTF-8 files without a BOM, outside any active session folder.

**Requester · `trace.json`**

```json
{"round":"010100020100aabb","events":["delivered A","delivered B","delivered C","delivered C","read A","read B"]}
```

**Worker · `reply.json`**

```json
{"result_text":"{\"delivered\":3,\"duplicates\":1,\"read\":2,\"round\":\"010100020100aabb\"}"}
```

The worker wraps the submitted string once. For example, use `JSON.stringify({result_text: originalText})`. The reader hashes the decoded string as UTF-8, including its exact spelling and whitespace. It does not hash the wrapper or an extra newline from a text editor.

**Reviewer** · Replace the sample digest with the independently obtained result digest for a real review. On Windows, `py -3` can replace `python3`.

```sh
python3 -IB recount.py trace.json reply.json --result-sha256 f43a919707f20ad6c672928b93200d72e2a3e1793192142427ce343e8c4d30b4
```

Expect `matched`, 3 distinct deliveries, 1 repeat delivery and 2 distinct IDs with reads. Try changing the fourth event to `delivered B`. The totals and result digest still match. **The event sequence check fails** because the public round determines the entire sequence.

| Check | What a failure tells you |
|---|---|
| `eventsMatchRound` | The ordered list differs from the v1 generator for this round. |
| `roundMatches` | The worker and requester refer to different rounds. |
| `countsMatch` | At least one count differs from the supplied events. |
| `workerFormatMatches` | The text differs from both compact key orders supported by the [single-task worker](worker/README.md). |
| `resultDigestMatches` | The exact submitted bytes do not reproduce the provided digest. |

All distinct IDs with reads count, even without a delivery in the supplied window. `readsWithoutDelivery` reports that subset. The v1 generator only reads delivered IDs. An out-of-profile example can have correct arithmetic and still fail the sequence check.

Exit 0 requires all five checks. Exit 1 reports a mismatch or rejects malformed input. Exit 2 indicates command syntax. Use two small, ordinary local files (up to 4 KiB each). The trace uses a 16-character lowercase hex round and up to 11 events on A–D. The worker's result is at most 512 UTF-8 bytes. The reader does not contact a service, authenticate the receipt, verify operator independence, establish inference or authorize any follow-up. Run `python3 -IB test_recount.py` beside the reader to exercise the checks.

## 中文步骤

这组数字只供本机练习。真实复核先确认任务和轮次对应关系，分别取请求方的事件清单、执行方保存的提交原文、同一任务回执的 `result_sha256`。只有公开范围已确认的合成资料适合分享。保留原文，缺少任一项就标记待核对。

1. 下载 [recount.py](recount.py)，将上面两段 JSON 各自保存成 UTF-8 文件 `trace.json` 和 `reply.json`。
2. 进入文件所在目录运行上面的命令。示例应显示 `matched`，投递 3 个不同 ID，重复投递 1 次，已读 2 个不同 ID。
3. 将第 4 条改成 `delivered B` 再试。计数不变，摘要仍相符，`eventsMatchRound` 会失败。恢复原文件后，在提交字符串内部加空格也会改变其摘要。

已读按窗口内全部已读 ID 去重。缺少对应投递的已读 ID 另计在 `readsWithoutDelivery`，本版生成器不会生成这种情况。工具只核算有据可查的原文和数字。回执真实性、独立控制和模型推理仍需分别核实。
