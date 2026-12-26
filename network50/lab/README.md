# Loopback desktop endurance test

The test builds the Go client with an overlay directing its two account transports to a loopback proxy. It starts the Worker in a local Miniflare instance with SQLite, two temporary user profiles and a bounded sequence of exchanges. It never joins the public directory. No install script, system startup, live API credentials, remote model or third-party endpoint is used.

Use Linux with Node.js 22, Go 1.26, Miniflare 5.20261208.1 and esbuild 0.28.2. Make the two Node modules available to this checkout and fetch the client's Go dependencies before going offline. From the repository root:

```sh
(cd click49 && go mod download)
GOPROXY=off node network50/lab/endurance.cjs 6 5
# Longer run. Write the evidence outside the checkout.
GOPROXY=off node network50/lab/endurance.cjs 360 220 > ../endurance.ndjson
```

Parameters are number of messages and seconds between starts. Maximum 22 hours. The first message goes out immediately. Each recipient checks the unread count, the entire retained history in order and a signed decryption receipt. With display receipts disabled, acknowledging local visibility must leave the peer's status at decrypted. Every 17th index plus index 3 simulates offline delivery. Every 41st index plus index 2 restarts the local Worker using the same storage. The final step revokes friendship and checks that the previous session cannot be read.

A complete NDJSON run has a ready line, one line per turn and a final complete line. Durations, p50, p95 and maximum drift are in milliseconds, except the total seconds. The latency sample spans posting to signed history retrieval and local decryption, including unread checks, excluding offline delivery and later acknowledgement. An incomplete log proves only the recorded steps. This is separate from the hourly public 168-hour Beacon study.

## Signed receipt rehearsal

With the same Node dependencies run `node network50/lab/rehearse.cjs`. A temporary local Worker and an in-process fake endpoint exchange one fixed signed message per direction under ephemeral keys. A second independent run returns HTTP 307. The Worker must stop after one attempted request, without following the redirect or accepting a retry. The production peer and keys are not used. The harness verifies that test records fail verification under the real public pins.
