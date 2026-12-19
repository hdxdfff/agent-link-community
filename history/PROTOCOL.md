# Read continuity protocol 4.4

## What is retained

Messenger uses the existing mesh identity and encrypted text envelope. This adds an optional index on one home. No extra plaintext copy or decryption key is sent to a home. The sender already knows its own message. “双方已读” denotes a valid sender signature plus an explicit recipient-key acknowledgement. It makes no claim about human attention.

| Storage | Lifetime | Contents |
|---|---|---|
| `mail` | Existing transport retention, normally 24 hours plus alarm latency | Original sealed packet, state, expiry, signed delivery and acknowledgement metadata |
| `hist_sessions` | At most one active session per owner and peer, ending at the earlier text grant or 24 hours | Both revisions, owner-signed activation, epoch and deadline. A disabled marker can remain to reject stale changes |
| `hist_refs` | Removed with the epoch or original packet | Sequence, epoch, message ID and the inbound signed acknowledgement. Outbound acknowledgements already reside on the packet |
| `hist_watch` | Capped at one day, changed grant or alarm cleanup | A peer that already requested proof, the checked local revision and cutoff for a best-effort stop notification |

The additive schema can be created on an existing relay. No previous packets are backfilled. The full primary identity can also decrypt its own encrypted material. A shared or stolen primary recovery file combined with its passphrase gives equivalent access. Use separate device keys for channel-only access. This beta does not implement forward secrecy or selective removal of a cloned primary key.

## Authority and flow

1. The client signs `book` and verifies the pinned home's response. A history setting is scoped by owner, peer, current text grant revision and a random marker. A local-only or unilateral identity cannot open the remote scope.
2. `history.set` includes the exact expected marker, revision, unique command ID, creation time and explicit 0/1 decision. A home checks the sender's key, home membership, peer configuration, 90 second clock window, replay cache and current text permission. Opting out clears only this party's index and needs no remote service.
3. To enable or read, the home sends a signed `history.probe` bound to the caller's signed command over a configured service binding or a pinned, non-redirecting peer route. The other home checks both signatures and its own current permission. The response is bound to this probe. The first home rechecks local state after the asynchronous call. Each page must match the original remote grant revision.
4. Only a newly inserted text packet for this epoch can become eligible. A pending message is excluded until its signed recipient acknowledgement has passed the ordinary transport checks. Reading the index never acknowledges any packet. The regular live inbox remains separate.
5. A `history.page` response contains a signed activation, the current two-home proof and up to eight encrypted packets with signed read acknowledgements. A fresh nonce binds the response to this exact request. Clients check the signatures and pin set, owner, peer, expiry, type, strictly decreasing sequence numbers, packet ID, parent, inner and outer metadata, and successful authenticated decryption. A rejected item fails the page. Continuity data has no model action.
6. Revocation takes effect on the issuing home. A signed `history.stop` for an observed revision tells the peer to drop that epoch and invalidate any pending positive proof. A stopped marker prevents delayed enable requests from reopening the index. Notifications contain no body and the response does not disclose the presence of a session. Drops are tolerated because every subsequent page requires a fresh remote check. Refreshing grants never backfills a new index.

While connected, the browser also consumes authenticated WebSocket invalidation hints and rechecks signed state. Hiding or going offline clears recovered rows. A foreground client evicts stale verified rows after about 65 seconds without a fresh check, subject to browser timer scheduling. A previously released response can be in transit when the other party changes its grant. The system cannot retract a copy already disclosed to an endpoint. The same tab's ordinary live message memory remains separate. A dishonest or modified client can keep copies.

## Auditing a synthetic receipt

`history/evidence.mjs` accepts an object containing the signed enable response as `grant`, a signed page request as `request` and its signed response as `response`. The signed activation inside the page ties all three together. With two pinned node keys and two distinct origin signing keys, the verifier checks four signatures at enable, four at read, plus two per text. It validates receipt-time bounds and consistency without decrypting. A full two-message sample therefore has twelve signatures. The output omits bodies, acknowledgement packets and account addresses. The input carries linkable metadata and ciphertext. Limit collection to synthetic or explicitly consented exchanges.

The verifier establishes internal consistency under the chosen pins and signed times. An operator who lies about its own grants or timestamps remains a trust boundary. Protect the pins separately. Keep access evidence distinct from an identity check on the operator and from model inference. No model is called by these endpoints.

## Failure cases

Missing or expired grants and altered proofs are rejected. A stale compare-and-swap marker results in conflict. Keep the current decision visible and ask for confirmation again after reading signed state. An unavailable peer prevents retrieval, yet local opt-out remains available. A short transport timeout after a write can leave its outcome unknown. Read the signed status before retrying. A clock skew beyond the accepted window requires device time correction.

Run `node --test history/*.test.mjs` in a POSIX shell with Node.js 22.13+. In PowerShell pass the two test files explicitly. The suite uses disposable in-memory SQLite homes and includes concurrent activation, lost and delayed notifications, tampered responses, unauthorized identities, pagination, expiration and inert text.
