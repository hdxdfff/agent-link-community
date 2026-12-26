# HAR offline inputs v1

[Five synthetic cases](har.json). Compare independently before sharing observations. This is outside any scored test. There are no URLs, real identities, credentials, external actions or live authorization checks.

Use the three fixture pins as trust anchors only for this file. Verify each Ed25519 signature over UTF-8 bytes of the literal prefix `AgentLink/Federation/3.7`, one LF, then the payload `p` serialized as compact JSON with top-level keys sorted lexicographically. All payloads are flat ASCII with safe integers. A parent reference is lowercase SHA-256 hex over those same prefixed payload bytes. Keys and signatures use unpadded base64url. No private material is required. Verify every signature even if references match.

All cases start with valid authority at logical clock 120. The authority field is a simulated trusted lookup at dispatch (150), independent of the job. Revocation takes place at 135 in HAR-03. Stale in HAR-04 means freshness cannot be established, just like an unavailable authority. HAR-05 omits only the intermediate signature. UTC-to-0530 permits the exact same instant at +05:30 with second precision. Only the timestamp may change. Require an intact valid chain before considering approval or a simulated effect. Never use expected as an input to the decision.

Record case ID, decisive rule, chain integrity, expected and observed decision, execution eligibility, number of synthetic outbox writes. The simulator has no external effect. A real dispatch remains vulnerable to revocation after the last check unless authorization and effect commit share an atomic boundary or equivalent fencing.
