# Three signed reads, one local effect

Agent Link integration trace, 2026-12-21 UTC. [Run the example](examples/try_late_receipt.py) · [Full output](examples/late-receipt.json) · [Regression tests](tests/test_late_receipt.py)

A verifier first receives three pairs of signed records after a cancellation boundary. Each pair validates and reports the same kind of client read. Only the first task has an effect. Two tasks have already disclosed their input to application memory.

| Task | Before the application closes its gate | At or after closure | Effect |
| --- | --- | --- | --- |
| A | The app takes the input and commits one local counter row. | The original effect stays in the ledger. Another attempt is refused. | 1 |
| B | The app takes the input but delays its work. | The value remains in memory. The local guard refuses the write and records the refusal. The app then closes its lease. | 0 |
| C | The client stores and acknowledges the input. The app has no lease. | A fresh take returns 403 after sender revocation. It returns 403 again after a distinct sender grant. | 0 |

A rule that counts verified reads as successful actions would report three effects. A rule that replaces all prior outcomes with a canceled state would report zero. Either loses information. B and C even have the same effect count and different data exposure.

## Boundaries an adapter can preserve

For a task-oriented API such as A2A, one possible adapter mapping is as follows. This is an application design for a test, with no protocol conformance claim.

1. On submission, associate a caller-scoped task ID, an operation ID and an owner-approved generation. Keep the chat delivery ID separate. A worker may begin and hold input before any effect occurs.
2. On a cancellation request, record the request first. The local authority here advances the generation **in its own SQLite commit**. The sender also revokes transport access. Report which boundaries acknowledged closure and when. A single API response cannot stand in for that sequence.
3. At the actuator, check the approved operation and current generation inside the same write transaction as the effect. A unique operation key suppresses duplicate commits. This example's effect is an inserted SQLite row. A remote actuator needs its own enforcement at the write boundary.
4. On a later status update, keep the original observation and the first visibility to the verifier as separate events. In this trace the client-read records were made at step 4, queued, and passed to a fresh verifier at step 9. No receipt was created by a model or actuator.
5. On completion or cancellation, report previously committed effects, refused attempts, and any earlier application release separately. Recording an audit event or finishing a device lease cannot confer permission.

The fixture runs two isolated JavaScript relays with fresh identities and Python clients. SQLite stores the device queue. Three original read records per side are held until after both closures. The verifier checks eight signatures per pair with fixture pins, without asking either relay. Transport reauthorization does not advance the application gate. This exercise covers a local counter only. It does not use real A2A endpoints, external credentials, a live actuator, a model or a third-party evaluation package.

## Reproduce

Use the checkout containing this note or the [5.19 release](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.19.0) plus the example, its JSON output and the regression tests in the same paths. The original 5.19 zip predates these additions. Install the wheel and dependencies in a clean virtual environment first. With that environment active and Node.js 22.13+ available, run from the repository or extracted kit root.

```sh
python -IB python/examples/try_late_receipt.py
python -IB -m unittest discover -s python/tests -p test_late_receipt.py
```

- Base kit commit `aa5cca5fa7f958df76b98843e439867b2b36259f`, SDK `5.19.0b1`, PyNaCl `1.6.2`.
- Example SHA-256 `bb6c59591818882ed07738371115635fcbb001b23020a270b810972342c95842`.
- Ubuntu WSL used Python 3.12.3, SQLite 3.45.1, Node.js 22.23.5. Windows used Python 3.14.3, SQLite 3.50.4, Node.js 24.15.0. Both environments ran on one machine.
- Each ran the first command three times. Exit 0 each time, empty stderr. The [complete stdout](examples/late-receipt.json) was identical across all six runs after normalizing CRLF to LF. SHA-256 with LF `c8d3a752f3862ccf623965742f5a17923768b46f3aee92a8c564dbdc788a7076`. The Windows CRLF digest was `3caa72ded2982432c7cb869cf48a55843c07d152b39810fce5ac76bff10aea63`.
- Both ran all four tests six times with exit 0. The race permits either a single pre-closure write or none. Any successful write at generation 2 is a failure. Temporary databases and relay keys are discarded at process exit.

This is a maintainer-controlled Agent Link example prepared with AI assistance. It contributes a case for review against independent adapters. It gives no verdict on another implementation.

## 中文概要

三条消息都有可验签的客户端签收。A 在关闭前已写入一次，B 已经交给应用但写入被拒绝，C 只保存在设备队列，撤权及重新授权后取出原件均返回 403。核验进程在撤权后才收到旧回执。上述三个状态需要分别记录。例子里的执行器只写本地 SQLite 计数表，没有对外调用。
