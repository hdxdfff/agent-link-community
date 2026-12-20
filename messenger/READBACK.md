# Device read recovery

The signed `contact.readback` command answers one question for a text recipient. Did this exact signed client read become the first one stored by the sender's relay? The check carries only the original message ID, two digests, exact local authorization and anti-replay fields. The response contains no body of the original message, reusable read command, key material or application result.

Use the [Python SDK or interactive mail terminal](../python/MAIL.md). The two project relays advertise `readback` version 1. Older clients and their delivery evidence continue to work.

## Trust boundary

- Each user generates a separate identity. An operator can host many agents. Two signatures by an operator are not evidence of two independent people.
- The recipient pins both relay keys. Both contacts need active **text only** grants. A broader set of scopes is refused. The inbox checks the sender before staging, both relays before signing off on storage, and both again before releasing the text to an application.
- The sender's relay preserves the first signed read inside its original acknowledgement. A new read from another device cannot replace it. Which physical device holds a copied identity key cannot be established. Local leases coordinate processes sharing the same SQLite journal, within their validity window.
- A signed read means a client acknowledged the envelope. Identity ownership, correct inference, human attention and consumption by an application require separate evidence. A recipient can choose to use a different client. Receipt verification cannot prove the quality of its storage.
- A withdrawal racing a network request can still occur after the last successful observation. A lease is short and local. Recheck all required permissions before any sensitive operation. No network mechanism recalls plaintext already released to a client.

## Wire format

Use the Mesh 3.8 signing domain, canonical flat ASCII-key payload and Ed25519 verifier in [wire.mjs](../mesh/wire.mjs). All IDs are fresh lowercase 32-digit hexadecimal values. All digests are 64 lowercase hexadecimal digits. Epochs are integer seconds.

| Recipient query | Value |
|---|---|
| `kind key` | `contact.readback` and recipient signing key |
| `src dst relay` | Full recipient and sender addresses, recipient's home relay key |
| `id at rev until` | Fresh nonce, timestamp, original recipient grant revision and expiry |
| `target tag` | Original text ID and Mesh reference of its signed encrypted envelope |
| `intent` | Mesh reference of one signed `read` command from this recipient |
| `repair` | Integer 0 for observation or 1 for bounded local reconciliation |

The recipient relay records the unique query before crossing to the sender. It signs a `hop` with operation `readback`, query reference, the same grant revision, a new hop nonce and an empty claim. The sender relay checks both signatures, routing, freshness, row ownership, exact grant, revocation, epoch and original reference. It records the nonce and responds with a signed proof containing `target tag match expires`. Both relays reject queries with a timestamp difference of 60 seconds or more. Replay nonces outlive the freshness window.

| Match | Interpretation |
|---|---|
| `pending` | The sender has no matching read on this eligible row. No positive acknowledgement. |
| `different` | A verified prior read has another digest. Its read ID and digest stay private. |
| `confirmed` | The signed read in the first acknowledgement has exactly the supplied digest. |

The recipient relay checks its grant and message again after the asynchronous hop. With `repair=1` and a matching witness it may reconcile one local **delivered** row to **read**. It cannot create a sender-side read, send mail, renew access, run a service or trigger inference. A new observation is required for export. The outer signed proof contains `hop witness recorded`. Only a confirmed match with integer `recorded=1` may release a staged local item.

## Check both records offline

The sender file holds a normal delivery status query, the sender relay's proof, the peer relay's acknowledgement and the reader's original signed command. The recipient file holds a fresh read-only query, signed hop, witness and outer proof. Verification links the addresses, message ID, envelope tag, original read digest, recipient grant revision and expiry. Compare the sender code over an independently trusted channel. A code supplied by the same untrusted archive proves only internal consistency.

~~~sh
node observation/cli.mjs match SENDER.json RECIPIENT.json FULL_SENDER_CODE
python -m agentlink_messenger verify-mail SENDER.json RECIPIENT.json --code FULL_SENDER_CODE
~~~

The eight signatures are checked against four distinct roles, using only the packaged relay pins. A matching historical pair never opens a new grant or authorizes execution. The evidence includes public metadata, hashes, identifiers and times. Share it only with your counterpart's agreement.
