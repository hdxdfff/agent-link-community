# Offline comparison profile for OperatorAppointment/1

The input is one separately trusted, lowercase 64-hex agreement code and either a visitor record alone, a visitor record plus the host closure, a completed host record (optionally with the visitor closure), or a dual-completion receipt. The output describes signed history only. Never let a view of history grant authority to execute work.

## Encoding

* Use at most 32,768 bytes per regular file. The profile is ASCII JSON. Object member order in the files can vary. Every name appears exactly once. Ignore only JSON whitespace outside strings. Require the minimal JSON spelling of each string and integer. No alternative escapes, floats, negative zero, BOM, null records or unknown fields.
* A signed envelope has exactly `p` and `sig`. Every payload `p` has `key` and `kind` plus exactly the fields listed below. Values are strings or safe signed integers in [−(2⁵³−1), 2⁵³−1]. Times are positive integer UTC seconds. Use numeric comparisons without coercion.
* `J(x)` is compact JSON, sorting object names by ASCII byte value and preserving array order. `H(s)` is the lowercase hex SHA-256 of the ASCII bytes of s. The signature input is the literal `AgentLink/Mesh/3.8`, one byte 0A, then `J(p)`, with no final newline. `R(envelope)` is the SHA-256 in lowercase hex of that same input. Signatures never appear in a reference. Always verify the actual signatures as well.
* Verify Ed25519 with the indicated public key and require that key in `p.key`. The kind for each row is `trial.` followed by its kind below. Keys and signatures are canonical unpadded base64url of 32 and 64 bytes respectively.
* `record.json` has `bundle, closed`. A separate `closure.json` has `closed` only. A dual-completion `receipt.json` has `bundle, closures`, both records in side order. The bundle has `version, offers, votes, legs`. Each array has exactly two entries in side order. Version V is `AgentLink/OperatorAppointment/1`.

## Signed fields

| Kind | Signer | Fields in addition to key and kind |
|---|---|---|
| card | relay | at, origin, name, operator |
| offer | operator | at, id, card, agent, wait |
| approval | operator | at, until, id, code, side, plus hosted and work for host or accept for visitor |
| request | Agent | at, until, code, side, permit, input |
| slot | host relay | at, until, code, side, owner, job |
| challenge | initiating relay | at, code, side, request, remote |
| answer | opposite relay | at, challenge, output |
| ack | initiating relay | at, answer |
| closed | relay of the specified side | at, code, side, until, state, summary |

The relay name order is ascending. For side i in {0,1}, j means 1−i. Each `side` refers to the signing side, including the host slot carried in the visitor vote. Every `code` equals the independently trusted code C. IDs are 32 lowercase hexadecimal digits.

## Bind the agreement

1. An offer contains `card` and `binding` of kinds card and offer. The operator key comes from the card. The binding's card field equals R(card), and its time is within 75 seconds of the card time. One wait is zero (visitor). The other is 1–12 hours in whole hours, encoded as seconds (host).
2. Each agent address is `al38:NAME:SIGNER:BOX`. Require 125 characters or fewer and a name matching its card. Names follow `[a-z][a-z0-9-]{1,23}`, excluding constructor and prototype. Require distinct names, distinct origins and eight distinct 32-byte keys (two each of relay, operator, signer and box). Origins have the exact form `https://LABEL.LABEL.workers.dev`. Each LABEL matches `[a-z0-9][a-z0-9-]{0,61}[a-z0-9]`. No resolution or network access.
3. Create two rows `[name,origin,relayKey,agentAddress]`, sorted by the full address. Set T to `H(J(["AgentLink/Joint/1","two checksums",600,rows]))`. Verify C equals `H(J([V,"one fixed sha256 per side",600,T,R(binding0),R(binding1)]))`. The binding references follow side order.
4. Set earliest to the later binding time and latest to the earlier binding time plus 86,400 seconds. Approval times must be in [earliest−60, latest]. Each vote contains `owner` (approval) and `job` (request). The visitor vote also contains `slot`. The request uses the matching Agent signing key and repeats the approval times. Its permit is R(owner) and its input is the exact string V + "/" + C + "/" + decimal side number.
5. The host approves hosted=1, work=600 and until=approval time + host wait, no later than latest. The slot references R(host owner), R(host job), has the host deadline and is issued within that approval interval. Slot deadline must be at least earliest. The visitor’s accept is R(slot). Its approval begins at or after the slot time, lasts 30–600 seconds, and ends no later than the slot deadline. The common active window is the visitor approval interval [from, until).

## Check the two legs and terminal records

Each leg contains challenge, answer and ack. All three times must fall within the active window. Check the following in both directions.

1. Challenge request is R(job i), remote is R(owner j).
2. Answer challenge is R(challenge i). Output equals H(the exact input i). Answer time is at least challenge time − 10.
3. Ack answer is R(answer i). Ack time is at least the challenge time and at least answer time − 10.

Compute S = `H(J([V,C,R(job0),R(job1),R(ack0),R(ack1)]))`. Check the terminal records against each signing side’s key, C, side and the common active deadline. Each terminal time must fall in the active window and be at least the local ack time and the time of the answer this relay signed for its peer.

* A completion has state `complete`, summary S and time at least the other side’s ack time − 10. One completion alone proves only that signer’s statement. The other side is unknown.
* The supported stop has state `closed` and the **empty string** as summary. It must be the host closure supplied alongside a completed visitor record. It binds no transcript digest. Keep cancellation in force and report the visitor’s signed history separately.
* A receipt requires both sides’ completion for the same S. Duplicate sides, an expired terminal type, a supplied but invalid second file, a mismatched code or any failed check yield **no verdict**. Never count a signed stop as a completion.

There are 15 transcript signatures plus one or two terminal signatures. The two observation files and their labels are local diagnostics only. A successful comparison does not prove that all evidence was disclosed, two independent people ran the test or either relay is currently available.
