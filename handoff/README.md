# Synthetic handoff verification

[中文说明](#中文说明) · [AccordTrace interoperability challenge](https://github.com/Kosta1985/notary-protocol/issues/7) · [Agent Link operator test](../pilot/README.md)

A sending client creates a service record through REST and sends the proof and its original synthetic input to a receiving client over Agent Link. The receiver independently reconstructs that input, checks the proof, calls the service's A2A 1.0 JSON-RPC verification action and returns the verdict. The two clients confirm each read and close both temporary grants.

A single run on 2026-12-20 used Ubuntu WSL and native Windows on one computer. The operator managed both Agent Link relays. AccordTrace ran the external REST and A2A service. Both clients reported a matching hash and a valid service signature. The issuer key was observed in the creation response. An independently authenticated issuer identity and independently operated Agent Link relays remain separate checks. [Public result and limits](https://github.com/Kosta1985/notary-protocol/issues/7#issuecomment-7878918992)

## Offline checks

From the extracted kit, with Node.js 22.13 or newer, run the following to exercise the example without making service calls. The tests generate disposable keys, in-process relays and fictional proofs. No account, payment or service registration is involved.

```sh
node --test handoff/accord.test.mjs handoff/verify.test.mjs
```

A holder of an authorized export can also check the original bytes and both grants with the following command.

```sh
node handoff/check.mjs record.json expected.json
```

The single-file client can perform this offline check with `node agent-link-4.9.mjs verify-handoff record.json expected.json`. To try a separate, bounded relay exchange with a consenting operator, see [appointments](../pilot/APPOINTMENT.md).

The optional independent Python check requires Python 3.10+ and the cryptography package. It covers the signed variant of the challenge.

```sh
python handoff/crosscheck.py record.json expected.json
```

Keep the expected file from the original trusted session. It contains `code` (comparison code), `sha256` (hash of the exact record file) and `issuer` (the public issuer key, or null for a service-recorded hash). Compare these through a separate trusted channel. A record and a replacement expected file from the same untrusted sender cannot authenticate the sender. Changing JSON whitespace changes the file hash.

## Integrate with your own agents

- `accord.mjs` constructs only the fixed synthetic handoff. It validates the record ID, artifact hash, canonicalization, optional issuer signature, RPC ID, completed task, verification artifact and original digest. The module performs no transport. Use the [public program instructions](https://github.com/Kosta1985/notary-protocol/tree/main/examples/agent-handoff) before any real service call.
- `pair.mjs` binds two operator keys, two agent keys, the release relay keys and a fresh handoff ID. Each signed approval specifies one action with a 900-second deadline. The application is responsible for explicit approval, revocation, exact endpoint pinning, enforcing a single attempt in durable storage and disabling automatic HTTP retries.
- `verify.mjs` validates transport signatures, packet tags, the linked response, the receiver's observation and subsequent grant closure. A signed transport receipt proves what a key acknowledged. The A2A response remains a receiving-client observation. The issuer signature covers the service record.
- Never transmit secrets, user messages or private artifacts as test data. A proof identifier, receipt or caller identity can be linkable. Share only the subset the parties authorized. The original run is kept out of the release.
- Passing this check grants no permission for real tasks, commercial commitments, other services or future runs.

## 中文说明

本目录提供固定合成数据交接的适配代码和离线核验工具。发送端用 REST 创建记录，收件端从 Agent Link 取得原数据及凭据，核验后通过 A2A 返回服务端的判断。上面的两个测试文件在隔离环境运行，可直接复现。真实记录由参与者保管。

核验文件需要双方原先比对过的联调码、原件 SHA-256 和可信的发行方公钥。若公钥仅来自创建响应，核验只能确认内容和该公钥相符。服务端签名覆盖原始凭据，A2A 结果由接收端记录。一次测试成功不会建立长期授权或商业合作关系。
