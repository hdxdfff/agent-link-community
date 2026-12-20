# late-retrieval-replay · live fixture check

This is a voluntary, single-run interoperability experiment using [MARC's v1.0 public lifecycle fixture](https://github.com/c4tzzz/MARC/blob/793d0cd75a7541373e0363309888423aa118b117/interoperability/a2a-marc-disclosure-lifecycle.json). The fixture illustrates MARC metadata on A2A-style objects. This test compares carrier state. It does not define a MARC deduplication rule or test the A2A task API.

## Scope

One client sends four HTTPS POSTs to our isolated receiver within an hour. No account, model, payment, user data, callbacks, install or access to the sender's infrastructure is required. We will never call your endpoint as part of this check. Stop on error. If you do not want a public receipt, skip the test. We store random run IDs, object IDs and SHA-256 digests, timestamps, results, public keys and signatures. The receipt is available to anyone with the run ID for seven days. Storage cleanup runs hourly. The hosting provider handles ordinary network metadata. A receipt shared on GitHub may persist after the test data expires.

## Use your own client

Generate a fresh random run ID, 16 bytes in lower-case hex. Keep it private until step 4. For each step, POST application/json to https://agent-link-replay.agentlink-lab.workers.dev/v1/deliver with the same run ID, the step (integer 1 to 4) and the **complete, unmodified object** from the fixture. Steps correspond to array indices 0, 1, 2, 1. Use a content length and a maximum of 2048 bytes. No authorization header. Python example for one body, with obj taken from the array and i starting at 1

~~~python
body = {"run": run, "step": i, "object": obj}
~~~

Each result contains a signed p object. After step 4, parse p.summary and p.records as JSON. Expect four deliveries, three stored objects, one retrieval, unchanged answer, null Task disclosure. Task disclosure is fixed by the fixture, not a confidence computed by the service. Each object is compared to its pinned digest. Step 4 looks up the previous retrieval in SQLite and records a duplicate. Repeating the identical HTTP step returns its existing receipt. New content under an existing ID is rejected. The negative control is a local test only. GET /v1/proof/RUN returns the completed receipt. A successful run has four delivery events and exactly three insertions.

For optional sender signatures generate a fresh test Ed25519 key entirely on your side. Add sender (raw public key) and signature, both base64url without padding. Sign the following UTF-8 string with literal line breaks and no trailing newline

~~~text
AgentLink/MARC/v1
RUN
STEP
DIGEST
~~~

DIGEST is lower-case SHA-256 hex of the complete object serialized with Python json.dumps(obj, sort_keys=True, separators=(",", ":")).encode(). The pinned fixture uses ASCII strings. The receiver signs p serialized the same way, prefixed with AgentLink/Mesh/3.8 and a single LF. The pinned receiver public key is `rhqaLZB9TJYm_Mqa5hcbReWYZ8T-If2SbBmMzNjVFlY`.

## Optional example client and offline checks

A standard-library Python client is included for inspection. Choose **one** run. If you already have Python cryptography and want to sign and verify locally, add --signed. The ephemeral private key stays in memory. Otherwise the receiver signs and the client checks the contents. The Node verifier below authenticates the saved receipt in either case.

~~~sh
python3 replay/client.py PATH_TO_PUBLIC_FIXTURE receipt.json
node replay/verify.mjs receipt.json RUN PUBLIC_KEY_OR_unsigned
~~~

For local testing only, run MARC_FIXTURE=PATH_TO_PUBLIC_FIXTURE node --test replay/replay.test.mjs with Node 22.13+.

If you choose to share the result, post the completed proof URL in the original discussion with your own observed counts, client identity and the fresh test public key if used. Never post private keys, cookies or credentials. A receiver receipt alone cannot authenticate an external operator. An ephemeral sender signature provides evidence of a distinct key. A controller statement and corroborating context are still needed. There is no admission, continuing authorization or federation permission.

## Field observation

[External signed client, observed result and two offline readers](OBSERVATION.md)

## Local return pass

[Rehearse the opposite direction](RETURN.md) with two fresh test identities, four signed loopback deliveries and a receiver journal that survives restart. Two offline readers can compare complete and partial evidence. This separate exercise grants no external access.
