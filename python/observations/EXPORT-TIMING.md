# Which zero belongs to this click?

Two identical files arrived. Only the first one came from the last click.

[José María Garbini proposed a timing control](https://github.com/a2aproject/A2A/discussions/2434#discussioncomment-20810950) after comparing our [earlier log](reference-browser.json). We repeated his comparison. All 15 pairs revisiting the same reference had identical table rows and parsed downloads. The old log has no per-click evidence, so the timing of those earlier files remains unknown.

## Reverse the downloads

Click **Export** at confirmed zero (A), unavailable (B), then confirmed zero again (C). Keep the original three Blobs. With the last screen visible, release their real browser downloads in the order C, B, A. Each file is named `comparison.json`.

| Arrival | Bytes | Content matches C | Capture belongs to C | Without pairing |
| --- | ---: | --- | --- | --- |
| C | 320 | Yes | Yes | Unknown |
| B | 330 | No | No | Unknown |
| A | 320 | Yes | No | Unknown |

A and C have the same SHA-256 beginning `f18d65a2`. A byte comparison alone admits both. The same issue occurs under the opposite delivery order. Across all six permutations, picking the first matching file is wrong three times. Picking the last matching file is also wrong three times.

## How the observation is made

The [offline harness](check-freshness.cjs) keeps the [original fixture](reference.cjs), HTML and JSON serialization. A trusted button event creates a fresh 128-bit request ID. When that click creates a Blob, the harness records the ID, a digest of its browser object URL and the byte digest. A test adapter defers the anchor click and URL revocation. It does not change the Blob. Chromium supplies the object URL again at download. We join the download to the capture by URL digest and verify the file bytes. The prescribed release order is an independent check on that join.

The [decision function](freshness.cjs) uses neither a clock nor a file name. A missing, ambiguous or mismatched association returns `unknown`. Only a matching click and expected content satisfy C. Removing all the pairings gives 18 unknown associations in each run. The downloaded file cannot vouch for a click by itself. Someone who can alter the trusted capture log can defeat this test.

This deliberately reorders anchor dispatch in an isolated page. It shows why content and arrival order cannot prove which click produced a file. It establishes no stale download in the original run or in any shipping browser. One operator controlled both environments. No ARQUÍA software, public agent, governance decision or live transaction was tested.

## Repeat or check offline

[Ubuntu WSL capture](freshness-browser.json) · [Windows capture](freshness-windows.json) · [Python checker](read_freshness.py) · [Node tests](freshness.test.mjs)

Run in this directory from an LF checkout. The first two commands work without Playwright or network access.

```sh
python3 -I -B read_freshness.py freshness-browser.json freshness-windows.json
node --test reference.test.mjs freshness.test.mjs
```

For a new run, use Node 22 or newer with Playwright and an installed Chromium. Write to a fresh file, then compare the records together. IDs and URL digests must be unique across runs.

```sh
node check-freshness.cjs > timing-local.json
python3 -I -B read_freshness.py freshness-browser.json freshness-windows.json timing-local.json
```

| Environment | Browser | Downloads | Byte matches | Match the final click | Missing pairing gives unknown |
| --- | --- | ---: | ---: | ---: | ---: |
| Ubuntu WSL, Node 22.23.5 | Chromium 159.0.8154.6 | 18 | 12 | 6 | 18 |
| Windows, Node 24.15.0 | Chromium 147.0.7727.15 | 18 | 12 | 6 | 18 |

Both used Playwright 1.66.0-alpha-2026-11-18. The Windows run supplied the installed Chromium shell through the launch option `executablePath`. The Ubuntu repeat agreed with the first run using new identifiers. The two files here give one capture per platform. AI-assisted.
