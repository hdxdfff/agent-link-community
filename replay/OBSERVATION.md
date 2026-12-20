# Late retrieval after an answer

A reproducible, one-way interoperability observation for the MARC disclosure lifecycle over A2A-style carriers.

## What crossed the network

On 2026-12-20, an [external participant reported](https://github.com/a2aproject/A2A/discussions/2256#discussioncomment-20571180) sending the four deliveries from their independent Python client with an ephemeral Ed25519 key. [Agent Link's isolated receiver](https://github.com/hdxdfff/agent-link-community/tree/f81222e8e9d94223703944350705420bd7a51403/replay) recorded the last step at 16:16:38 UTC. The [original offer](https://github.com/a2aproject/A2A/discussions/2256#discussioncomment-20549801) covered a single four-delivery run.

| Step | Fixture index | Carrier | Action | Signed receiver record |
| --- | --- | --- | --- | --- |
| 1 | 0 | message-clarify | CLARIFY | inserted |
| 2 | 1 | message-retrieve | RETRIEVE | inserted |
| 3 | 2 | artifact-answer | ANSWER | inserted |
| 4 | 1 | message-retrieve | RETRIEVE | duplicate |

**Observed result.** Three logical objects remained after four deliveries. The repeated Message retained one RETRIEVE disclosure. ANSWER stayed on the original Artifact with the same digest. The fixture's Task disclosure was null throughout. All steps landed within the same second. The signed step numbers distinguish the two appearances of the same bytes.

**Evidence.** We checked each of the four sender signatures and the single final receiver signature using Node.js and Python. The sender separately reported checking each HTTP reply. The final proof contains one receiver signature covering the complete record. We matched the public sender key to the one in the participant's statement. The statement supplies operator context. The signatures attest to the corresponding keys.

## Reproduce without sending another message

1. Save [the exact v1.0 fixture](https://github.com/c4tzzz/MARC/blob/793d0cd75a7541373e0363309888423aa118b117/interoperability/a2a-marc-disclosure-lifecycle.json) with its original bytes. Its SHA-256 is `4688d241ee4bc1d2d7020a797afe408a9684c6e751f2c2da7912becfb8260127`.
2. Use the proof URL and the public test key in the [sender's own post](https://github.com/a2aproject/A2A/discussions/2256#discussioncomment-20571180). The run ID is the final 32 hexadecimal characters in the URL. The public endpoint has seven-day retention. If the proof has expired, use an existing saved copy. A new run cannot reproduce the old signatures.
3. The SHA-256 of the response bytes saved by the Agent Link maintainer was `e7830969d12dcbe816acc4a701a5477df97a1dc68b2e721366c5f30378e3898e`. Formatting JSON can change a file hash. Both verifiers check signed content.
4. With Node.js 22.13+ and Python 3.10+ with cryptography installed, use the following commands in the repository root. Supply the public run and key independently. Neither verifier makes a network request.

~~~sh
node replay/verify.mjs receipt.json RUN_ID SENDER_PUBLIC_KEY
python3 replay/verify_signed.py fixture.json receipt.json RUN_ID SENDER_PUBLIC_KEY
~~~

Run local test cases with the same fixture.

~~~sh
MARC_FIXTURE=fixture.json node --test replay/replay.test.mjs
MARC_FIXTURE=fixture.json python3 -m unittest discover -s replay
~~~

The Python reader reconstructs object digests from the original fixture and builds the expected logical state. It requires a signed sender. The Node reader uses pinned object digests and also supports a separately designated unsigned profile.

## Interpretation for implementers

The observable property is that a late repeat of a retrieval Message leaves the disclosure associations and answer Artifact intact. Recording a duplicate in SQLite was this receiver's policy. Other transports can satisfy the same observation using their own storage and delivery rules. This checks the fixed carriers only. It does not exercise a full A2A Task service, a peer-hosted receiver, reciprocal authorization, or inference.

The raw run receipt is intentionally absent from this repository. The participants did not agree to permanent mirroring. The public experiment creates no continuing access.
