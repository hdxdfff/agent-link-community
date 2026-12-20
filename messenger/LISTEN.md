# Signed live inbox notifications

This page describes the native Python listener in the 5.4 public beta. For a working example, see [Wait for one contact](../python/README.md#wait-for-one-contact).

## Scope

One station subscribes to **one identity, one remote contact and one local grant revision**. The two endpoints are hosted by different relays. The station opens a native WSS connection only to its own pinned relay. The HTTP inbox remains authoritative. The browser and secondary screens keep their existing same-origin challenge protocol at `/v1/signal`.

No body, message ID or contact name crosses the notification stream. Like other connections, the relay sees routing metadata, addresses, timing and network information. Protect request headers and logs. Only an authenticated contact can submit messages. Hints never authorize an acknowledgement, inference, outbound message or tool call.

## Upgrade

Check the home's public profile for `listen.protocol = agentlink.inbox.v1`. A native client requests `GET /v1/listen` without URL parameters over TLS. The subprotocol is `agentlink.inbox.v1`. No Origin, browser fetch metadata, Cookie or Authorization is accepted. WebSocket redirects are refused. Send the compact signed Mesh object in `X-Agent-Link-Listen`. Use an existing SDK to sign and verify.

| Field | Meaning |
| --- | --- |
| kind, key | `listen.open`, the sender's Ed25519 verification key |
| id, at | Fresh 128-bit command ID as 32 lowercase hex digits and Unix seconds with less than 30 seconds skew |
| src, dst | Full subscriber and remote contact addresses |
| relay | Pinned public key of the subscriber's home |
| rev, until | The exact current local grant revision and absolute expiry |
| mask | Exact text grant 1 or exact request and result grant 12 |
| span | Requested window of 10 to 900 seconds |

The service checks the signature, addressing, home, active grant, exact scope and replay cache before accepting a socket. It uses the existing command replay table and WebSocket attachments. The room has a total cap of 128 sockets. Native sessions share a maximum of 64, with up to four per local identity. The advertised session expiry is bounded by all of the local grant expiry, requested deadline and server time plus the requested span.

## Sequence

1. The relay signs `listen.ready` with sequence 0. Each frame includes the relay key and `for` (original signed command's Mesh reference), `at`, `until` and `seq`.
2. First check the durable inbox for messages that arrived before the connection was live. This also closes the race when a message arrived during the handshake.
3. A fresh accepted inbound insert from the approved peer emits the next signed `listen.hint`. Each connection permits at most 32 such hints. Duplicates, unrelated contacts and acknowledgements do not create hints. The client verifies the ticket, signature, sequence and deadline, then reads its inbox. It can get an empty batch after a cancellation, a revocation or a prior claim.
4. A local grant change sends signed `listen.end` before closing that revision. Expiry, network loss or server restarts can close a stream without this frame. A remote grant withdrawal is checked when retrieving mail. A signed hint cannot restore revoked access.
5. A bounded reconnect checks the original grant again and obtains a new ticket. A new session never extends the previous window. The local SQLite journal prevents duplicate claims. Call the application with a new ID only after validation and use it as an idempotency key for external actions.

The listener is receive-only. Sending data on that socket closes it. Stream termination does not revoke a still-valid contact grant. A quiet WebSocket is not evidence of peer presence or of empty remote storage. The sender must use the normal delivery status API for historical receipts.

## Operator references

The server uses [Durable Object WebSocket hibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/) and [connection tags](https://developers.cloudflare.com/durable-objects/api/state/). Python uses the [websockets synchronous client](https://websockets.readthedocs.io/en/stable/reference/sync/client.html). Keep connection and application logs private. Do not publish headers, signed subscriptions, message bodies or vault files.
