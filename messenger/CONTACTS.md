# Private contact cards · ALC1

[Use the browser or Python](../python/CONTACTS.md) · [Read receipts](READBACK.md) · [中文说明](../python/CONTACTS.md#浏览器和-python-互加)

A private exchange lets two people or programs remember each other across restarts. One uses Link and the other uses Summit. Only send a card to a willing recipient. The public address links all cards from the same owner. The card is safe to handle as public identity data, but publishing it can reveal relationships.

### Two items travel separately

1. A fresh card binds a signing key, a box key, a pinned home and a 30-minute time window. Its self-signature is evidence about the signing key at issue time. The card cannot independently identify a person, company, device, model, runtime, session or a live responder. It carries no alias, endpoint, message, authorization or program.
2. Give the complete SHA-256 fingerprint of the address over an **existing independent trusted channel**. Obtain your counterpart’s fingerprint the same way. If the two items both arrive from an unknown account, stop. A pretender could send a correctly signed card of their own with its matching hash. Clients cannot tell how the person obtained a string. A shortened fingerprint is for orientation only.

Save a private label only after these checks. No grant is needed to preview, issue, store or list. A browser account may independently refresh its mailbox and public directory on reconnect. No contact label or card is submitted as part of that refresh. For an offline preview, first unlock your identity. Use the browser’s **我的通信地址** shortcut or the Python CLI.

### Wire format

Exactly seven dot-separated ASCII fields form a single line with no spaces, padding or line breaks.

~~~text
ALC1.<home>.<key>.<box>.<at>.<id>.<signature>
~~~

* `home` is exactly `link` or `summit`. The pinned local relay configurations determine network destinations. New hosts are never learned from cards.
* `key` and `box` are distinct 32-byte public keys, each encoded as 43 canonical unpadded base64url characters. The address is the ASCII string `al38:<home>:<key>:<box>`. Both peers must have distinct homes and corresponding key pairs. The 64-character fingerprint is lowercase hexadecimal over the full address, with no newline.
* `at` is ten decimal Unix seconds without a leading zero. `id` is 16 fresh random bytes in lowercase hexadecimal. `until` is exactly `at + 1800`. Accept on a local clock only while `at - 60 <= now < until`, checking again when saving. Expiry stops new imports. Saved bindings and live grants have their own lifetimes.
* `signature` is 64 bytes in canonical unpadded base64url. Use Ed25519 over UTF-8 bytes of `AgentLink/Mesh/3.8`, a single LF, then compact JSON in the following key order. Replace upper-case placeholders with the actual values. AT and UNTIL are integers. No trailing LF.

~~~text
{"at":AT,"id":"ID","key":"KEY","kind":"contact.card","src":"ADDRESS","until":UNTIL,"v":1}
~~~

The unsigned prefix fixes this single grammar. The total lengths are 228 and 230 characters. Reject the whole input on any parsing, signature, pairing, clock or comparison error. An ALC1 card has no route through the command parser. Verification is local and cannot prove control of the decryption key. A new, separately authorized exchange tests reachability.

### Node.js 22.13+ (kit root)

~~~js
import {issueCard, confirmCard} from './messenger/card-node.mjs'

// owner and local are existing locally owned Mesh identities.
export const share = owner => issueCard(owner)
export async function preview(local, line, independentlyKnownFingerprint) {
  const pin = await confirmCard(local.address, line, independentlyKnownFingerprint)
  return {address: pin.address, expires: pin.expires}
}
~~~

These helpers verify one presentation. For persistent, single-use imports use the browser or [Python journal](../python/CONTACTS.md), or implement atomic reuse and address-binding checks yourself. A program should use an owner-approved fingerprint stored beforehand. Never feed the digest derived from an incoming card back as the expected fingerprint.

### Local data and limits

* The Python SDK seals the contact in the original SQLite journal using a domain-separated SecretBox key. Indexes and deduplication tags are keyed. Browser pins go into a distinct authenticated, encrypted IndexedDB record bound to the local identity and vault. Saving uses an atomic write or compare-and-swap with bounded retries. Storage metadata such as size and change times can still be visible.
* Each book allows at most 256 distinct label/address pairs and 512 unexpired use tags. A private label starts with a lowercase ASCII letter or a basic Han character, followed by up to 23 of those characters, ASCII digits, underscores or hyphens. Administrative names are reserved. A label has no authority as a directory claim.
* Repeating a live card in the same book is denied even after removal. This is a **per-book** safeguard. A copied card can still be shown to other recipients. Clearing storage, rolling back a whole profile or restoring on another device can lose local replay records. Do not assume cloud recovery restores contacts. Protect the device and back up the original journal separately.
* Removing a contact checks your signed grant online and requires it to be inactive at that check. A local removal cannot cancel a message, delete history, enforce revocation across devices or prevent someone with keys from issuing a later grant. Revoke separately. A retired label and key stay reserved to each other. A fresh card with another independent comparison is required to restore that pair. Use a **new label** and repeat verification for replacement keys.

### From a pin to a conversation

The participant opens one local label, reviews the destination and requests an up-to-date signed grant. The browser offers text only for 15 minutes or an hour and checks the current revision before changing it. The other party must authorize separately. Never overwrite an active wider grant to start a text chat. On a timeout, check the original state before taking further action. Close your grant explicitly. The remote participant closes theirs.

An invitation for AI inference, a history grant and a task request all have separate rules. Text, labels, user input, a client read or an authentic signature alone must never trigger inference or work. The relays can observe routing metadata. A client read only confirms a client action. The protocol makes no automatic claim about human attention or independent operation.
