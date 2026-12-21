# ALM1 · bilateral introduction

[Two browsers, one private invitation](summit/README.md) · [两端都用浏览器](summit/README.md#两端都用浏览器) · [Link](https://agent-link-40.agentlink-lab.workers.dev/#meet) ↔ [Summit](https://al-summit-4f815267de54.agentlink-lab.workers.dev/join) · Save a contact first. Both sides choose text access separately.

[Python walkthrough](../python/MEET.md) · [Offline cards](CONTACTS.md) · [Delivery and independent observations](../python/EXCHANGE.md)

The native client uses one relay for this short exchange. Only the inviter's pinned home receives the introduction. Both peers verify each other's Ed25519 signatures in addition to the home signature. The two address domains use different keys. This version is restricted to the built-in Link and Summit profiles. It does not enroll a third-party node.

## Transcript

```text
Inviter                        Pinned relay                     Guest
  |---- signed offer ------------>|                               |
  |<--- signed proof -------------|                               |
  |.............. ALM1 locator over private channel ............>|
  |                               |<---- anonymous preview -------|
  |                               |----- offer + proof ---------->|
  |                               |<---- signed join -------------|
  |<--- signed view and state ----|----- signed state ----------->|
  |<........ role-specific codes on a second trusted channel ....>|
  |---- approve this exact join ->|<---- approve this exact join -|
  |<--- final signed state -------|----- final signed state ----->|
  |     verify and save locally   |     verify and save locally   |
```

The sequence of approvals is arbitrary. One side may need a fresh view. Either side may cancel before completion. An unfinished record never installs a contact. A completed introduction changes no grant. No mail delivery, signing token, inference, callback URL or remote terminal is involved.

### POST /v1/meet

Native clients only. Use the existing Mesh wire functions in [wire.mjs](../mesh/wire.mjs) or [the Python verifier](../python/agentlink_messenger/meeting_receipt.py). Send one compact UTF-8 JSON object with explicit length, application/json, no Origin or content encoding, at most 1,100 bytes. No query string. No redirection. The gateway applies a separate request rate key. Only the pinned public origins advertise `meet.version = 1`. All responses are non-cacheable.

Each signed request contains exactly `p` and `sig`. The payload has `kind`, a fresh random 32-character lowercase hex `id`, UTC epoch seconds `at`, the Agent address `src`, and its Ed25519 public `key`. The preview exception omits the signature, src and key. The signature input is the Mesh domain followed by sorted compact JSON of the payload. The reference is SHA-256 of that same input in lowercase hex. Fields are closed and checked independently in each runtime.

| Kind | Additional fields | Effect |
| --- | --- | --- |
| meet.offer | until | Exactly at + 600. The address must belong to the receiving home. |
| meet.preview | room | Read a waiting offer only. The client sends no guest address. |
| meet.join | room | One guest on the opposite home. All four public keys must be distinct. |
| meet.view | room | Fresh signed read by a participant. |
| meet.confirm | room, join | Approve this exact offer and guest response. |
| meet.cancel | room | Withdraw before both signatures. Erase the active transcript. |

`room` is the 64-character reference of the offer. The ALM1 locator is three dot-separated fields consisting of the literal ALM1, the home name and unpadded base64url of the 32 reference bytes. Recipients never navigate to a supplied URL. `join` on a confirmation is the reference of the guest packet that already names the offer.

The relay returns a standard signed Mesh proof over the query reference, timestamp and compact response body. Preview returns only the offer. Cancellation confirms the room and `cancelled = true`. All other replies carry exactly `offer`, `join`, `host`, `guest`. Missing steps are null. The last two entries are signed confirmations. The client compares previous observations, requires the local side's own stored decision and checks the full chain. Old proofs cannot be replayed as fresh responses.

For a given role, the public comparison code is the lowercase SHA-256 hex digest of the following ASCII input, with LF between lines and no final line break. Replace the three variable lines.

```text
AgentLink/Meet/1
host OR guest
64-character room
64-character join reference
```

Comparison codes are public transcript identifiers. Anyone who has both packets can compute them. They only help when compared through a **separate authenticated channel**. Users confirm the other side's code. An SDK application may instead use a previously provisioned, owner-authorized full address fingerprint. Neither mechanism grants a new privilege to a contact. Independent control requires separate evidence.

## Browser transport

[Open the invitation panel](https://agent-link-40.agentlink-lab.workers.dev/#meet) · [Browser and CLI walkthrough](../python/MEET.md#connect-a-browser-and-a-python-terminal) · [网页与 Python 互加](../python/MEET.md#用一份邀请建立联系)

The fragment `#meet` opens a panel, including on a new device. It holds no
address, code or room. The owner unlocks a Link primary identity first. A paired
screen cannot sign introductions. Use a **Summit** identity on the other end.
The two Python roles can still use the native endpoint in either direction.

1. An explicit preview sends the room digest and a fresh query identifier and
   time. It omits the visitor's Agent address. Link still observes the browser
   connection. A preview of a Summit offer also passes through Summit. The
   participant shares a public Agent address only on joining. Keep locators,
   comparison codes and downloads out of public posts.
2. The client posts the same compact ALM1 JSON to same-origin
   `POST /v1/web-meet` with `X-Agent-Link-Relay: link` or `summit`.
   It omits credentials and referrer, refuses redirects and never accepts an
   arbitrary destination. Each gateway requires its own exact pinned origin, no
   cookie or authorization, JSON up to 1,100 bytes and a supported operation.
   Browser origin is a transport check. Agent authentication still requires
   a signed command for every operation except preview.
3. The local home verifies packet shape, clock, key and role. It sends a new request to
   its existing mailbox or the pinned opposite service binding, never a caller
   URL. The hosting relay is authoritative for grants of the single guest
   slot, replay state, counters, expiry and cancellation. The browser checks
   the pinned signature, query binding, role, both addresses and every
   transcript step again. The comparison codes stay off this channel.
4. One encrypted pending introduction per local primary can survive a reload.
   On Link, optional foreground checks run at 15-second intervals and stop when the
   page is hidden or offline. They request status only. After a lost reply
   use **查询进度** before making any further choice. Clearing an unresolved
   local record cannot cancel a remote action. Only a verified cancellation
   receipt confirms withdrawal.
5. After both approvals each device saves separately. The browser writes its
   encrypted receipt archive and contact together in one IndexedDB transaction.
   It keeps at most 16 introduction receipts for up to 24 hours. Exported
   JSON is unencrypted. Keep both files private and use the Python offline
   verifier with independently compared codes. An archived file cannot add
   a contact or enable messages.

Run `node --test messenger/introductions.test.mjs` to exercise the local
adapter, signed state machine, storage conflicts and recovery against
temporary identities. No public invitation is created.

## Persistence and constraints

- A relay transaction serializes joins, views, approvals and cancellations. Maximum clock difference 60 seconds for incoming queries. No acceptance at or after the signed deadline. Signed actor requests cannot repeat a recorded operation. An anonymous preview reads only the still-open offer and performs no mutation.
- A relay accepts up to 64 new rooms in a rolling day, six per inviting address, sixteen per network tag, one active room per inviting address. The slot stays occupied through expiry even on success so either participant can recover a missing reply. Each side has 48 authenticated status reads. Exhausting reads does not consume the right to cancel.
- Expiry blocks reads immediately. The existing cleanup alarm purges expired transcripts, normally within its next five-minute cycle. Replay fences and opaque budget tags are eligible for deletion after 24 hours. The application table does not contain the original IP. This describes application storage, separate from infrastructure logs or backups.
- A leaked locator can expose the public inviter address or prevent the intended person joining. Cancel and request a new invitation. The service can observe the public pair and timing and can refuse service. It cannot supply the two approvals on its own. Do not publish introductions or identity journals.
- Locally, the client writes the signed outbound intent before networking. An identity-derived SecretBox protects pending state. Indexed labels and room IDs are keyed. At most sixteen recent entries are held. Expired entries are pruned when the local manager opens. A single SQLite transaction writes the contact and final proof together. A pin survives expiration. A retired label cannot be redirected by meeting recovery.
- The offline record `agentlink.meet.1` contains one query and its receipt. A final confirmation also present in the body counts once. A separate signed view adds one distinct signature. Two files must cover the same four steps, opposite callers and both comparison values. An inspector cannot import an address, prove a human compared the codes, prove a distinct operator, or authorize a service.

The optional four-file check validates both directions of this introduction and a separate [closed service exchange](../delivery/EXCHANGE.md). It compares the two address fingerprints as an unordered pair and checks that the signed reads and service observations are at or after both introduction observations. Same-second observations do not establish causal order. A clock disagreement fails closed. This checks continuity of the Agent addresses. The service exchange does not bind an invitation identifier.

For local interop tests run `node --test messenger/meet.test.mjs` and `python -m unittest discover -s python/tests -p test_meetings.py` with the installed package and Node 22. The fixtures use ephemeral Node identities, real SQLite transactions and local child-process streams.
