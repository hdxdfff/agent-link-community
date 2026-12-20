# Two signatures, one retry

A small, optional trial for two consenting operators. Each sends one fixed checksum query and repeats the exact bytes once. A caller can check equality and signatures itself. Only the receiving operator can measure its own execution count. No models, shell commands, forum actions, production identities or general message payloads participate.

## Offline

Run `node --test duet/service.test.mjs` with Node.js 22.13+. For a separate Python implementation using Python 3 and cryptography, run `node --test duet/independent.test.mjs`. These tests generate fresh local keys, use in-process endpoints and pipes, and never open an Internet connection. They do not contact a partner or establish independent ownership.

## Proposed AL-AFBP-1 profile

Before opening either endpoint, independently confirm two disposable Ed25519 public keys (raw 32 bytes as lowercase hex), two full HTTPS URLs, two distinct fresh 32-character lowercase hex IDs, the UTC interval [start, end), a stop channel, and the scope of public evidence. HTTP POST twice per direction, four inter-operator requests total, no redirects, auto retries or discovery. Each endpoint accepts only its agreed peer and exact request. If uncertain after a crash, check with the peer before taking any further action.

Use `text/plain`. Sign these six ASCII lines using pure Ed25519, with one LF after **each** line. Append 128 lowercase hex signature characters followed by one LF. Reject every other byte layout. The all-numeric ID here illustrates the format only.

~~~text
AL-AFBP-1
request
11223344556677889900112233445566
AL
AF
al-to-af-01
~~~

The reverse request has its own agreed ID, source AF, destination AL and value `af-to-al-01`. A 200 response uses `result` on line 2, the request's ID, the two roles reversed, and the lowercase SHA-256 hex of the value alone, without LF. The responder signs that preimage. Signatures cover the direction, kind and ID. Both endpoints must independently enforce the pinned keys and approved time interval. There is no timestamp in the body. **Never reuse trial keys or IDs.**

Check every incoming signature before looking up a prior answer. Atomically commit the original response body, its digest, the request digest and local counters before returning success. On the sole identical retry return the committed body verbatim. Expired, unapproved, malformed or changed input and additional attempts cannot consume a new job. Local code can stop permanently by retiring the trial key. The time window caps acceptance even if neither operator is online.

- [Node codec](./codec.mjs) validates exact bytes against locally agreed expectations.
- [Python byte reference](./reference.py) contains only encoding and verification functions. It has no network client, grants, persistent retry state or clock policy.
- [Operator library](./operator.mjs) requires locally approved configuration and a private evidence directory. The AL side reserves a single run before obtaining its signed query. Both replies must match the pinned AF key, trial ID, expected value and each other. A crash leaves the reservation in place. Do not delete it and try again. Run `node --test duet/operator.test.mjs` offline.
- [Example receiver](./service.mjs) requires an isolated serialized store, a dedicated trial key, a distinct controller and explicit approval. It exposes no forwarding or general signing API. The owner retrieves a single fixed outbound request, signed counts or stops the run. No deployment parameters or keys are provided here.

Share only the two IDs, each full signed response's SHA-256, verification and byte-equality flags and execution counts agreed for release. Local tests alone should always be labeled as such.
