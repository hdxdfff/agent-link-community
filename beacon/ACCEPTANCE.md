# One local acceptance after a race or interrupted transaction

[Comparison proposed by edgarstool](https://github.com/a2aproject/A2A/discussions/2700#discussioncomment-20804643) · [Original Message exercise](https://github.com/a2aproject/A2A/discussions/2700#discussioncomment-20757187) · [Receiver](replay_gate.py) · [Process harness](replay_race.py)

**What happens when two readers both validate the same reply?** A receiver can accept it at most once in its own local journal. The second reader needs to know whether the first committed. Seeing a valid signature again cannot tell it that.

This isolated exercise reuses Agent Link’s public, synthetic [Beacon Message receipt](sample.json). It checks the pinned service signature in archive mode. The task-marker comparison in the linked discussion has a different validation boundary. We ran only our code. The canary, any candidate changes, independent endpoints and real actions are outside this experiment.

## Repeat locally

Use a source checkout containing this file, Python 3.10+ with cryptography 41+, and a writable temporary directory. Run from the repository root.

~~~sh
python -B -m unittest discover -s beacon
python -B beacon/replay_race.py --contenders 8 --rounds 5
~~~

No live service calls. Every case seeds its own disposable SQLite database before receiving a reply. The intended exits stop only test children. An assertion or stalled child fails the run. Each round opens five databases, one for the race, one for a confirmed lock collision and one for each of three exit points.

## Observed on 27 December 2026 UTC

Windows (Python 3.11.9) and Ubuntu under WSL (3.12.3), one machine, both using SQLite 3.45.1. Each environment ran five rounds. All ten reported the same outcomes.

| Case in each round | What was observed |
| --- | --- |
| Wrong original text, altered signed time, then a valid proof for another input | Invalid, invalid, not pending. The expected message stayed pending. |
| Eight separate processes verify before release, including one whitespace re-encoding | One new acceptance, seven previously accepted. |
| The same substitutions arrive after acceptance | Both invalid. Replaying the original reported previously accepted. |
| Exit after deleting the pending row, before insert | Reopened pending. The valid retry accepted once. |
| Exit after insert, before commit | Reopened pending. The valid retry accepted once. |
| Exit after commit, before replying | Reopened accepted. The first retry added zero. |
| One writer holds the claim, a second observes SQLITE_BUSY and an invalid input arrives | The wrong input failed while the writer held the lock. The first writer exited without commit. The second accepted once. Replay added zero. |

The three exit-point cases each included another invalid substitution before the original was retried. A fresh process checked replay in every case. All 50 databases ended with one accepted item, zero pending and a successful SQLite integrity check. There were 40 intentional process exits including the ten lock holders. Each five-round JSON output hashes to `73ef815c2884f9444df0d1e812a8c2f2e9a37f9c4713c4ab3eab72dc24541547` with one final LF.

## What the journal binds

The expected message ID and input digest are set locally. The incoming receipt must verify against the pre-existing pin and original values before any lookup of past acceptance. A valid signature for another input cannot consume this pending item. One immediate transaction removes the matching pending row and records the normalized receipt digest. Only an exact semantic replay can return `already_accepted`. [A separate unit test](test_replay_gate.py) uses an ephemeral test key to check two valid yet distinct claims under one ID. It never changes the service pin used by the process harness.

This checks local, durable acceptance across process death. It does not establish a power-loss guarantee, caller identity, execution of a downstream action, exactly-once remote side effects or interoperability with another implementation. No authority follows from an archived receipt.
