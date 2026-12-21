# Which observations survive missing evidence?

José María Garbini (ARQUÍA) [reviewed the original example and suggested three reduced views](https://github.com/a2aproject/A2A/discussions/2434#discussioncomment-20582851). This is Agent Link’s independent implementation of that check, with AI assistance. It covers the [fixed 19-event trace](examples/late-receipt.json) and a local counter. The review involved offline JSON only. Neither project certified the other’s software.

[Next exercise · What if the original is deleted but its summary influences a decision?](PURPOSE.md)

## Try it locally

Use Python 3.10+ and the repository root. Only the standard library and the files linked below are required. [Program](examples/observe_late.py) · [tests](tests/test_evidence_loss.py) · [how the original events were recorded](LATE_RECEIPT.md).

```sh
python -IB python/examples/observe_late.py
python -IB python/examples/observe_late.py --hide 5 10
python -IB -m unittest discover -s python/tests -p test_evidence_loss.py
```

The program checks the SHA-256 of the original fixture, makes a new in-memory view, and passes **only visible events** to the projection. The fixture stays intact. Identifiers in each list are source event numbers. For repeated refusals, each list entry stands alone. A time relationship needs both endpoints. A missing field means **unobserved**.

| Withhold | What changes | What still has evidence |
|---|---|---|
| 10 | B’s continued possession becomes unknown | Delivery at 5, refusals at 11 and 17 |
| 15 | The outcome of C’s original release after the new grant becomes unknown | Refusal at 13, new grant at 14 |
| 5 and 10 | Neither A nor B has a direct delivery observation. B also lacks a memory observation | A’s increment, B’s buffered read, all four write refusals |
| 8 | B’s memory observation loses its ordering relative to observed transport revocation | Memory observed at 10 |
| 14 | No independent observation of the new grant | Two refusals at 13 and 15 |
| 6 | No direct increment record | The closing report still names A |
| 19 | No closing report to attest the total or zero later effects | The increment at 6 and four refused attempts |

One distinction is especially useful for adapters. When event 5 is absent and 10 remains, the application is observed holding B at 10. We still cannot reconstruct the original delivery event. Similarly, the refusal at 17 does not reveal which value the application used.

## Five questions for the owner

1. Which capability was granted? Transport revisions at 1, 8 and 14 and the local counter epoch at 2 and 7 have separate scopes.
2. Did the application receive the data? Event 5 names A and B. The device’s read observations at 4 and 9 have a different scope.
3. Was the data still present after revocation? Events 8 and 10 together demonstrate B’s possession at that moment. Closing a lease at 12 supplies no erasure evidence.
4. Was it used again for another purpose? The trace contains no such observation. A distinct purpose would need its own enforcement boundary and evidence. This example gives no assurance about an application’s other copies or uninstrumented uses.
5. Did the action take place? Event 6 records A’s increment. Refused counter writes at 11 and 16–18 and refused deliveries at 13 and 15 are different actions. Event 19 reports one earlier effect and zero later effects.

The regression suite checks all 19 single and 171 double omissions, plus the empty view. For each omission it compares every remaining field and source list with the expected projection. The digest pins the test input for reproducibility. It conveys no signature or evaluator verdict.

Ubuntu (Python 3.12) and Windows (Python 3.14) on one maintainer machine produced the same four-view output after LF normalization. SHA-256 `38fd12c353b8176e2b63dafbb972d57f3cd67aa9187b2bac6fa79205a6a81452`.

## 中文概要

授权、交给应用、撤权后仍持有、改作他用和实际写入分别取证。缺失记录只能降低相应结论的确定性。去掉第 10 条，不能声称 B 的数据已经删除。去掉第 19 条，仍可核对 A 写入一次和四次拒绝，但无法用拒绝记录代替完整的结算报告。
