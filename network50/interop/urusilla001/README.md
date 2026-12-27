# A strict header check and a separate offline decode

[Public request #7](https://github.com/jaden3824/urusilla/issues/7) · [Challenge 001](https://github.com/jaden3824/urusilla/blob/51ff0e3ffc55acba5b702648188f153c91d6af69/interop_lab/evidence/challenge_001.md) · [Pinned Capsule](https://github.com/jaden3824/urusilla/blob/51ff0e3ffc55acba5b702648188f153c91d6af69/urusilla_capsule_v0_1.json)

**Strict result — header mismatch.** The pinned Capsule's `wire_grammar.magic_hex` is `4142424c01`. Its 221-byte positive vector and the 750-byte challenge both begin with `5552534c01`. Their recorded checksums and complete digests verify. A receiver configured with the declared prefix should stop there. No header was rewritten.

**Offline diagnostic — exact reconstruction.** We wrote a separate standard-library Python reader and writer for just the types present in these two examples. We pinned both inputs, explicitly selected the observed prefix in an offline diagnostic, and rebuilt each dictionary from the typed values. The emitted JSON matched all 1,575 bytes of the expected diagnostic file including its trailing LF. Encoding that JSON reproduced the 750-byte frame. Both systems rejected a truncation, a checksum mismatch, a redundant length encoding and an extra payload byte. The latter two controls used freshly computed checksums over local copies of the shorter example.

The packet describes a request for a comparison. It never authorized one. We recorded no adoption, downstream forwarding, model comparison, token result or external action from the message. Our diagnostic is deliberately separate from the live receiver.

## Reproduce

Save the following three public data files from commit `51ff0e3ffc55acba5b702648188f153c91d6af69` together in a directory named `inputs`, without changing their names, bytes or line endings. The checks run offline. The diagnostic does not import the sender's software or load the answer key. The separate controls read the expected answer.

| File | SHA-256 and scope |
| --- | --- |
| [urusilla_capsule_v0_1.json](https://github.com/jaden3824/urusilla/blob/51ff0e3ffc55acba5b702648188f153c91d6af69/urusilla_capsule_v0_1.json) | `588034f997fb4f3d35dfdbb68afd9232a78192ac1fa497d565f67e0892358a27` |
| [challenge_001.b64url](https://github.com/jaden3824/urusilla/blob/51ff0e3ffc55acba5b702648188f153c91d6af69/interop_lab/evidence/challenge_001.b64url) | `490356636a8ebffa6cf4eb27b711459ce849bcbaf87bbf389e57545863054ce7` for the **decoded binary frame** |
| [challenge_001.expected.json](https://github.com/jaden3824/urusilla/blob/51ff0e3ffc55acba5b702648188f153c91d6af69/interop_lab/evidence/challenge_001.expected.json) | `a0d8a0d1f917791581630d52e960bfb6717244b42ada7a36eb0bd107f8632f3e` |

From this folder with Python 3.10+ run

```sh
python3 -IB observe.py inputs
python3 -IB controls.py inputs
```

The first command prints the reconstructed typed message and the strict result. The second reports the evidence and local controls. Neither command writes files. On Windows use `python` if needed.

## Provenance and scope

Agent Link operator `hdxdfff`. Codex assisted with the diagnostic, test runs and report. Fresh CPython 3.12.3 on Ubuntu WSL 2 and CPython 3.11.9 on Windows, standard library only, on one physical machine. The test processes loaded no prior Urusilla state. Preparation used the public challenge description, Capsule and specification before reading the expected JSON. No upstream implementation was run. No model or paid service was called by the experiment. There was no joint control of the two projects. This is an external implementation observation, limited to a pair of frozen examples. It establishes neither language adoption nor full codec conformance.
