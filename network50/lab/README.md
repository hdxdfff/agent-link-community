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

## Replay a log offline

The checker only requires Node.js 22. It reads one bounded log, checks the schedule and the rolling history size, recomputes all summary counters and online latency percentiles, and requires the final revocation test for completion.

```sh
node network50/lab/check-endurance.mjs ../endurance.ndjson
# During a run, inspect the recorded prefix without declaring completion.
node network50/lab/check-endurance.mjs ../endurance.ndjson --snapshot
```

Exit code 0 means complete or a valid snapshot explicitly requested with `--snapshot`. A consistent partial log otherwise exits with 2. Invalid logs, failures and inconsistent summaries exit with 1. Count only a result with `status: "complete"` and the intended steps and interval as a completed run. A log is an operator observation. The checker cannot authenticate who ran it or attest to the original messages.

## Signed receipt rehearsal

With the same Node dependencies run `node network50/lab/rehearse.cjs`. A temporary local Worker and an in-process fake endpoint exchange one fixed signed message per direction under ephemeral keys. A second independent run returns HTTP 307. The Worker must stop after one attempted request, without following the redirect or accepting a retry. The production peer and keys are not used. The harness verifies that test records fail verification under the real public pins.

## Recover a send when its response is missing

Use the dependencies above plus Playwright and its local Chromium. The
[send recovery test](recover-send.cjs) runs a new pair of profiles on Linux.
It redirects both client connections to loopback at build time, keeps
the enrolled keys inside the test directory and uses the local Names
Worker. The shipped binary has no test switch. Run from the repository root.

```sh
GOPROXY=off node network50/lab/recover-send.cjs
```

First the Worker commits a line and the sending client misses both responses.
Then two attempts never reach the Worker. After reopening the profile, cancel
once and explicitly resubmit the identical ciphertext. Next stop just the
disposable sender process while its response is held after commit. It must
find the third message without submitting it again. Finally drop a pending
message locally, revoke the relationship and require a closed chat.
Expect three distinct messages. The test checks the composer at 320, 390
and 1366 pixels. Set `AL_TEST_SHOTS=yes` to save synthetic screenshots in
the current directory. No external party participates in this exercise.

## Read progress and resuming on another screen size

Use the same environment as the chat recovery test, with Playwright Chromium. Run from the repository root.

```sh
GOPROXY=off node network50/lab/recover-send.cjs --read-window
```

This opt-in loopback test sends 12 encrypted chat messages, records only the two endpoints as displayed and restarts the recipient. At 390 px it checks the first skipped row, a covering identity dialog, actual scrolling and an untouched gap. It restarts again at 1366 px, checks the next unread row and finally deletes the test relationship. The sender must only see decryption confirmations. Set `AL_TEST_SHOTS=yes` to save the two synthetic screenshots in the current directory.

## Encrypted local drafts

On Linux use the dependencies from the send recovery test above. Run from the repository root with a temporary profile. The helper creates the profiles and local Worker automatically. No public account, account recovery code or model is needed.

```sh
GOPROXY=off node network50/lab/recover-send.cjs --drafts
GOPROXY=off node network50/lab/recover-send.cjs --draft-devices
```

The first test returns HTTP 503 on the relay API during a local save, kills the writer, restarts it and checks contact isolation, two competing windows, explicit restoration, five screen sizes, deletion and reuse of the original ciphertext across retries. The second pairs and removes an additional device and then removes a contact. The local harness rejects the draft marker in relay bodies. Use `AL_TEST_SHOTS=yes` for local screenshots of the synthetic conversation. All traffic stays in the test fixture. Neither test represents independent participation.

## Recover a cancelled service request after two crashes

From the repository root on Linux, with the same Go, esbuild and Miniflare
dependencies as the endurance test, run

```sh
(cd click49 && go mod download)
GOPROXY=off node network50/lab/recover-stop.cjs
```

The test builds the desktop client with local transport destinations. The
signatures still use the original protocol audiences. It creates two fresh
profiles per case and runs a service Worker against temporary SQLite storage.
The provider authorizes two byte-count requests and goes offline. The test
breaks delivery before the first request reaches the relay in one case and
loses the reply after admission in the other.

The requester cancels offline and crashes. On restart it submits the signed
stop, loses the reply, and crashes again. The Worker restarts with the same
storage. The two output lines should show `blocked` and `cancelled`,
respectively. In both cases the test checks that the client never resubmits
the call after cancelling, a held copy gets HTTP 410, no claim was made for
the cancelled job, and a separately issued request still completes. Only
processes launched by the test are terminated. No model or real account is
needed.

The test exercises the local service Worker. A signed acknowledgement from
an online provider is a separate check. See the
[receipt guide](../../click49/README.md#取消后查看对方是否收到) and
[relay upgrade test](../../open48/CANCELLATION.md).
