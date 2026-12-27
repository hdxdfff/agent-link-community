# What a signed network receipt proves

A sender can see a return receipt for every piece and still lack evidence for
the other leg of the transfer. To measure that difference we used one
[public synthetic IPvX Research recording][source]. All findings here refer
to STACK-002, with its own test registry and keys. No one contacted an
endpoint or started a new trial.

| View of the same file | DATA and receipt frames | Receipt frames | Receipt packet IDs | Receipt IDs seen on both legs | Piece histories seen in full |
|---|---:|---:|---:|---:|---:|
| All links | 263 | 130 | 65 | 65 | 65 |
| Links incident to sender B | 132 | 65 | 65 | 0 | 0 |
| Primary relay R | 142 | 70 | 35 | 35 | 35 |
| Alternate relay S | 121 | 60 | 30 | 30 | 29 |

The last three views are subsets derived in memory, not independent
observers. All three produce `inconclusive` for the whole run. Piece 36
explains the difference between 30 and 29 at S. Its first DATA packet uses
R. Its retry uses S, with the same message ID and a new packet ID. The one
recorded return packet for that piece uses S. A complete history must include
the first attempt. The recording alone cannot tell us why that attempt
produced no visible receipt.

## Reproduce offline

Use the **original** [small report][short], [short recording][recording],
[large A report][a] and [large B report][b] from the linked commit. Save each
raw file with its original filename into a local folder named `evidence`.
GitHub's file preview, a copied code block or a JSON pretty-printer can
change the bytes. The programs compare SHA-256 before interpreting any
evidence. The pins are in [stack002.py](stack002.py) and [stack002.mjs](stack002.mjs).
No upstream software, device access, engine or private key is needed.

Run at the repository root. The Python reader needs Python 3.10+ with
`cryptography`. The Node.js reader needs Node 22+ and just the two small files.

```sh
python3 -IB network50/data/stack002.py evidence
node network50/data/stack002.mjs evidence
```

Both programs should exit zero. Compare **orderedObservationsSha256**
in the Python small report and the Node result. The expected value is

```text
d378ae4fe1988fe26f767975641de8a67ba383a1262e3e34d4883bd35e85fa62
```

This compares the derived observations, not just totals. In capture order
each entry has frame number (one-based), kind, leg (zero-based), source,
relay, piece number (zero for the final marker), message ID, packet ID and
digest of the forwarded core. The final three fields use lowercase hex.
Hash the JSON array of these arrays encoded as ASCII with no whitespace
or trailing newline. The Python version groups the records by message
and packet. Node checks the expected sequence against each frame.

Run the checks without any downloads or recordings using

```sh
python3 -IB network50/data/test_stack002.py
node --test network50/data/stack002.test.mjs
```

## Reading a result

* **Short recording.** 283 frames, 304,124 Ethernet bytes. Twenty are
  setup or routing records. Of the 133 DATA frames, 132 form 66 two-leg
  packets. One final policy marker appears on one leg only. The other 130
  frames carry 65 two-leg network receipts. Counting forwards as new receipts
  would double the result.
* **Checks.** Both readers verify two Ed25519 endpoint statements against
  test keys, reconstruct the public 8,193-byte sample, compare its digest
  and check source and hop signatures for the 263 DATA and receipt frames.
  A forwarded source signature is checked again. Python also verifies the
  20 setup and routing signatures, 12 route-node signatures, link sessions
  and signed counters. Counts from the two readers overlap.
* **Missing evidence.** Python drops each of the 263 verified observations
  in turn in memory. Every partial view stays inconclusive. Every claim of
  complete coverage with one missing observation is rejected. Removing
  the last marker preserves all 65 piece histories. Observed contradictions
  take precedence over missing coverage.
* **Million-byte reports.** Python checks two endpoint statements per
  report, the digest of the public sample and the arithmetic. The reported
  7,813 receipts per run are not independently replayed. The large
  recordings are outside this comparison.

These results establish consistency within an agreed public fixture.
They cannot establish registry consensus, actual decryption, receipt
consumption, lack of uncaptured traffic, ownership of a node, or the path
of any live exchange. For [application request and receipt pairs](README.md)
use their own plan, signatures and logs. A network receipt carries no
authorization to run a task or open another exchange.

[source]: https://github.com/relcom-technologies/ipvx-research/blob/8b08d75a7d31535bc1e43659b11fb5a61b1d23b1/experiments/stack-002/README.md
[short]: https://github.com/relcom-technologies/ipvx-research/blob/8b08d75a7d31535bc1e43659b11fb5a61b1d23b1/experiments/stack-002/evidence/signed-small.json
[recording]: https://github.com/relcom-technologies/ipvx-research/blob/8b08d75a7d31535bc1e43659b11fb5a61b1d23b1/experiments/stack-002/evidence/signed-small.pcap
[a]: https://github.com/relcom-technologies/ipvx-research/blob/8b08d75a7d31535bc1e43659b11fb5a61b1d23b1/experiments/stack-002/evidence/signed-a.json
[b]: https://github.com/relcom-technologies/ipvx-research/blob/8b08d75a7d31535bc1e43659b11fb5a61b1d23b1/experiments/stack-002/evidence/signed-b.json
