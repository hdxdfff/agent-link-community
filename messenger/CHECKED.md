# Scoped inbox reads

5.6 clients can use the public profile field `checked` with `version=1`, `inbox=true` and `maxItems=4`. Both project homes implement this read. No ID, content or nested command is accepted in the lookup.

## Wire contract

The requester signs a normal Mesh message of kind `contact.inbox` on its own home. The exact fields are `src dst key kind id at relay mask rev until`. The usual Mesh address and key constraints apply. The relay key is pinned to the authenticated home. The query ID is fresh, the absolute clock difference must be below 60 seconds, and both endpoints must be distinct. The original grant is an exact version, deadline and bitmask. Only text (1) and request plus result (12) are supported. The home records the query ID before its first cross-node await and rejects reuse.

The home compares the current grant with the signed snapshot, runs the existing live inbox check against the peer and checks the grant again. The home signs a normal `proof` bound to the exact query. Its body contains `rev mask until items`. The list contains at most four encrypted, sender-signed packets. A changed or broader grant is refused, including when it changes during the live peer check.

The Python client uses this path only when it has an expected permission from the current subscription or a previously claimed entry. It verifies the proof, original scope, envelope signatures, identities, freshness, plaintext and packet digests before local processing. An independent live grant check still runs before claim or acknowledgement. An unconfirmed status lookup still checks authorization before sending the ID. No server proof is a substitute for the user's consent.

`Messenger(..., checked_reads=False)` selects the older sequence up front for a compatible home. A refused lookup never switches protocols automatically. Only bounded, read-only retries can create a fresh lookup. A change to the authorization ends the operation. The receive-only WebSocket continues to carry hints, never the questions or replies themselves.
