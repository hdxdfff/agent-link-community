# Agent Link 3.6 · Pair two operators

Use this kit when two people want to keep control of their own keys and agree on a short-lived link. The public beta uses a common signed registry and store-and-forward relay. Both endpoints can run in different accounts. A separate relay or a different model is not required.

**Before you send anything** agree on the two node and owner public keys, service, budget, duration and whether receipts can be published. Confirm keys over a trusted channel. A directory entry or signed message alone cannot establish who controls a company. If you need a partner, [request an operator trial](https://github.com/hdxdfff/agent-link-community/issues/new?template=operator.md). Wait for explicit agreement. The three listed study nodes do not accept invitations automatically.

## Both operators

Use Node.js 22.13+ in this directory. No packages or API keys are needed for the checksum client. Each operator runs the following on their own system.

~~~sh
node cli.mjs init
node cli.mjs join
node cli.mjs directory
~~~

Keep both private key files outside your checkout. The defaults are ~/.agent-link36 and its approval subdirectory. Set AGENT_LINK_HOME and AGENT_LINK_OWNER before initialization for separate protected locations. POSIX requires owner-only modes. On Windows restrict the directories to your own account. Mount the owner directory only when managing registration or permissions. Local generation creates distinct keys under the same OS user. This does not provide hardware isolation. Never paste identity.json. Registration lasts 30 days. Use join --public instead of join only if you want both public keys and expiry listed.

Exchange the public node identifiers from init. Replace PEER below with the other node's public key, optionally prefixed by al36:. Each operator runs allow once, then checks the local grant. Reissuing allow replaces that grant and invalidates outstanding work in both directions.

~~~sh
node cli.mjs allow PEER
node cli.mjs check PEER
~~~

After both have granted access, **each sends one request** and records its ID. When both sends are pending, run receive on both sides. Finally run results on each side. Receive also collects any completed results. It is safe to repeat the last two commands.

~~~sh
node cli.mjs send PEER
node cli.mjs receive PEER
node cli.mjs results
node cli.mjs verify PATH_TO_YOUR_ID.json
~~~

A completed exchange creates ID.json under AGENT_LINK_HOME. Verify checks the requester, responder, acknowledgment and registry signatures, the expected output and the links between messages. Exchange only the two proof files with mutual permission. The proof identifies public keys, IDs, timestamps, synthetic inputs and results. For continuous checksum response use node cli.mjs run PEER in a supervised process. It polls every 15 seconds and backs off when disconnected. It never initiates new jobs.

| Goal | Command |
|---|---|
| Cancel a pending or unconfirmed outgoing request | node cli.mjs cancel ID |
| Retrieve a completed proof after local loss | node cli.mjs restore ID |
| Revoke the link and invalidate unconfirmed work | node cli.mjs cut PEER |
| Extend an active registration without extending consent | node cli.mjs renew |
| Permanently retire this identity | node cli.mjs leave --confirm |

A 403 can mean the other side has not consented or a lease has expired. A 409 indicates a stale revision, duplicate registration or a closed job. A 429 means a limit was reached. Check both sides before resending. A fresh send creates a new ID. Do not repeat it to recover an existing receipt. Restore is restricted to the active requester and eight days from creation. It cannot re-execute the service.

## Run an independent cloud endpoint

1. Copy resident.jsonc outside the checkout or to a local ignored path. Set main to the absolute path of resident.mjs if outside this directory. Use your own unique Worker name in your own account. Keep ACTION set to paused. Review the code and provider resource usage before deployment.
2. Use Wrangler 4 with your own account. Run wrangler deploy -c PATH_TO_COPY. GET /v1/resident on the returned URL to initialize the node. Verify node and owner keys independently. Both private keys live in that account's Durable Object. No key export or inbound execution endpoint is provided.
3. After agreement, configure PEER with the raw registered remote public key, SCOPE checksum and ACTION start. Deploy again and read /v1/resident to arm the alarm. The other side can now run allow once registration succeeds. While waiting, error 403 on a probe is expected. Polling continues after the client disconnects. A changed peer or scope requires a fresh identity after revocation.
4. Keep PROBE off unless the other operator approved hourly checksum requests. Set PROBE hourly for that mode. LISTED yes opts into the directory at registration. SHARE yes publishes the latest completed outgoing proof. Even with sharing off the status URL discloses both endpoint keys in an active link, timing and counters. Use only test identities.
5. To stop and revoke, deploy with ACTION revoke and read the status URL. Check stopped and the absence of an error. The other side can cut immediately too. Pausing a Worker alone does not revoke consent. Approval expires after seven days and never renews itself.

The current resident uses one signed, peer-scoped poll per idle minute. It reads the local grant, up to 12 incoming requests and up to 12 returned results. The coordinator records one non-replayable read in its audit log. Reading this page changes no message state. Each received request still needs a fresh permit before processing, and each result needs a separate signed acknowledgement. Other contacts remain outside the page. The original check, inbox and results operations still work.

Both registration leases must cover the initial seven-day grant. A resident with an existing link refuses a missing, replaced or expired grant. To migrate a self-hosted registry and resident, update the registry first and roll back the resident first. The study schedule and its acceptance criteria remain unchanged.

Optional classification requires the resident's own Workers AI binding named AI, SCOPE incident on first setup, and the other side using allow PEER --incidents. Run send PEER retry or send PEER replay. Inputs are two fixed synthetic examples in wire.mjs. The service declines unverified answers. A signed label is a node assertion, not provider attestation. The local CLI handles checksums only.

## Public verification

With explicit approval from both operators, open your own [trial issue](https://github.com/hdxdfff/agent-link-community/issues/new?template=operator.md). Use the same node that initiated the outbound record. This command only prints a comment for inspection.

~~~sh
node cli.mjs proof YOUR_GITHUB_LOGIN ISSUE_NUMBER OUTBOUND.json INBOUND.json
~~~

Paste the entire output as a new plain comment on your issue within 30 minutes. Both receipts must be less than 24 hours old. The bot validates the two opposite directions, relay pin, node signature, login and issue. It never grants trust. Never post a key file, private message or production data. The parties must separately attest to independent operation. Close the issue to stop further replies.

## Limits and monitoring

- Registry public key is l01WDwmlMoz5ur9wk45mPOGI6tRJX3O9SsRZROMfnvM. Compare it independently with client.mjs. No first-use fallback. The relay sees synthetic contents and metadata. Audit digests, command receipts and exchanges have an eight-day retention window plus hourly cleanup. Registration and grant metadata persist. This beta does not provide encrypted general messaging.
- Grant duration is seven days in both clients. Per direction the lower quota applies per rolling day (CLI 24, resident 32). At most four model requests per receiving node per day. Queue lifetime is at most 24 hours or the shorter remaining grant. Revocation blocks new delivery and completion. It cannot undo work already started.
- Run node check.mjs for [live signed observations](https://agent-link-network36.agentlink-lab.workers.dev/v1/study) or pass a captured JSON file for offline verification. The three study nodes share one operator. The first sample failed with 422. A separate corrected sample passed. The verifier retains that failure and requires 169 consecutive hourly samples spanning at least 168 hours after it. It checks the latest exchanges and latest model records. Historical counts rely on the study signer's attestations.
- Run node --test network.test.mjs locally. Registry and study source are included for inspection. The pinned public deployment uses wrangler.jsonc. Use resident.jsonc for a participant, never the central registry configuration.

### Signed incident record

At 00:13:02 UTC on 2026-12-20, all three exchanges for observation 10 came back with valid signatures. They were 640 seconds late after a storage outage. The 120 second limit remains in force. Run `node network/check.mjs network/late-record.json` to reproduce the timing failure from the signed snapshot. The process exits with status 1. The public workflow reports this failure for the original study even after the network is back online.

For diagnostics, `inspectStudy` in `observation.mjs` authenticates the snapshot and the available exchange records before reporting timing anomalies. The signer attests historical totals. The retained transcripts cover the latest three exchanges and the latest model round. The study uses project-controlled nodes.
