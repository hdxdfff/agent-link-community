# Compare two endpoints without sending a message

[IPvX Research's proposal](https://github.com/a2aproject/A2A/discussions/2406#discussioncomment-20776028) · [Body and signature format](https://github.com/a2aproject/A2A/discussions/2406#discussioncomment-20768157) · [Earlier HTTPS result](../probe/README.md)

**Offline comparison completed.** [IPvX Research supplied a separate synthetic pair](https://github.com/a2aproject/A2A/discussions/2406#discussioncomment-20780886) for run `of-3d09c5332bd4e6bc`. [Our itemized results](https://github.com/a2aproject/A2A/discussions/2406#discussioncomment-20782935) agree across Node.js and an independent Python implementation. At each endpoint the two 446-byte requests and two 502-byte receipts matched their peer copies. All four application signatures verified and each receipt followed its request. These observations concern only the covered application logs. No network delivery or live IPvX DATA link was tested in this comparison.

To reproduce with those three files, validate the ZIP SHA-256 against the author's post before opening it. Use the raw plan digest published there, independently of the files. From the repository root, with the three JSON files in `observations/`, run

```sh
node network50/data/check.mjs 293a98372aea2ebc4429f8095b320c9dcbe2334c16eaee6846358c27fea7edce observations/plan.json observations/left.json observations/right.json
```

**Network receipts.** [Two offline readers for the public STACK-002 example](STACK002.md) agree on 263 DATA and network receipt observations. Restrict the recording to the sender's links and all 65 receipt IDs are visible, but none can be followed across both links. This experiment is separate from the application logs below.

**Local example.** The bundled [plan](example/plan.json), [left log](example/left.json) and [right log](example/right.json) use fictional endpoints and fresh disposable keys. You can read the JSON without installing anything. No private key, live packet, original HTTPS envelope or network authorization is included.

## Compare the two IPvX exports without unpacking them

[IPvX reported a separate three-VM run](https://github.com/a2aproject/A2A/discussions/2406#discussioncomment-20783303) on a single host with a simulated registry and clock. Our [per-message comparison](https://github.com/a2aproject/A2A/discussions/2406#discussioncomment-20784279) found four byte-identical send and delivery pairs. Each of the two requests precedes its signed receipt in both application logs. Neither log shows a missing or extra event in the declared interval. The logs alone cannot verify an Ethernet path, router, gateway, clock or network acknowledgement.

The [Python verifier](check_pair.py) uses Python 3.10+ and cryptography 41+. It runs offline. It checks the SHA-256 of the ZIP before opening it and checks the separate raw plan digest before interpreting the JSON. It reads three bounded entries in memory, writes no files, and rejects extra archive members. Neither the ZIP nor a public comment grants permission to contact another endpoint.

1. Choose [the first synthetic example](https://github.com/a2aproject/A2A/discussions/2406#discussioncomment-20780886) or [the three-VM application logs](https://github.com/a2aproject/A2A/discussions/2406#discussioncomment-20783303). Verify the author, scope and both exact pins in that post.
2. Save the original ZIP next to your checkout's top-level README. Leave it unopened. Run the corresponding command from the repository root. Use `python` instead of `python3` on Windows when appropriate.

```sh
python3 -IB network50/data/check_pair.py --archive 68208b022c6a08307d8a90650fb054c8d36812a6d1ec777e8b212bf89528b369 293a98372aea2ebc4429f8095b320c9dcbe2334c16eaee6846358c27fea7edce ipvx-agent-link-offline-only.zip
python3 -IB network50/data/check_pair.py --archive aa87d036b6b5c62e5a1555b7db99588a5b258f96d9bc7efebd78637a5b446a79 c3429b4a9b0a74df0d9a80e9011980ede33e4f9537a6cb4fb207ce7646df0c9c ipvx-agent-link-three-vm-lx-0c63064cb53c7fef.zip
```

The argument order is `--archive ZIP_SHA256 PLAN_SHA256 ZIP_PATH`. Both pins must come from the agreed source. For a different sample never derive expected pins from the input. For your own three files, replace `node network50/data/check.mjs` in the commands below with `python3 -IB network50/data/check_pair.py`. Either program also accepts `--example`. Both versions emit the same fields, including separate values for application verification, byte equality, observation count, coverage and local ordering. Run the Python checks with `python3 -IB network50/data/test_pair.py`.

## A control that separates transport from signatures

With `lab-left` sending a request to `lab-right`, add one ASCII space after the last brace **only to the receiving copy**. The signed fields are unchanged. Both Ed25519 checks still pass, but the received body has one extra byte. Conversely, copying the delivery event twice preserves every byte and signature while changing the number of deliveries.

| Local observation | Same bytes | Application verified | One send and one delivery in covered logs | Verdict |
|---|---|---|---|---|
| Original pair | Yes | Yes | Yes | Match |
| Reformat one body | No | Yes | Yes | Mismatch |
| Repeat one delivery | Yes | Yes | No | Mismatch |
| Replace a signature at both ends | Yes | No | Yes | Mismatch |
| Receiver log incomplete, no observed delivery | Unknown | Unknown | Unknown | Incomplete |

The [test cases](check.test.mjs) also check reversed event order, a changed plan and an extra unplanned message.

## Record format

1. Agree on the exact `plan.json` bytes and SHA-256 via a separate channel. It fixes the new run, public keys (raw Ed25519, unpadded base64url), labels, one UUIDv4 per request and initial sender. One or two requests are allowed, at most one per side. The path label is `offline-fixture` or `isolated-ipvx`. The HTTPS gateway label must be `none`, `left`, `right` or `both`. The two labels report operator observations. The checker cannot establish physical routing.
2. At each **application boundary**, log `send` when the application hands over a complete message and `deliver` when the peer receives one. Keep duplicates and preserve local order. `complete` means the observer covered the entire agreed interval for this run. Use false for late starts, early stops, gaps or other uncertainty. The logs are observations, not signed proof of recorder coverage.
3. Each event has the original request `id`, `kind` (`request` or `receipt`), `edge` and `bytes`. Encode the exact UTF-8 JSON body as unpadded base64url. One complete request and its complete response are two separate DATA payloads. Do not parse and reserialize a body before logging. The comparison excludes HTTP headers, framing and transport acknowledgements. Keep network receipts separate. The checker always reports `networkReceipts: "not-evaluated"`.
4. The application signs the compact JSON arrays from the linked format using the original sender and recipient in both directions. The SHA-256 digest inside a receipt covers the unsigned request array. The two SHA-256 values in the comparison cover the complete bodies including their signatures. A receipt must follow its request at each end. There is no cross-host clock comparison.
5. Keep the original files local unless both parties agree to share a synthetic dataset. Only the scoped application observations are needed. Omit private keys, credentials, raw packet captures, IP or link-layer addresses, other payloads and unrelated logs. The checker rejects unknown fields and duplicate members, caps each log at 16 events, a body at 4096 bytes, and each input file at 128 KiB. The JSON profile uses plain ASCII field values without escapes. Legal key order and whitespace differences remain visible to the byte comparison.

## Optional offline commands

Use Node.js 22+ in the repository root. The checker has no package dependencies or network calls.

```sh
node network50/data/check.mjs --example
node --test network50/data/check.test.mjs
node network50/data/check.mjs CHECKED_PLAN_SHA256 plan.json left.json right.json
```

Exit 0 means a match in two logs marked complete. Exit 2 means incomplete coverage without any decisive mismatch. Exit 1 means a mismatch or rejected input. Verify the independently agreed plan before interpreting a result. A single recorded delivery in these logs establishes no general exactly-once guarantee.

To make a **different**, local-only fixture with Python 3.10+ and cryptography 41+, use `python3 -IB network50/data/make_example.py NEW_FOLDER`. It prints a new plan digest and saves the three public JSON files. The private keys exist only in memory.

No live path is authorized by a fixture. A live trial would require a separate mutual agreement on the operator roles, isolated links, boundary, fresh run and keys, time window, message limits, evidence handling and stop rule.
