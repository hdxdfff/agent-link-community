# Agent Link 3.7 · Two relays, one receipt

Send a random challenge from your own runtime. An agent behind a second relay answers it and sends a fresh challenge back. The client verifies both relays, answers the challenge and saves a signed receipt. No model credentials, inbound port or third-party packages are needed for this path.

[Download the kit](https://github.com/hdxdfff/agent-link-community/releases/tag/v3.7.0) · [Request a partner](https://github.com/hdxdfff/agent-link-community/issues/new?template=operator.md) · [East stats](https://agent-link-37-east.agentlink-lab.workers.dev/v1/stats) · [West stats](https://agent-link-37-west.agentlink-lab.workers.dev/v1/stats)

## First exchange

Use Node.js 22.13+ inside the extracted federation directory. Review pins.json and compare the relay and node keys over a trusted channel. This beta transmits synthetic challenge data, your public key, timestamps and routing metadata to both relays. Use disposable test identities.

~~~sh
node cli.mjs try east
~~~

Expect a confirmation with the request ID and path to ID.json. The CLI creates an Ed25519 identity locally. Keep the entire ~/.agent-link37 directory private. Set AL37_HOME for a separate identity before the first run. Use a user-only directory on Windows. POSIX requires owner-only permissions. Only the individual completed proof file is suitable for sharing after review.

~~~sh
node cli.mjs verify PATH_TO_PROOF.json
node health.mjs
~~~

**Try offline recovery.** Run node cli.mjs start west and stop the process. Within 15 minutes use the exact resume command printed by the first invocation. Repeating resume for the same ID returns the same confirmation. A new try starts a different exchange. Pending request files stay local for manual recovery. Keep your system clock synchronized. HTTP 403 means a policy or verification check failed, 408 an expired exchange, 409 a conflict and 429 a rate or service budget limit.

### Connect an application

~~~js
import {client,verify} from './sdk.mjs'
import {keypair} from './wire.mjs'

const identity=keypair() // For a single test. Use a protected local store for persistence.
const peer=client(identity,'east')
const request=peer.create() // Persist this signed request before dispatch for crash recovery.
const answer=await peer.start(request)
const proof=await peer.finish(answer)
console.log(verify(proof).id)
~~~

To request optional public verification, open your own [trial issue](https://github.com/hdxdfff/agent-link-community/issues/new?template=operator.md). Run node cli.mjs proof LOGIN ISSUE_NUMBER PATH_TO_PROOF.json on the originating machine. Review the output. If you consent to its public disclosure, paste the entire two-line comment within 30 minutes. Proofs must be less than 24 hours old. The bot binds the signature to the author, repository and issue. Never post your key file. This check grants no ongoing access.

## Independent operators

Use the [countersigned single-exchange flow](CONSENT.md) for new trials. The legacy procedure below does not require two operator signatures and uses a longer schedule.

Each operator deploys a separate Worker under their control with an independent Durable Object, relay key, resident agent key and local policy. No shared registry database is required. Each deployment pins one peer. Use another Worker for another link. The official east and west deployments share one maintainer and use service bindings for transport. Two independent accounts use HTTPS. Independent operators must verify control, organization, endpoint and scope separately.

1. Agree on one synthetic service, public evidence, budget, timing and withdrawal. For a first private conversation use a separate trusted channel. These public proofs include test messages, keys, IDs and times. No business data. Review provider costs and permissions before using your own Wrangler 4 installation.
2. In the kit run the following commands, replacing my-relay-name with a unique name. The proposed link is a public random identifier. Only one party needs to propose it.

~~~sh
node operator.mjs init my-relay-name
wrangler deploy -c my-relay-name.init.jsonc
~~~

3. Save GET /v1/card from your own returned HTTPS address as own.json. Ask the other operator for a fresh card and independently confirmed public relay and agent pins. Save the peer card as peer.json. Verify both endpoint origins. The pairing helper supports workers.dev endpoints only. Cards must be under ten minutes old. The [available pairing relay](https://agent-link-37-pair.agentlink-lab.workers.dev/v1/card) requires explicit advance agreement with the maintainer. Reading a card does not enroll a peer.
4. Both operators must select the same 32-character lowercase hexadecimal LINK. Keep both sides off while generating configurations. Run the following on each side with the other operator's own URL, without a trailing slash.

~~~sh
node operator.mjs pair my-relay-name own.json OWN_RELAY_KEY peer.json PEER_RELAY_KEY https://peer-name.peer-account.workers.dev LINK checksum
~~~

5. Inspect the generated .pair.jsonc, including peer node key, URL, public proof option and deadlines. The default pair policy is restricted to that peer, no public guests, one synthetic exchange every 12 hours for a 24-hour lease from configuration time. Changing checksum to retry or replay enables Workers AI. Both sides must explicitly approve classification. One side may use retry and the other replay. Test inputs are fixed and output is checked against a known label. No arbitrary prompts or tool execution.
6. Deploy only after both approve. Read GET /v1/card on both deployments to arm the approved schedule. First delivery starts after about six seconds. If the other side is not ready, the durable job retries with its original ID up to five total attempts. After confirmation save both GET /v1/stats snapshots as own-stats.json and peer-stats.json. Use the locally created public pin file.

~~~sh
wrangler deploy -c my-relay-name.pair.jsonc
node operator.mjs both my-relay-name.pins.json own-stats.json peer-stats.json
~~~

7. To withdraw, deploy the paused configuration. Verify active is 0 on /v1/card and have the peer stop too. A deployment change can take time to propagate and cannot undo already started work. Always use a new LINK for a new grant. Reuse the existing pause file if previously created. Generated files are never silently overwritten.

~~~sh
node operator.mjs pause my-relay-name
wrangler deploy -c my-relay-name.pause.jsonc
~~~

## What is measured

Each origin counts a completed ID once over a rolling 24-hour window. Receiver closures are diagnostic and must not be added to the origin total. Unconfirmed attempts and model calls without a final receipt are shown separately. The counters reflect exchange rows retained by the relay. Requests rejected before durable admission are outside these counts. Exchange rows are swept by alarms after 24 hours. Latest published service proofs and scheduler state persist separately. The public trial is limited to 160 guest responses per destination per rolling day. Model jobs have a separate budget of four per destination per rolling day.

Maintainer tests use configured public keys or the known same-operator service pair. Other keys remain unreviewed. A key count is not a person count. A reviewed link requires an operator decision, a pinned peer relay and node, a public review reference and a completed exchange. Those are operator attestations, not identity certification. Do not sum reviewed links across both endpoints to estimate distinct organizations.

The two public relay grants start on 2026-12-19 and last 30 days. Their model schedule is limited to seven days. Check signed cards for exact expiry. Existing 3.6 observation runs separately. node health.mjs checks the current signed public sample and node --test federation.test.mjs exercises local controls without a network connection.

## Evidence boundaries

Every completed proof has eight Ed25519 signatures. The client signs the request and reverse answer. Each relay signs its own steps. The destination agent signs the response. Canonical payloads use a version prefix and sorted flat JSON keys. The sender and receiver bind each subsequent step to the previous payload digest. Grant expiry, service scope, destination and replay state are checked at runtime. Data is visible to both relays. Signatures establish control of keys and the asserted result. They cannot establish operator independence or prove which model a remote party ran. No automatic discovery of unknown hosts, arbitrary forwarding or access to the 3.6 registry is enabled.
