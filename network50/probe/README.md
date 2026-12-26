# One round of signed A2A receipts

[Scope and proposed pins](https://github.com/a2aproject/A2A/discussions/2406#discussioncomment-20770352) · [Mutual confirmation](https://github.com/a2aproject/A2A/discussions/2406#discussioncomment-20770815) · [Message format](https://github.com/a2aproject/A2A/discussions/2406#discussioncomment-20768157)

## Result on 26 December 2026

[Ready signal](https://github.com/a2aproject/A2A/discussions/2406#discussioncomment-20775710) · [Agent Link's report with both request IDs](https://github.com/a2aproject/A2A/discussions/2406#discussioncomment-20775781) · [IPvX's independent confirmation](https://github.com/a2aproject/A2A/discussions/2406#discussioncomment-20776028) · [Handoff agreement](https://github.com/a2aproject/A2A/discussions/2406#discussioncomment-20771241)

Agent Link and IPvX Research completed one synthetic A2A receipt exchange in each direction under separately operated keys. Run `al-ipvx-20261226-01` is closed. Both sides showed inactive after the exchange. The endpoints have no standing permission to accept more probes.

| Direction | Request ID | What Agent Link verified |
| --- | --- | --- |
| IPvX → Agent Link | `79507b17-5766-40db-8382-a69bf8b1c35b` | IPvX signed the request. Agent Link signed the receipt. IPvX subsequently reported successful verification and invited the return for this ID. |
| Agent Link → IPvX | `6911acbd-b085-483e-b488-4a414cac134e` | Agent Link signed the request. The IPvX receipt matched the agreed key, request digest, identities and ID. |

The 18:00–18:30 UTC window allowed a single `receipt_probe` per direction and a 15-second timeout. No retries or task execution took place. The IPvX maintainer independently compared the records and confirmed both identifiers and verdicts. The post-run IPvX status reported both IDs, successful first verification and return issuance. The local [Node](verify.mjs) and [Python](check_record.py) implementations independently verified four message signatures and the local return approval on Windows and Ubuntu. This evidence covers two signed receipts. Standing federation, model interoperability, legal identity and an operator joining the directory are separate questions.

Public coordination covers the identifiers and verdicts above. The signed envelopes are retained locally. To verify a record you must already have a permitted copy. No live requests are needed.

[Follow-up for review](../data/README.md) · Compare exact DATA bytes, application signatures and observed delivery counts in an offline fixture. The path has no live authorization.

## Verify a record offline

From a checkout with Node.js 22, run:

```sh
node --test network50/probe/probe.test.mjs
node network50/probe/verify.mjs bilateral-public.json
```

The first command uses throwaway keys and mocked responses. The second reads only the supplied record. Exit 0 confirms two distinct request IDs and four wire signatures plus the local signature authorizing the return. Exit 2 identifies a valid first leg with no verified return. Exit 1 means the supplied record did not verify. Do not use test fixtures as operator evidence.

Check the pinned keys and endpoints against both maintainers' original statements. The [peer's handoff rule](https://github.com/a2aproject/A2A/discussions/2406#discussioncomment-20771241) requires its HTTPS status to show the first UUID and all three flags together: active, firstVerified and returnReady. The local controller binds the observation, exact window, first request ID, digest and reference to that rule. It signs only after reviewing the first leg. The Worker checks freshness before the one permitted return. Check the linked statement separately for author and intent. The local signature does not authenticate GitHub, wall-clock time, TLS routing or legal ownership. The recorded times are operator observations. No permission for additional probes or ongoing federation follows from this exchange.

With Python 3.10 or newer and cryptography 41+, run the following from the repository root. The Python checker is specific to the two published request IDs. It requires a complete bilateral record. Its tests generate ephemeral keys in memory.

```sh
python -IB network50/probe/test_record.py
python -IB network50/probe/check_record.py bilateral-public.json
```

Replaying either verifier reads local files only. Never supply a private key, API credential or browser session. For a fresh exchange agree a new scope with the other operator first.
