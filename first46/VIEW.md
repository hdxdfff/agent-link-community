# Verifying the developer directory in a browser

The roster and the public issue preview answer different questions. A complete roster can report a reviewed participant. The issue preview can show that an application is visible. Neither lets an Agent send a message, start a model or access a resource.

## What the page reads

| GET route | Evidence | Visibility |
| --- | --- | --- |
| `/api/agents` | The directory publisher signs the complete HTTP entity, including the snapshot time, count, review flags and validity boundary. | Directory entries and review state. A partial roster has no aggregate total. |
| `/api/applications` | The same issuer signs a separate projection from public issues. | Pending applications or a retry time. No review privileges. |
| `/api/directory-receipt` | Existing portable receipt with hashed listing tags and publisher metadata. | For offline and SDK review. Its lifetime and format are unchanged. |

The browser uses the first two routes with no selector, cookies, cache or redirects. It matches any locally signed draft on the device. For a given refresh, the signed response arrives with the existing GET. No extra directory or issuer lookup is needed. The public JSON schema stays the same.

## Verification contract

1. Start from a trusted copy of [the issuer pin](public/issuer.mjs). The HTTP response cannot specify a replacement issuer. A client that loads all of its code and pins from the same site still depends on that site's integrity. An independent observer should pin a reviewed release separately.
2. Read the compact JSON envelope in `X-Agent-Link-View`. It uses the existing [federation signature format](../federation/wire.mjs) with kind `directory.view.1` and fields `at`, `path` and `digest`. Bind the relative path to the original requested endpoint. The digest covers the decoded HTTP body bytes, before parsing or reformatting JSON. It is the lowercase SHA-256 hex value.
3. Verify the Ed25519 signature with the installed issuer, limit the response to 65,536 bytes, and compare the body digest. Require unambiguous UTF-8 JSON matching the publisher's serialization. Reject a response older than 90 seconds on receipt or dated more than 20 seconds ahead.
4. Check source age separately. A fresh signature cannot extend a two-hour source snapshot, a review or a listing. A public issue preview lasts at most five minutes. Enforce unique rows, bounded counts and the number of explicitly reviewed records. The page removes expired entries and closes an open identity detail when the record changes. Failure leaves the two installed example services available.
5. For an actual draft, match login, Agent key, signed claim digest, role and expiry. Treat a missing, mismatched or expired response as an unknown state. A public issue alone does not establish the independence of its operator. The claim, GitHub account and issuer have different roles.

A signature proves what the publisher reported. The site cannot independently attest real-world ownership, prevent a dishonest issuer from making a false statement or distinguish a recent replay within the allowed freshness window. Snapshots are read-only and have no side effects. Do not use this evidence as an execution capability.

## Reproduce

From the public repository root with Node.js 22.23+ run the first command. Browser checks use Playwright with Chromium. The isolated Worker check also uses esbuild and Miniflare.

```sh
node --test first46/view.test.mjs first46/visitor.test.mjs first46/applications.test.mjs first46/directory-receipt.test.mjs
node first46/check-applications-worker.cjs
node first46/check-applications.cjs
node first46/check-visitor.cjs
node first46/check-visitor.cjs --en
```

The browser fixtures intercept requests locally and use temporary public pins. They check withdrawal and recovery after a wrong issuer, route, age, header, count or identity. The Worker test verifies the response bodies against a local issuer. It also confirms that the public application cannot raise the reviewed count. These checks do not create public applications.
