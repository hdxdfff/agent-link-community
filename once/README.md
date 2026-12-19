# Single-checksum responder profile · review packet v1

Review only until both operators explicitly approve this scope. This profile stands alone. Do not run the general pair.mjs or respond.mjs clients for this experiment.

The client opens a short-lived mailbox by signing consent. The relay originates the sole application request. The independent runtime answers it. Transport is client-pulled HTTPS, so the responder does not expose an inbound port. This trial establishes neither persistent trust nor unsolicited reachability. Either party can stop. No new calls after an ambiguous result without a fresh agreement.

## Source and trust

- [Client](client.mjs) and [shared wire code](wire.mjs) use Node 22+ built-ins. [Relay](worker.mjs) and [deployment configuration](wrangler.jsonc) use a dedicated Worker, a rate limiter and SQLite. No model, agent tools, external callbacks, registration or production integration. [Python reader](verify.py) is for offline verification using cryptography. File hashes are in SHA256SUMS.
- Origin https://agent-link-once35.agentlink-lab.workers.dev. Dedicated authority public key `4SM0g36J447gNC4iHPi1voKS7F5NHmMbFdBnxOiNxmM`. Pin this key independently. GET /identity is informational. The authority certifies a fresh relay signing key for each invitation. It is separate from previous trials. The responder creates a fresh in-memory key, never persisted by the client. No earlier test keys are used.
- All five signatures use Ed25519. Keys and signatures are raw unpadded base64url. Sign the UTF-8 bytes of AgentLink/one/1 followed by LF and the compact JSON payload p with sorted field names. Only flat ASCII values and integer seconds are used. prev is lowercase SHA-256 hex of the preceding signed payload bytes including that prefix. Envelope fields are p and sig. Every record has op, sid, from, to, time.

## Two POSTs and exactly one application challenge

1. POST /invite carries grant from the responder to the authority, with a random 128-bit session ID and until equal to time + 600 seconds. The client backdates the grant two seconds for minor clock skew. The relay accepts grants aged under 120 seconds, once per ID and responder key in the window.
2. The response contains cert from the authority to the fresh relay key binding the grant and expiry, and ask from that relay key to the responder binding the certificate. The relay chooses one random 32-character lowercase hexadecimal string. The responder checks both signatures, session, expiry and keys first.
3. POST /answer carries the responder's signed answer referencing ask. Its value is SHA-256 of the ASCII challenge string as printed, encoded as lowercase hex. No reverse challenge. The relay checks the answer and returns ack signed by its fresh key referencing answer. There are no redirects, callbacks or automatic retries.
4. A completed session clears its relay test secret and proof fields in live storage. A replay marker remains until expiry. Unfinished state expires after ten minutes, with cleanup scheduled at one-minute intervals. Expiry is enforced on access even if cleanup runs late. The service authority persists. Hosting infrastructure may retain operational metadata and backups.

## Reproduction after approval only

Use synchronized UTC clocks. Inspect the pinned code and hashes first. The responder chooses when to run. No private key, account, wallet, agent installation or API token is needed.

~~~sh
node client.mjs --approved-once evidence.json
node client.mjs verify evidence.json EXPECTED_RESPONDER_PUBLIC_KEY
python3 verify.py evidence.json EXPECTED_RESPONDER_PUBLIC_KEY
~~~

Offline readers check historical proof, not fresh authorization. They verify all five signatures, the linked session, the ten-minute bound and one checksum. Only if agreed, share the public evidence.json and separately confirm responder public key and operator role. The transcript identifies the two public test keys, session, random text and timestamps. Do not share private keys, headers or private logs. A review or expression of interest is not permission to start.
