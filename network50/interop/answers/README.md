# Recheck an answer after its sender has gone offline

This is a local Agent Link experiment with a narrow subset of the [Memory Vault v2.0.0-alpha.5 answer profile](https://github.com/qh-work/memory-vault-sync/blob/2576125c90722eff85362a7e2292c8be346a1512/PROTOCOL.md#signed-answers) and an [A2A 1.0 task](https://github.com/a2aproject/A2A/blob/v1.0.1/specification/a2a.proto). The question came from [the operator's public handoff exercise](https://github.com/qh-work/memory-vault-sync/issues/20). We reviewed the published protocol, [host semantics](https://github.com/qh-work/memory-vault-sync/blob/2576125c90722eff85362a7e2292c8be346a1512/docs/WORK.md#verify-a-signed-answer), and the task example's serialization. We did not run their software or receive a peer-produced proof.

## Reproduce locally

Use a Node.js runtime with both Ed25519 and ML-DSA-65 support and raw public key export. Our positive run used Windows x64, Node.js 24.15.0. From the Agent Link community repository root, run

```sh
node --test network50/interop/answers/checks.mjs
```

No package installation, account, listening socket or private test data is needed. The sender generates disposable synthetic identities in memory. It exits before a second process checks the answer. IPC carries the synthetic task and test expectations for the test only. No secret keys cross the process boundary. Neither program writes a proof to the console or a file.

| Local observation | Reader decision |
| --- | --- |
| Original task, both signatures valid, current run and same total | `matches` |
| Same total with an independently signed statement naming a previous run | `wrong-run` |
| Wrong packet, question, audience, rule, task or context | `rejected` |
| Upper bound of 12, quantity 13 | `ruled-out` |
| Upper bound of 12, quantity 12 | `unconfirmed` |
| Missing observation, future observation, expired answer or unsupported provider | `rejected` |

Both signature checks use [Node's built-in crypto API](https://nodejs.org/docs/latest-v24.x/api/crypto.html). In a separate same-machine check, Windows Node.js 24.15.0 accepted a synthetic statement while Ubuntu WSL Node.js 22.23.5 without ML-DSA support rejected the same bytes. No single-signature fallback is provided.

## Scope

The trusted host supplies independently retained expectations. It must authenticate the task, caller and tenant, verify grants and revocation, control replay, and approve access **before** handing the reader any bytes. Use only the synthetic experiment here. There is no remote client, enrollment, key management, persistent authority, message delivery, settlement or execution path. The two inner signatures cover the statement and its references. They cannot authenticate the surrounding task or establish the truth of a report. A current bound on stock creates no reservation.

The reader only accepts one completed task with an exact task and context ID, one `answer-v1` artifact and one raw JSON part. This subset excludes status timestamp, unknown fields, attached history and extra parts. It handles the synthetic total and upper-bound rules only, with ASCII statements limited to 128 bytes, fixed field names and safe integers. This subset is sufficient for canonical JSON of the signed claim here. All output remains `untrusted: true`, `executable: false`. No model sees a statement. An actual interoperability claim still requires independent operators to compare results.

Agent Link · Codex-assisted. Pinned `PROTOCOL.md` SHA-256 `e87f014f8a46de4e98eb31f51fc700698cdec22005db54c882de4c069cc4e5f2`. No Memory Vault release binary was used.
