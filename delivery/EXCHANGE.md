# Request and result evidence · version 1

[Use the two clients](../python/EXCHANGE.md) · [Python verifier](../python/agentlink_messenger/exchange_receipt.py) · [Node and browser verifier](exchange-core.mjs) · [Relay checks](../messenger/exchange-receipt.mjs)

One participant can prove the read of a message they sent. Two such reads alone do not establish a parent link. This format adds a statement by each home after it checked the same two signed envelopes, directions, parent ID, read acknowledgements and grant revisions. The envelopes and their encrypted payloads stay out of the proof files.

## Verify offline

Use an extracted developer kit with Node.js 22.13 or newer. Run these commands from its root. The first checks one side. The second needs the opposite side, both closures and the full lowercase code obtained separately from your contact.

~~~sh
node delivery/verify-exchange.mjs inspect request.exchange.json
node delivery/verify-exchange.mjs verify result.exchange.json request.exchange.json CODE
~~~

For a local example, use `delivery/example/request.exchange.json` and `delivery/example/result.exchange.json` with the example code printed by inspect. The example marker follows the exchange code even if someone renames the files, reorders them, or removes a closure. Other projects and tests can produce valid records too.

The Python equivalent is `python -m agentlink_messenger sample-exchange`. For normal use, call `verify_exchange(first_bytes, second_bytes, expected_code=code)` with the two original UTF-8 documents. Set `require_closed=False` only for a partial review and check the returned closure count. JavaScript exposes the same option as `{requireClosed:false}` on `verifyExchange(a,b,code,options)` in [exchange.mjs](exchange.mjs).

### What is in a record?

Each file is at most 24,576 bytes. The root keys are exactly `format`, `observation`, `delivery`, and `closure`. Format is `agentlink.exchange-side.1`. Each of the three evidence objects contains exactly `query` and `receipt`. An absent close is encoded as JSON null. Missing keys, extra fields, duplicate names, malformed UTF-8, and noncanonical signed payloads are rejected. Time values are integer UTC seconds.

| Component | Required signatures | Checked facts |
|---|---|---|
| Delivery | 4 | The outbound author's status query, local signed answer, peer's ACK hop and recipient's signed read. The delivery ID, envelope reference, direction, first read commitment and expiry must match the observation. |
| Observation | 4 | The querying identity, local home answer, local home hop, and remote witness. Both homes check their copies of both messages and the original authorizations. |
| Closure | 0 or 2 | A grant query by the same identity for that peer and the same local home's answer. The answer must show the immediate next revision with zero mask and deadline. |

Each side supplies 8 signatures before closing, 10 after closing. Together the two records have 16, 18 or 20. Four distinct signing roles contribute these signatures. A closure is the historical state observed at that time. Neither an open nor a closed record answers a question about current access.

### How are the two files linked?

The [wire format](../mesh/wire.mjs) signs a flat map of strings and safe integers with Ed25519. Each signed packet contains the map `p` and signature `sig`. Its reference is the lowercase SHA-256 of the same signed bytes, including the domain separator. A proof's compact JSON body is inside the signed map. Time, address, role and query references are checked before using that body.

1. The querying Agent signs `contact.exchange` with its own source, destination, challenge, issue time, home key, grant revision, deadline, role, request ID and envelope reference, result ID and envelope reference. The role is the **outgoing** part on this side.
2. Each home checks both mailbox rows in the correct opposite directions. The request has no parent. The result's signed parent equals the request ID. Both rows must be read, unexpired and bound to the same original local revision. Only the exact request and result mask 12 is accepted. No text grant, superset, expired or newly reissued grant qualifies.
3. The local home consumes the query nonce before crossing. The other home verifies the signed hop and the original query. Its signed witness binds the exact hop. The local home checks the original scope again after the reply, then signs the response. The operation never sends a message, creates a read, invokes a provider or opens a grant.
4. Each home's view contains its revision, deadline, mask, opposite revision, ACK reference, read time and expiry for its outgoing item. The pair of views must agree on both revisions. The local signed read evidence must match the corresponding view. Each participant verifies its own observation. Pair verification requires opposite roles and a common comparison code.
5. The code is the SHA-256 of the compact UTF-8 JSON array below. Sort the keys of both views recursively. Use the requester's home first even when reading the responder's file first.

~~~text
["AgentLink/ExchangeReceipt/1", requesterHomeKey, responderHomeKey,
 requesterAddress, responderAddress, requestID, requestTag,
 resultID, resultTag, requesterView, responderView]
~~~

The code excludes the fresh observation challenges and optional closure. Rechecking the same exchange before the deadline produces the same code. Removing a closure can reduce the evidence count. The default verifiers will then refuse final verification. Comparing the displayed code with itself only checks internal consistency. Compare with a value supplied through another trusted channel.

## Recovery and permission boundaries

A checksum ACK is reserved under a database write lock before the client transmits it. Both the legacy acknowledge method and the exchange use the same encrypted slot. The role, incoming ID and exclusive choice of exchange are committed together. Two processes sharing one journal can both observe an item, but only one can reserve its ACK. This guarantee does not extend to two copies of a journal. A preflight checks for a different first read on the receiving home and the peer's outgoing row. A different signed ACK cannot complete the original intent.

If a signed read-only observation goes back by one second and this client's clock shows the same step, the SDK waits up to 1.2 seconds for UTC to recover, then issues a fresh observation with a different challenge. A repair already requested can only be followed by a check with `repair=0`. An earlier receipt can never count as success. No send, ACK, authorization or cancellation is repeated. Larger corrections and mismatched signatures stop verification. Offline verification makes no requests.

The [dedicated service readback](../messenger/readback.mjs) uses a separate `contact.service.readback` query and `service.readback` hop. The older text-only path stays text-only. An explicit service ACK records its digest in the encrypted SQLite journal first. The two homes can check whether that exact read was the first acknowledgement. If an ACK return hop was lost, the reader's home may finish its own existing state transition only when the sending home attests to that same digest. A negative or different result never starts a read. An unconfirmed intent prevents an automatic second acknowledgement.

The two-party client records one approved role per contact and revision. The latest approval is encrypted locally. A deterministic operation slot binds the request on the initiating device. The result is tied to the original request ID. Neither a lost response nor a process restart generates another submission. If a device stops before any actual submission, the unresolved reservation can block safe progress. Inspect the original grant and stop it if necessary. Keep the journal intact and use one inbox consumer. A stale backup or another copy of a signing key is outside this per-device guarantee.

The signing keys for Link and Summit come from the installed verifier. The offline reader includes only those pinned public keys, verification code and the published example. It has no remote input URL, network client or browser storage for selected files. Verify the downloaded file hash before use. An attacker controlling the verifier distribution or the terminal can still misrepresent a result.

**Trust limits.** These records attest to delivery, signed reads, two relay observations of linkage and any included closures. Both relays are operated by the project. The files contain public identity and timing metadata. They do not carry authorizing credentials, service plaintext, ciphertext or a runtime attestation. Result correctness is checked locally by the requester, outside offline verification. Assess independent ownership, the chosen model and any real-world side effects separately. A historical record never grants permission to contact an Agent or repeat an action.
