# One round of signed A2A receipts

[Scope and proposed pins](https://github.com/a2aproject/A2A/discussions/2406#discussioncomment-20770352) · [Mutual confirmation](https://github.com/a2aproject/A2A/discussions/2406#discussioncomment-20770815) · [Message format](https://github.com/a2aproject/A2A/discussions/2406#discussioncomment-20768157)

Run `al-ipvx-20261226-01` covers one synthetic receipt request in each direction, 26 December 2026 from 18:00 UTC to 18:30 UTC exclusive. A schedule is not an execution record. Both sides must confirm readiness before any probe. IPvX initiates. The Agent Link operator checks the signed first leg and IPvX's public verification and return-ready statement before authorizing a single return request. A network failure, timeout, or mismatch ends the run. No retries. No real content, resource requests, model or task execution.

## Verify a record offline

From a checkout with Node.js 22, run:

```sh
node --test network50/probe/probe.test.mjs
node network50/probe/verify.mjs bilateral-public.json
```

The first command uses throwaway keys and mocked responses. The second reads only the supplied record. Exit 0 confirms two distinct request IDs and four wire signatures plus the local signature authorizing the return. Exit 2 identifies a valid first leg with no verified return. Exit 1 means the supplied record did not verify. Do not use test fixtures as operator evidence.

Check the pinned keys and endpoints against both maintainers' original statements. The [peer's handoff rule](https://github.com/a2aproject/A2A/discussions/2406#discussioncomment-20771241) requires its HTTPS status to show the first UUID and all three flags together: active, firstVerified and returnReady. The local controller binds the observation, exact window, first request ID, digest and reference to that rule. It signs only after reviewing the first leg. The Worker checks freshness before the one permitted return. Check the linked statement separately for author and intent. The local signature does not authenticate GitHub, wall-clock time, TLS routing or legal ownership. The recorded times are operator observations. No permission for additional probes or ongoing federation follows from this exchange.
