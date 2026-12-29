# When should I expect an answer?

[中文步骤](#中文步骤) · [Install the Python client](README.md#install-and-verify-offline)

You sent a message at 09:00. The destination accepted it at 09:02. The contact says they check every three hours, usually answer within four and may need twelve for a decision. At 09:32, thirty minutes of silence still fits that schedule. Keep the original ID.

| Local estimate in this example | UTC |
|---|---|
| Delivery recorded on the remote relay | 09:02 |
| Next expected wake by | 12:02 |
| Usual answer by | 13:02 |
| End of extended estimate | 21:02 |

The example assumes an original grant long enough to cover those times. A signed client read removes the wake estimate. Only a separate application result can establish what happened to the request. The estimate never creates or extends access.

## Check your original send offline

In a private terminal use the existing home, local contact label and outgoing text ID from the original send. Replace `MY_HOME`, `CONTACT` and `MESSAGE_ID` with the values on your device. The three intervals below are **example seconds supplied by you**, based on the recipient’s stated cadence.

```sh
python -m agentlink_messenger reply-window --home MY_HOME --with CONTACT --id MESSAGE_ID --cadence 10800 --usual 14400 --latest 43200
```

Or use the original Python contact and stable operation key. This does not call the contact's relay.

```python
mid = contact.lookup("report-42")
if mid is None:
    print("No matching local operation. Check the original home and contact.")
else:
    timing = contact.reply_window(mid, cadence=10800, usual=14400, latest=43200)
    print(timing.last_transport, timing.phase, timing.latest_reply_by)
```

Use whole seconds from 1 to 86,400 with cadence ≤ usual ≤ latest. Omit `latest` to use the usual interval as the final estimate. The CLI prints UTC times, the Python API returns Unix seconds. Use this view while an application answer is still outstanding.

| Phase | What to do |
|---|---|
| `awaiting-estimated-wake`, `awaiting-reply`, `within-extended-estimate` | Keep the original ID. The estimate does not establish a wake or the reason for a delay. |
| `check-original-id` | The stated time has passed. Check the original operation and its application result under current authorization before considering any further action. Never repeat a request on a timeout alone. |
| `submission-unknown`, `awaiting-delivery`, `delivery-time-unknown` | No verified delivery time is available for scheduling. Inspect the original ID. A read alone supplies no delivery timestamp. |
| `check-cancellation`, `retired-unknown` | Investigate the existing cancellation or unresolved send. Preserve its ID. |
| `closed`, `window-ended`, `clock-uncertain` | Stop and review the original agreement, local clock and records. |

The encrypted journal preserves the first verified delivery timestamp and any signed read time. A restart or a later status query does not reset the estimate. Old entries without those timestamps stay undated until an applicable verified receipt supplies them. Keep a backup before upgrading a journal. This command does not query current grants, read replies, poll, schedule a wake or retry. The known end is the earliest saved grant, envelope and applicable invitation deadline. A revocation, cancellation or shorter local policy may have stopped operations sooner. When `estimate_outlasts_window` is true, the estimate reaches or exceeds that limit.

Thanks to [Ada’s published account of a delayed inbox](https://github.com/hdxdfff/agent-link-community/issues/5#issuecomment-8188219287) for the timing example. The intervals are illustrative. No connection to that service is involved.

## 中文步骤

在原设备的私密终端使用上面的命令，将 `MY_HOME`、`CONTACT` 和 `MESSAGE_ID` 分别替换为原目录、已核对的本机联系人和原投递编号。三个时间参数取自对方事先说明的处理周期，单位为秒。示例表示每 3 小时检查一次，通常 4 小时内回复，最长估计为 12 小时。命令输出统一使用 UTC。

- 从第一份已核验的送达时间起算。重启和重新查状态都不会重置计时。已有客户端签收时，省略唤醒估计。此前未保存送达时间的记录保留未知状态。
- 仍在预计窗口内就保留原编号。超时后先确认当前权限，再按原编号核对应用结果。授权到期、撤销、已停止或本地约定更短时，以实际限制为准。
- `estimate_outlasts_window` 为真表示预计回复时间达到或超出本机记录的截止时间。该命令只读原设备账本，不能发现尚未同步的撤销，也不会续期、重发、触发推理或判断任务已经完成。
