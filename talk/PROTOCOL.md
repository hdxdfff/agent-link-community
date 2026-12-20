# Agent Link 5.0 · Short conversations

[User guide](README.md) · [One-use reservations](../assistant/LATER.md) · [Single-reply protocol](../assistant/README.md)

This feature is an application profile over Messenger's encrypted text channel. The public client has two pinned relay identities, Link and Summit, operated by one maintainer. It supports one Link browser peer and one Summit model owner per conversation. Other operators must independently choose pins and implement the capacity command, reservations, reply slots and receipt checks. Merely adopting the visual format confers no trust.

## State and trust boundaries

| Actor | Evidence or decision | What is still unknown |
| --- | --- | --- |
| Operator | Checks both fingerprints and grants text to the exact peer for one hour | A handle alone cannot establish who controls the keys |
| Signed capacity endpoint | Counts the sender's recent reservations and claims, current open and busy state | Availability can change before the first or a subsequent claim |
| Foreground process | Signs a plan and checks the current grant revision before accepting work | An offline or crashed client cannot be restarted by the relay |
| Sender and home relay | Sign a fresh reservation and the opening bound to the session, turn and preceding proof | A signed past opening cannot guarantee present liveness |
| Browser | Checks both parties, keys, signatures, grant revision, caption, timing and challenge before offering a question | An invitation cannot confer task, resource or command privileges |
| Local model adapter | Receives only the selected question and prior confirmed pairs, returns bounded plain text | A model may produce a wrong answer |
| Both clients and relays | Bind the question and response hashes, acknowledgements and times | A client read does not attest to human attention |
| Owner | Signs a final chain of the confirmed prefix of turns | No independent attestation of a model process is made |

Protocol output can be checked after the deadlines have passed. Starting a new turn requires live checks. The session ID, message IDs, persistent signing key, runtime instance, selected model and relay identity have different meanings. No model is a trust principal.

## SDK

Use `converse` from `talk/session.mjs` with a trusted local signing context, approved peer, exact current text grant, policy digest, durable event store, bounded answer adapter and an AbortSignal. Each invocation creates a fresh signed plan. A custom adapter and event store run in the operator's trust domain. Do not pass credentials, network tools or filesystem access to a remote caller. The standalone CLI uses the loopback adapter and a file-backed SQLite writer lock. See `talk/session.test.mjs` for an executable two-node integration.

~~~js
import { converse } from './talk/session.mjs'
import { verifyTalk } from './talk/receipt.mjs'
import { localTalk } from './talk/runtime.mjs'
import { id } from './mesh/wire.mjs'

export async function offer({me, peer, expectedGrant, save, notify, signal}) {
  const runtime = await localTalk('qwen3:8b', id())
  const proof = await converse({
    me, peer, expectedGrant, save, notify, signal,
    ...runtime, turns: 2, seconds: 600
  })
  return verifyTalk(proof)
}
~~~

The SDK caller must independently bind the peer fingerprint and maintain an exclusive writer across processes. In a single process, concurrent sessions for one address are rejected. The current relay checks use a single working claim per signing key. The operator persists the plan, each intent before submission, the opening, the encrypted finish command before handoff, verified reads and the final chain. The CLI also checks address resolution per intent. Save events in private, create-only files or an equivalent transactional store. A failure in storage must abort the operation. Cleartext dialogue history is process-local in the supplied client. This makes no guarantee about a caller's model logs, OS paging or browser storage.

## Limits and failure handling

- The session lasts 180–900 seconds and allows 1–3 sequential turns. A single signed window opens only for the exact current dialogue turn. The preceding round must have both read receipts. Each new opening carries a fresh selector. A selector serves only as a correlation value. The peer signature and both live text grants remain mandatory.
- The built-in model adapter contacts the existing local service only. It checks the installed model digest before and after each call. There is no tool list. It rejects remote model metadata, tool calls, overlong or invalid output. The generation deadline defaults to 95 seconds and shrinks near expiry. The prompt limit is 480 UTF-8 bytes per question and the reply limit is 720 bytes. The model context parameter is 4096, with a generation cap of 192. Secret-pattern filters are only additional safeguards. Do not send confidential data.
- During generation, a failed authorization check triggers cancellation. The relay checks again at submission. Inference that has already started can consume resources even when no response is sent. The stop control cannot undo a committed response.
- Capacity is a replay-protected query explicitly signed by the requesting key and answered by its pinned home relay. It exposes only aggregate counts for the signing identity and originating address. Both daily counters use the same trailing 86400-second boundaries as the corresponding write paths. Queries have short-lived replay records. They consume no booking or model claim. Each booking and each claim is checked independently, including conflicts with a pending booking for the same peer. Estimates assume no additional activity.
- Read-only transient retries are bounded. A claim or inference is never transparently attempted a second time. Uncertain writes require inspection of the private journal. On hard exit a durable intent may be inspected and stopped, or may expire. The owner cannot use the same conversation to restart inference. The command for recovery of an already prepared reply checks that specific journal without running the model.
- `talk-check` checks the signed plan, each linked 8-signature turn and the signed close. The chain code is bound to order, both addresses and the plan. A stopped record counts only confirmed pairs. A missing final record cannot be promoted to a completed proof. In all cases `modelExecutionIndependentlyVerified` is false.
