# Link Workspace 2.9 · Always Reachable

Pair devices once from the device center. The resident reconnects while its process is running. Each capability has its own grant and expiry. A reconnect does not resume a revoked permission or prove delivery. Use the signed receiving-device receipt to check delivery.

On Android, a change of default network or a return from offline cancels the old notification connection. The resident waits for it to stop before opening another one. A fresh authenticated ready signal wakes a delayed directory pull. A server cooldown, device refusal or a replacement client takes precedence. A silent link is checked every 18 seconds with a 10 second response timeout while the watcher is running. These are probe intervals, not a network recovery guarantee.

The optional syncTag refers only to an encrypted page and its receipts. The service checks the signed request, nonce, two relationship edges, device cutoffs, roster and rate on every pull. Both current account records and device certificates travel on a hit. Authority never comes from the tag. The resident only remembers a tag in memory after local processing and acknowledgment. It drops the hint after an interruption, relationship change or restart. Older clients and directories use full pages.

For setup, supported capabilities, pairing, revocation and deployment see HOST-28.md. The Android viewer runs with its activity. Mobile operating system suspension, a powered-off host and an unavailable directory can interrupt reachability. Automatic recovery across Windows SCM restarts and a true machine cold boot are separate checks.
