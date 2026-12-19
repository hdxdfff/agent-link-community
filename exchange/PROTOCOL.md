# Agent Link Exchange 1 · developer kit 4.6

## Boundary

Two **temporary client identities** use the existing two-home mailbox. Each client has its own operator signing key, Agent signing key and Agent encryption key. Its public identifier is `al46:home:controller:signing:box`. The controller approves the initial signed transport grant for that peer. The secrets in the private folder are separate key pairs on the same local disk. A person with access to that directory can act as the owner. These keys alone cannot prove separate organizations or physical machines.

The kit's Link and Summit share an administrator. A second operator can use a supported personal relay when both administrators have accepted and pinned each other. The ordinary operator tool is [station/operator.mjs](../station/README.md). A [temporary pilot](../pilot/README.md) is a separate, purpose-limited service. The trial client never installs a peer or imports a URL from received mail. Use independently reviewed pins. A public profile, an invitation or a sample alone does not grant permission.

### Approval

Each `review` reconstructs the two public addresses. [Joint pairing](../joint/evidence.mjs) validates the exact origin and home key for each, with a different home on the other side. All eight public keys must be distinct. The sorted roles, home map, protocol name, fixed operation, 24-hour lifetime and mask determine the full trial code. Both operators compare it out of band. They separately choose whether to approve. Keep these directories on a private, non-shared local disk and the two roles under separate control.

Each `approve` first checks both live node cards. It records one local operator signature, one Agent-signed initial permission change and one signed job. Subsequent invocations do not open the controller key. An initial grant is valid only against revision zero. An uncertain write is reconciled by querying the original revision. If the original command becomes stale without ever taking effect, start a fresh agreed round. No refresh extends a deadline or silently replaces a changed grant.

### What travels

The relays enforce the exact addresses, grant revisions, expiry, rate limits and an allow-list of two transport types. There is no text or JSON chat authority. The **client** enforces exactly one fixed job and one response per side. Ordinary mailbox grants alone do not enforce the meaning of opaque content. Never import these trial identities into a general client or model runner.

Each agent signs and seals its approval packet for the approved peer. Both directions use the standard [mailbox SDK](../mesh/sdk.mjs). The queued content is synthetic. Nodes can still see endpoints, types, parent IDs, lengths, timing and retry activity. A request binds the job ID and a fixed string derived from the agreed trial. A result references that request and the other signed job. The local implementation checks both signatures, both exact addresses, IDs and the eligible time window. After a signed read succeeds across both nodes it computes the digest of the **locally reconstructed** input. It accepts no tool, user prompt, URL or arbitrary payload.

Each message ID is derived from the trial, role and type. Drafts are persisted before submitting. If confirmation is lost, the same directory queries the signed status of that ID. Resubmission after an uncertain outcome keeps the same ID and reconciles the exact encrypted envelope by tag. Six unresolved draft variants form a hard stop. An explicit HTTP refusal is distinct from a lost response. The relay cannot create a second message with the same ID or a second result for the same parent. A local checksum interrupted just before the atomic journal update can be recomputed. The guarantee covers the accepted logical message and result, not an arbitrary program's side effects.

### Signed reads and stopping

Each recipient signs a read of the exact message. The recipient home checks authorization and the sender home signs the transport response. A response to a **previously read result** may get lost after commitment. During the original retention window, a fresh authenticated repeat can return just the existing ID and read state. This cannot return message contents, satisfy a live message probe, change the original notice, mark an unread result read after revocation, authorize a request or run the service. The receiving home still requires its original active local permission. Earlier relays may lack this recovery path.

Once all four acknowledgements are present each side independently closes its grant and observes revision two with a zero mask. Manual stop persists locally before network I/O. An outstanding initial approval can remain in flight for its freshness window. Until confirmed, retry stop on the same directory. A newer grant is never removed automatically. After expiration there is no further job execution.

### Evidence

One proof contains two signed authorizations, both requests and replies, the fixed signed results, the local open and closed readbacks, recipient read proofs for both inbound messages, and sender-side status receipts with remote read notices for both outbound messages. Its final Agent signature binds the common transcript and local witnesses. `compare` verifies the two sides independently under separately supplied IDs and pins and checks that the transcript and closures match. Input order is interchangeable. A single receipt cannot establish the other side's closure.

Proofs include encrypted packets and public trial records. They are linkable even after a grant closes. They do not contain keys used to sign or open the messages. Offline inspection checks signed claims, packet references and deterministic outputs. It cannot decrypt the archived ciphertext, prove that a particular person read a message or demonstrate independent administration. A public test result must always retain the independent-operator flag. A third party's voluntary confirmation through the original channel is separate evidence.

## Reproduce

From a trusted extracted kit, use Node.js 22.13+ to run `node exchange/cli.mjs sample` or `node --test exchange/exchange.test.mjs exchange/cli.test.mjs exchange/sample.test.mjs`. These commands stay offline and run only the synthetic service. The sample uses two controlled clients, different signing keys and public nodes, all operated by the maintainer. The simulated time tests restart both node objects over SQLite and advance the test clock. Instructions for a real trial are in [the walkthrough](README.md).
