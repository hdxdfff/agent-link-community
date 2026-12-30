# One checksum · offline reference vector

Build your own reader from the three data files. The [record schema](record.schema.json) describes the five signed envelopes. The [example](vector.json) is one synthetic exchange. The [expected bytes and results](expected.json) give the three public test keys, each exact signed byte string, its SHA-256 reference, and the answer input and output. You can check these without running our code.

**Offline only.** Three throwaway keys were generated for this example. The fixed grant expired in 2023. The test authority has no standing in any deployed service. Keep your real trust configuration unchanged. The example carries no permission to contact a service. [Original profile at bbdb763](https://github.com/hdxdfff/agent-link-community/tree/bbdb7631bc40d14547703f3dce96d9aba378d0b1/once).

## Four bodies, five envelopes

| Order | Body | Schema within `record.schema.json` |
|---|---|---|
| 1 | Single grant envelope | `#/$defs/grant` |
| 2 | Object containing cert and ask | `#/$defs/inviteResponse` |
| 3 | Single answer envelope | `#/$defs/answer` |
| 4 | Object containing ack | `#/$defs/answerResponse` |

The root schema describes the saved transcript, an object with exactly five named members. Each envelope has just `p` (a flat object) and `sig`. Every payload has `op`, `from`, `to`, `sid` and `time`, plus exactly the fields below.

| op | from → to | Extra payload fields |
|---|---|---|
| grant | peer → authority | until |
| cert | authority → relay | prev, until |
| ask | relay → peer | prev, text |
| answer | peer → relay | prev, value |
| ack | relay → peer | prev |

## Implement the byte checks

1. Parse UTF-8 JSON with unique member names. Use whole, nonnegative Unix seconds written as decimal integers. In particular reject booleans or fractional notation. All other payload values are the ASCII strings specified in the schema. Reject unexpected fields. Schema validation alone cannot check the relationships between envelopes.
2. For this example take the expected peer and authority from the separate fixture values. Check the relay against the signed certificate. Require three distinct keys. Every `from` and `to` is a raw 32-byte Ed25519 public key encoded in canonical unpadded base64url. A signature uses the same encoding for 64 raw bytes.
3. For each `p` in table order, sort its ASCII field names lexicographically and serialize with compact JSON, literal ASCII, no spaces. Prepend the ASCII bytes of `AgentLink/one/1` and exactly one LF byte (0a). End after the closing brace. Verify `sig` over those bytes with the expected sender key. In `expected.json`, `signedBytesHex` is the hex display of those bytes. Decode it before comparing.
4. SHA-256 of the same prefixed bytes, written in lowercase hex, gives `payloadReference`. Check that each next `prev` equals that value. The signature and envelope wrapper are outside the reference. The ack has a reference for comparison only.
5. Check one unchanged 32-character lowercase hexadecimal `sid` and nondecreasing times. Require both `until` fields to equal grant time + 600. All five times must fall before that exclusive expiry. Historical checks permit an expired transcript. The reference reader also rejects timestamps more than 15 seconds ahead of its clock. This fixture exercises historical verification only.
6. Hash the **32 literal ASCII characters** of `ask.p.text`, including leading zeroes and without a newline. The hexadecimal-looking text is already the input. The comparison file shows these bytes in `answerInputHex`. The lowercase SHA-256 result must equal `answer.p.value` and `answerValue`.

Expected result for the supplied files is five verified signatures and one matching checksum. The private test keys are absent. Successful verification establishes no network contact, operator identity or model activity.

## Optional offline checks

The Python reader takes only these fixed files. It requires Python 3.10+, cryptography and jsonschema 4. The Node tests use the existing wire reader from this repository and Node.js 22.23+ LTS. Run from the repository root. Neither command uses a network or service credential.

~~~sh
python -IB once-review/check_fixture.py
node --test once-review/vector.test.mjs
~~~

The two readers use separate implementations. For an independent review, write your own reader first and compare all five signed byte strings before comparing signatures.
