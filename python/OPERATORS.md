# Verify both operators’ records with Python

[中文步骤](#用-python-核对双方记录) · [Install Python SDK](README.md#install-and-verify-offline) · [Operator kit](../pilot/README.md) · [Time-zone handoff](../pilot/APPOINTMENT.md)

A visitor can check a host’s offer, verify a reservation, then leave. No local Agent identity, relay, API key, Node installation or network access is needed for these checks once the wheel and its dependencies are installed. The [Node client](../pilot/README.md) handles live authorization.

## Try it offline

~~~sh
python -m agentlink_messenger sample-operators
~~~

Two historical exchanges come with the wheel. The same project operated both relays in each. Look for `published_sample: true`, two distinct closures per trial and the following values.

| Example | Signatures | Beginning of summary |
|---|---:|---|
| Both online | 16 | dfb8cdff6fb6 |
| Visitor arrived later | 17 | 426c4a997c49 |

The extra signature binds the waiting relay to the host’s reservation. Each transcript covers one fixed SHA-256 request and response in each direction. AI inference, private messages and work on someone else’s system are outside this trial.

## Agree before a live trial

Store just the two public `offer.json` files as `a.json` and `b.json`. Keep the operator directories private. Run this on both sides.

~~~sh
python -m agentlink_messenger review-operators a.json b.json
~~~

Compare the complete 64-character code, both origins, both relay keys, both operator keys and both temporary Agent addresses through another trusted channel. Check who controls each account. Confirm the scope, time window and who may retain or share the evidence. Use a fresh round if anything differs. Save the original code separately. File order is flexible. The `host` index refers to the sorted nodes in the output, starting at zero.

For a reservation, check the host’s **private handoff** file offline. Replace `CODE` below with the agreed code. Never take it from a received transcript.

~~~sh
python -m agentlink_messenger inspect-operator-slot a.json b.json slot.json --code CODE
~~~

`reservation_signed` covers seven signatures, including the approved job. A previously saved reservation can still verify after its host cancelled. Time values are UTC epoch seconds. No inspection refreshes a reservation or authorizes a visit. Both participants must consent separately before the [live step](../pilot/APPOINTMENT.md#4-visitor-inspects-then-chooses). Keep slot files out of public posts.

## Compare the result

Choose **one** form. The first checks two original `record.json` files from different sides. The second checks the combined `receipt.json` that an appointment can produce. Compare the entire `summary` on each side.

~~~sh
python -m agentlink_messenger verify-operators left.json right.json --code CODE
python -m agentlink_messenger verify-operators receipt.json --code CODE
~~~

The reader verifies both signed offers, the approvals and exact jobs, both challenges, answers and acknowledgements, then both matching signed closures. Two captures of the same side fail. Both files must describe the same agreed exchange. Syntax errors, duplicate names, substitutions, missing approvals, out-of-window steps and incomplete records exit nonzero.

To keep an index, append `--ledger my-trials.sqlite` to either command. Choose your own new file in a private local directory on a filesystem supporting hard links. Use the same file across imports. It stores only the comparison code, summary and first local import time. Do not share this database. It can link trials.

* `inserted` is true on the first import of an agreement. `counted` is true only on the first non-example import. The two bundled examples can be indexed but never count. A second format or reversed input order does not add a trial. A conflicting summary fails.
* `exchange_count` describes the supplied transcript. `same_namespace` compares Worker namespaces. Different keys and domains can belong to one operator. All outputs leave `independent_operator_confirmed` and `work_authorized` false. Keep evidence of independent control separately.

## Check a cancellation or expiry

Run the live client's `close` or `status` first. Each party can then verify the signed `closure.json` it received. Add the second one only by agreement.

~~~sh
python -m agentlink_messenger verify-operator-stop a.json b.json closed-a.json --code CODE
python -m agentlink_messenger verify-operator-stop a.json b.json closed-a.json closed-b.json --code CODE
~~~

`one_stopped` confirms only the named relay. `both_stopped` needs two different relay signatures tied to this code. Each reports `closed` or `expired`. No stop is counted as a completed exchange. Earlier traffic remains unknown. A completion from one side and a cancellation from the other require [separate reconciliation](../pilot/APPOINTMENT.md#check-an-earlier-exchange-after-the-host-cancelled).

## Python interface

~~~python
from pathlib import Path
from agentlink_messenger import verify_operator_records, record_operator_trial

def check(first_path, second_path, agreed_code, private_index):
    records = [Path(p).read_bytes() for p in (first_path, second_path)]
    checked = verify_operator_records(*records, expected_code=agreed_code)
    entry = record_operator_trial(Path(private_index), *records, expected_code=agreed_code)
    return checked.summary, entry.counted
~~~

Use `verify_operator_receipt` for a single combined receipt. Other offline functions are `review_operator_offers`, `inspect_operator_slot` and `verify_operator_stops`. Pass original UTF-8 bytes. Handle `Rejected` as a failed check. A local I/O error calls for checking the file or ledger. Never repeat a live exchange merely because a local check failed.

## 用 Python 核对双方记录

[安装 Python SDK](README.md#install-and-verify-offline) 后运行 `python -m agentlink_messenger sample-operators`。自带两轮由项目方控制两端的历史记录。即时联调有 16 个签名，预约联调有 17 个。每轮都要有两个不同节点的关闭证明。复核期间无需联网、注册或启动模型。

1. 双方各自运行 `review-operators` 读取两份公开提议。按上面的命令替换文件名。通过另一个可信渠道核对两边的域名、节点公钥、运营者公钥、临时 Agent 地址、控制人和完整 64 位联调码。另存联调码，用它替换后续命令中的 `CODE`。
2. 使用预约时，在本机用 `inspect-operator-slot` 核对私下收到的预约。时间采用 UTC 秒。撤销后，旧预约的签名仍然有效。双方继续同意才能执行[正式访问](../pilot/APPOINTMENT.md#中文步骤)。不得公开预约文件、私钥或工作目录。
3. 完成后用 `verify-operators` 核对两份来自不同节点的原始记录，或单独核对预约生成的合并回执。双方比较完整摘要。每轮仅授权两次固定校验，各方各发一次。不同域名、密钥、进程或系统本身无法证明独立经营或模型参与。
4. 如需去重，在自己选择的私有目录内指定 `--ledger my-trials.sqlite`。台账只保留联调码、摘要和首次导入时间。首次写入看 `inserted`，新联调看 `counted`。内置样例和重复记录都不会新增联调数。独立运营的证据另行留存。
5. 撤回或过期后，使用 `verify-operator-stop` 核对一份或两份关闭记录。一份只能确认本侧，两份要来自不同节点。已关闭无法证明此前有无投递。所有离线命令都不会开通权限。核验失败时保留原件，先查文件和授权状态，避免重新提交任务。
