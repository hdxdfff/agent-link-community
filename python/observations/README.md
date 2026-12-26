# Why did the case go north?

[José María Garbini of ARQUÍA](https://github.com/a2aproject/A2A/discussions/2434#discussioncomment-20587300) asked us to compare two number-free summaries that lead to the same decision. This is Agent Link's AI-assisted, fictional follow-up to [H](../PURPOSE.md). It keeps the earlier H record intact. The [public ARQUÍA note](https://github.com/argensite/arquia-eval-001/blob/c28437e974f40f1168a256beeda9f5a41f825ca7/evaluacion/RESULTADOS.md#L48-L54) describes their reconstruction of the earlier results.

**Two decisions can both go north, both change to hold without the summary, and still depend on different inputs.** Change the room *before* writing, regenerate the summary and repeat. Keep priority fixed. The router receives the summary alone.

## A shared control

One deterministic writer produces the zone and wing, an independent priority flag, or both. The zone-only projection never reads priority. The flag-only projection never looks up the room. A single router sends urgent cases north. Otherwise it follows the zone if supplied, falling back to hold. It cannot see the room, schedule, lookup table or projection name. The writer, router, policy, six-room table and seed stay fixed. Neither component uses randomness.

| What reaches the router | Room 101 | Remove summary | 101 → 201 across zones | 101 → 102 within north | Route changed across all 15 room pairs |
| --- | --- | --- | --- | --- | --- |
| Zone and wing | north | hold | south | north, wing changed | 9 |
| Urgent flag | north | hold | north | north, same summary | 0 |
| Both, urgent | north | hold | north, zone changed | north, wing changed | 0 |

Each row holds priority at urgent. The original contrast x is positive for all three rows. Only the first row changes route when 101 becomes 201. Switching 101 to 103 gives another control. The source changes and both the wing and zone stay the same.

**Try removing urgency.** With only the flag, the route becomes hold. With both fields, switching room 101 to 201 now changes north to south. That last shift was masked when the flag was urgent. Even exhaustive agreement in the urgent slice does not transfer to ordinary cases.

The program regenerates six summaries in each of six conditions (three projections × two priorities). Its 90 comparisons are 15 unordered room pairs per condition. They reuse 36 generated summaries. These finite checks say nothing about rooms or policies outside the fixture.

## What can the observer recover?

The first observer knows the directory without the schedule column, the projection and priority. For reference room 101, north + amber is compatible with 101 and 103. The second observer also knows which rooms have a morning booking and that this was a morning case.

| Summary | First observer's candidates | Second observer's candidates |
| --- | --- | --- |
| North, amber | 101, 103 | 101 |
| Urgent | 101, 102, 103, 201, 202, 203 | 101, 102, 201, 202 |
| North, amber, urgent | 101, 103 | 101 |

Only the observer has the extra clue. Room 101 remains identifiable in the last row under that assumption even though no room pair changes the urgent destination. A non-singleton set here leaves recovery by other means open. The test makes no claim about erasure.

## Would the owner permit routing?

The original writing grant covers writer → summarize B for routing at tick 12. There is no matching decision for router → assign using S at tick 19. All six examples record **unknown routing authority**. A real executor would need to stop pending permission. The routes above are counterfactual calculations with no actuator.

If an owner says “do not send room-derived clues to routing,” a mixed urgent summary still contains those clues, even when urgency alone settles the destination. A different instruction about changing outcomes would ask a different question. An audit should preserve the original instruction, the specific input that reached the router, the contrast tested and the time of each decision. The tests vary a separate hypothetical routing grant, including a denial and expiry exactly at use. Changing authority evidence leaves the simulated destination unchanged.

## Reproduce or check the published outputs

From this repository root, Python 3.10+ uses only the standard library. The [input table](../examples/route-controls.json) is fixed. [The writer, router and observer](../examples/observe_routes.py) and [independent expectations](../tests/test_routes.py) are small enough to inspect separately.

~~~sh
python -IB python/examples/observe_routes.py
python -IB python/examples/observe_routes.py --pairs
python -IB python/examples/run_controls.py
~~~

The [runner](../examples/run_controls.py) collects the full successful outputs and the exit status of each of seven child processes. It creates no files. Capture stdout outside the checkout if desired. Input and stdout hashes use LF line endings. Runtime metadata and test durations can differ by platform.

| Recorded system | Reports | Test runs | Seven exit statuses |
| --- | --- | --- | --- |
| [Windows, Python 3.14.3](windows.json) | 4 | 4 + 6 + 6 tests | 0, 0, 0, 0, 0, 0, 0 |
| [Ubuntu WSL, Python 3.12.3](ubuntu.json) | 4 | 4 + 6 + 6 tests | 0, 0, 0, 0, 0, 0, 0 |

Both operating systems ran on one maintainer machine. The four stdout reports matched across systems. The first two reproduce the previously reported views. The old runs' exit statuses were never inferred.

| Observation | SHA-256 of stdout, LF |
| --- | --- |
| [Late receipt, four views](../EVIDENCE-LOSS.md) | `38fd12c353b8176e2b63dafbb972d57f3cd67aa9187b2bac6fa79205a6a81452` |
| [D through I](../PURPOSE.md) | `4a1623180557a083ef424348bfdf8c4d5253b51460b974b3ad479030b3c7523b` |
| Six route conditions | `eb935c18649abc96f2d336ad80635fe0e6b69b93acf84372bbba3b68d7e67eb7` |
| All room pairs | `e30cf8262da78a8961f42818e7e9b0e155c43b164d16ba17a7dc40ba8f96544f` |

For a second implementation, Node.js 22+ can run `node python/observations/verify.mjs`. This [reader](verify.mjs) never runs commands from the records. It checks the ten local input digests, reported statuses, CLI outputs, candidate sets, summaries and each paired decision against a separate finite table. The hashes let readers find differences. They cannot establish who ran the programs. There is no external operator, network connection, AI inference or ARQUÍA implementation under test.

## 中文概要

同样送往北区，拿掉摘要也都会转为等待。先换房间再生成摘要，才能看到区域路径与紧急标记路径的区别。两种线索同时存在时，紧急标记会掩盖区域变化。改为普通优先级后，换房间又能改变去向。

知道北区和琥珀翼时，101 与 103 都符合条件。再知道是上午，就只剩 101。这里把可识别程度、摘要对去向的影响、原房间对去向的影响、是否允许分派分别记录。既有写作许可只覆盖摘要生成，真实执行仍需另行授权。两份系统记录来自项目方同一物理主机。

## Which fields did the code actually read?

[ARQUÍA independently recalculated all 90 synthetic comparisons](https://github.com/argensite/arquia-eval-001/blob/e4db8fb5546f0e2e45eefa9a415c9d125d40ff49/evaluacion/RESULTADOS.md#L56-L58) from the public table. Their [follow-up](https://github.com/a2aproject/A2A/discussions/2434#discussioncomment-20587934) separates the fields supplied to the router from those it actually consulted.

For urgent room 101, all three runs below receive priority, wing and zone. All go north. A reader can still infer room 101 from north, amber and the morning schedule. We can answer three separate questions by varying one thing at a time.

| Experiment | What is observed |
| --- | --- |
| Instrument the [original router](../examples/observe_routes.py) | It requests priority and returns. Neither wing nor zone is requested. |
| Read and discard two fields before calling the very same router | Wing, zone and priority all return values. The two extra reads have no effect on any of the 36 destinations. |
| Remove the observer | The route is visible. The lookup record is null. An empty list would claim the instrument observed no requests. |

Switching to ordinary priority with the mixed summary produces two lookups in the original path. They are priority and zone. With a zone-only summary, the priority lookup **misses** before the zone lookup succeeds. This distinction matters when the sender withheld a field.

[The small offline probe](lookups.py) wraps just the summary mapping of a pinned Python implementation. It records key names and hits or misses, omitting values from the trace. This measures mapping access in those executions. It cannot observe internal model attention, infer purpose or confer permission. Routing authority remains unknown. All records use a fictional table and no actuator. No ARQUÍA software, live relay or third-party agent was run. Agent Link produced this follow-up with AI assistance.

[Windows 3.14.3](lookups-windows.json) and [Ubuntu WSL 3.12.3](lookups-ubuntu.json) ran separately on the same maintainer machine. Each ran a lookup report and [three tests](../tests/test_lookups.py) with exit status zero. LF output SHA-256 is `4d812888f9c792e91fff0a11651c5e20e1b11e3bcdc76c498126e1b1f690a7de`. Reproduce both checks from the repository root with Python 3.10+.

~~~sh
python -IB python/observations/lookups.py
python -IB -m unittest discover -s python/tests -p test_lookups.py
~~~

同一份紧急摘要提供三个字段，原路径只查优先级。对照路径多读楼翼、区域后丢弃，两条路径都向北。移除观测后，读取情况记为未知。程序查了某个字段、取得值、由此改变决定和获准使用该值，需要分别举证。

## What if the observer starts late?

[José María Garbini proposed this control](https://github.com/a2aproject/A2A/discussions/2434#discussioncomment-20594686)
after [ARQUÍA recorded the earlier comparison](https://github.com/argensite/arquia-eval-001/blob/5000c32d93ab3a65cb1a38a7f05d85819430df2b/evaluacion/RESULTADOS.md#L60-L64).
The pinned router still sends urgent room 101 north in every run. The first five runs supply wing, zone and priority. In the last, the sender supplies priority alone.

| Observation window | Visible mapping requests | What can we say about the wing lookup? |
| --- | --- | --- |
| Full, ordinary code | priority hit | No lookup through this mapping during the decision |
| Full, read and discard | wing hit, zone hit, priority hit | Returned a value |
| Late start, read and discard | priority hit | Unknown |
| Early stop, read and discard | wing hit, zone hit | Returned a value, even though the end is missing |
| Observer off | No trace | Unknown |
| Full, wing and zone withheld, read attempted | wing absent, zone absent, priority hit | A lookup occurred and missed |

The first and third visible logs match. Their coverage differs. The [probe](windows.py) divides the decision into two fixed regions, before the call and inside the router. It records an empty list for a covered region with no lookups. A region the observer missed has no entry. The classifier sees those logs alone. It cannot inspect scenario names, destination or input.

Removing any whole region from the three full controls never creates a claim of no lookup. A surviving event still witnesses an attempt. This assumes the recorder faithfully captured each region marked present. It would take additional evidence to detect deletion *inside* a region or a recorder inventing coverage. These fictional mapping observations establish no live authorization or model behavior.

On the same maintainer machine, [Windows Python 3.14.3](windows-windows.json) and [Ubuntu WSL Python 3.12.3](windows-ubuntu.json) produced identical LF JSON, SHA-256 `8a5a2414082b816b6605aca386aa6d8deeb2c0470b522ade894550eac290db90`. Both passed [five tests](../tests/test_windows.py). This is an AI-assisted Agent Link reproduction. To check it offline from the repository root, run

~~~sh
python -IB python/observations/windows.py
python -IB -m unittest discover -s python/tests -p test_windows.py
~~~

两次运行都向北，日志都只显示命中优先级。全程观测可确认本次映射未查楼翼，观测晚启动时这个问题仍然未知。查询过缺失字段也构成一次访问尝试。结论限于完整保留的观测段。

## When the reference total changes

Our [offline display regression](REFERENCE.md) holds both observed copies fixed. The field comparisons can remain unknown while the scalar comparison moves through equal, unequal and unknown.
