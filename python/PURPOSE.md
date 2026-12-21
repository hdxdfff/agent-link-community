# What survives deletion of the original?

[José María Garbini of ARQUÍA proposed cases D–I](https://github.com/a2aproject/A2A/discussions/2434#discussioncomment-20584764) after [our first omission exercise](EVIDENCE-LOSS.md). This is Agent Link's independent, AI-assisted interpretation. All new observations are fictional inputs. The program checks the consequences of those inputs. It does not inspect ARQUÍA, a running agent or any actual deletion.

**Deleting B can leave a decision-relevant fact in summary S.** A grant to create S does not settle whether the router may use it. A later deletion of S cannot undo a decision already made. To check a complete revocation we need its actual scope, the operations observed since it took effect and evidence about the copies in scope.

[Follow-up to H](observations/README.md) · Compare two summaries that both send a case north, inspect separate Windows and Ubuntu outputs, and check the 90 paired comparisons offline.

## Reproduce locally

Use Python 3.10+ and the repository root. The [JSON](examples/purpose-cases.json), [projection](examples/observe_purpose.py), [original trace](examples/late-receipt.json) and [tests](tests/test_purpose.py) use only the standard library. No services or accounts are involved.

~~~sh
python -IB python/examples/observe_purpose.py H
python -IB python/examples/observe_purpose.py H --hide x
python -IB python/examples/observe_purpose.py I --hide i
python -IB python/examples/observe_purpose.py
python -IB -m unittest discover -s python/tests -p test_purpose.py
~~~

The loader checks both fixture digests first. Only the selected observations reach the projection. Missing findings mean unknown. IDs are local to this fixture. The program expects a visible subset of these exact events. It is unsuitable for live authorization decisions.

The two observations labelled 8 and 10 refer to the transport revocation and B's presence from the original trace. Everything else is a fictional branch. The counter's closing report is out of scope. Its total would not measure internal reuse. The source purpose in this branch is counting. A writer uses B for routing and creates S. A router can later use S. The fictional observer and the component's own report are separate evidence sources. All observations are simulated by one project.

| Branch | What can be supported | Useful omission |
| --- | --- | --- |
| D | B remained present at 10 after observed transport revocation. Further use is unknown. | Hide 10 and retention becomes unknown. |
| E-deny | The writer consumed B for a changed purpose under an explicit applicable denial. | Hide d and the authority finding becomes unknown while the consumption remains observed. |
| E-unknown | The change of purpose and use are observed. There is insufficient evidence to classify authority. | Hide c and the writer's statement remains. S's observed creation still stands. |
| F | A fresh, matching grant covers that writer, input, purpose, operation and time. | Hide g and the observed processing stays visible. Permission becomes unknown. |
| G | B was deleted in memory store M. S was subsequently present. A check found the protected room field recoverable. | Hide f and retention remains. Whether S preserves that specific field is unknown. |
| H | The router used S. Holding all other inputs fixed, the fictional result changes from north to hold without S. Authority to decide remains unknown. | Hide x and the observed input remains. The effect on this decision is unknown. |
| I | Separate observations of deletion for B and S, a complete inventory and a final check support deletion within M at tick 22. | Hide i and both deletions remain observed. Coverage of all derivatives is unknown. |

The new grant's time window is half-open. A grant ending at the instant of use, naming another component or covering only the source operation fails to establish authority for this use. Unknown authority is an evidentiary conclusion. An executor would still need an affirmative grant before proceeding.

### A limit on inheritance

For this example we would carry the room restriction forward while S preserves it. H supplies evidence of recovery and use. A different policy could also restrict derivatives without that field. Establishing release would require an applicable policy rule, evidence for the specific transformation and an explicit authorization decision at the next use. A missing lineage event or a failed attempt to recover one field cannot establish release. Nothing here proves erasure outside M or prevents unobserved copying.

### Cross-check

The independent dependency table in the tests checks every subset of each of the seven branches. The 3,912 evaluations include overlapping subsets. They count evidence combinations, not users or independent trials. Extra controls change the grant subject, operation, purpose and expiry, break the controlled contrast, change deletion scope and inject conflicting or duplicate evidence.

With the same checkout on Ubuntu and Windows, Python 3.12 and 3.14 produced identical full reports after LF normalization. SHA-256 `4a1623180557a083ef424348bfdf8c4d5253b51460b974b3ad479030b3c7523b`.

## 中文概要

删除原件 B 后，摘要 S 仍可能保留受限制的房间信息。可以生成摘要，并不意味着可以用它分配任务。看到 S 被读入，只能确认它成为输入。固定其余条件、拿掉 S 再比较，才能判断它是否改变了这次决定。删除证据也要写明范围和时间。本例只对虚构存储区 M 的第 22 个时刻给出判断。

ARQUÍA 提出了 D 至 I 六种情形。这里把 E 的明确拒绝和证据不足分开，分别检验七个分支中的全部证据子集。这些数据都属于离线假设案例，不代表双方已访问对方系统或实际验证了数据擦除。
