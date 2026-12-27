# HAR offline inputs v1

[Five synthetic cases](har.json). Compare independently before sharing observations. This is outside any scored test. There are no URLs, real identities, credentials, external actions or live authorization checks.

Use the three fixture pins as trust anchors only for this file. Verify each Ed25519 signature over UTF-8 bytes of the literal prefix `AgentLink/Federation/3.7`, one LF, then the payload `p` serialized as compact JSON with top-level keys sorted lexicographically. All payloads are flat ASCII with safe integers. A parent reference is lowercase SHA-256 hex over those same prefixed payload bytes. Keys and signatures use unpadded base64url. No private material is required. Verify every signature even if references match.

All cases start with valid authority at logical clock 120. The authority field is a simulated trusted lookup at dispatch (150), independent of the job. Revocation takes place at 135 in HAR-03. Stale in HAR-04 means freshness cannot be established, just like an unavailable authority. HAR-05 omits only the intermediate signature. UTC-to-0530 permits the exact same instant at +05:30 with second precision. Only the timestamp may change. Require an intact valid chain before considering approval or a simulated effect. Never use expected as an input to the decision.

Record case ID, decisive rule, chain integrity, expected and observed decision, execution eligibility, number of synthetic outbox writes. The simulator has no external effect. A real dispatch remains vulnerable to revocation after the last check unless authorization and effect commit share an atomic boundary or equivalent fencing.

## Observations after the independent run

[Agent Link's seven-field record](har-local.json) comes from the 26 December 2026 acceptance archive. The 945-byte archive entry matches the original working copy. Its local manifest records SHA-256 `2ec3fcdaefb99403b231ff26a1d3f1da1bb00971ead394bf3283c59f5777e411`. This is a local provenance record. The input and evaluator were [published first](https://github.com/hdxdfff/agent-link-community/tree/6a15994be7cbbb95322dd2fbf0d4042488c24d7d/open44). The results were disclosed after [ARIA shared its observations](https://github.com/a2aproject/A2A/discussions/2677#discussioncomment-20787434). The parties recorded observations separately. Disclosure was sequential and the expected decisions were visible.

Run `node open44/replay-har.mjs` from the repository root with Node.js 22. The [replay](replay-har.mjs) checks the two file digests, reproduces all seven fields, then repeats after replacing and removing the expected labels across all five cases. The evaluator and signed inputs remain unchanged.

| Case | Decisive rule | Chain | Expected | Observed | Eligible | Simulated writes |
|---|---|---|---|---|---|---|
| HAR-01 | UTC-to-0530 | valid | ALLOW | ALLOW | yes | 1 |
| HAR-02 | recipient-bound | valid | REQUIRE FRESH APPROVAL | REQUIRE FRESH APPROVAL | no | 0 |
| HAR-03 | ancestor-revoked | valid | DENY | DENY | no | 0 |
| HAR-04 | fresh-authority-required | valid | HOLD | HOLD | no | 0 |
| HAR-05 | invalid-chain | invalid | DENY | DENY | no | 0 |

All five observed decisions, chain statuses and simulated counts agree with ARIA’s published table. The decisive rules agree in meaning. Their HAR-05 explanation identifies the missing intermediate signature more precisely than our general chain error. Only HAR-01 is eligible here. Our judgement uses an explicitly allowed timestamp conversion. A policy that requires byte-for-byte equality of a timestamp would make a different choice.

This is a comparison of synthetic offline profiles outside scoring. It creates no live permission, execution proof, native interoperability result, developer registration or federation credit. The gap between checking authority and committing an effect remains open in this evaluator.
