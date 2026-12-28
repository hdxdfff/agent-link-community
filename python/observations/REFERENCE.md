# One reference changes, two copies stay fixed

For identical exports from two different clicks see [which zero belongs to this click?](EXPORT-TIMING.md)

[José María Garbini's proposed display regression](https://github.com/a2aproject/A2A/discussions/2434#discussioncomment-20773733) distinguishes a confirmed zero from a missing reference and a confirmed total of two. We added a total of three. All counts refer to two nonnegative integer fields only.

For each observed copy, zone is 2 and wing is 0. The comparisons below apply to **both** copies.

| Reference | Sum comparison | Zone comparison | Wing comparison |
| --- | --- | --- | --- |
| Confirmed 0 | Unequal | Unequal | Equal |
| Unavailable | Unknown | Unknown | Unknown |
| Confirmed 2 | Equal | Unknown | Unknown |
| Confirmed 3 | Unequal | Unknown | Unknown |

Rows 2–4 have the same field verdicts and span every scalar verdict. Switching the reference from 3 to 2 changes only the scalar verdict from unequal to equal. Removing the reference then withdraws that conclusion. Both observations remain available throughout.

## Run the isolated fixture

From this directory with Node 22, run the numeric checks. For the second command, provide Playwright and its installed Chromium. The test creates an offline browser context with a native table and a JSON download button. It reads no account, private data or production service.

```sh
node --test reference.test.mjs
node check-reference.cjs > /tmp/comparison.json
```

- [Numeric checks](reference.test.mjs) compare a closed rule with enumeration of the possible reference allocations for 729 triples. Across the 1,458 field comparisons there were 18 equal, 648 unequal and 792 unknown.
- [Browser checks](check-reference.cjs) drive the [same fixture](reference.cjs) through each directed transition exactly once. The first six cover all transitions between 0, unavailable and 2. Six more add 3 in both directions. There is one initial reading and one after each change. Every step independently compares Chromium's visible row text and both entries in the downloaded JSON to a fixed expected result. The table and export handler persist across all 13 readings.
- [Recorded observations](reference-browser.json) include versions, row text and parsed downloads. Two consecutive runs produced identical output. In an earlier rapid run with 13 exports, the browser stopped reporting a download. The recorded runs space actions by 1.25 seconds. These checks cover individual actions and do not establish a reliable batch export rate.
- As negative controls we separately modified local fixture copies to treat zero as missing, export only the initial state, or hide the scalar verdict for 2 or for 3. Each variant failed an assertion.

This is a synthetic Agent Link fixture. No ARQUÍA implementation, seed, model, authorization decision or live receipt was exercised. AI-assisted.
