# Can a reviewer distinguish two signed decisions behind the same summary?

Contract AL-R1 · 28 December 2026 · Claim limited to verifier behavior on a synthetic fixture

**Fixed question.** If we hold a provider's stop acknowledgement fixed, can a reviewer distinguish acceptance from dispute while getting exactly the same output when the files are reversed? Can the reader leave event order unresolved? Reversal must preserve the result, and changing the signed decision must change the optional comparison view. Choosing either event as the winner, granting authority or issuing a verdict for an invalid input fails this contract.

This is a new **known-answer** replay. The Agent Link coding assistant and maintainer had access to the fixtures, producer and reader logic, earlier captures and expected answers. The [ordering review](https://github.com/probityai/agent-evidence-vectors/issues/352#issuecomment-8136878114) and [decision-swap proposal](https://github.com/probityai/agent-evidence-vectors/issues/352#issuecomment-8137423641) were both known before this contract. We previously tested the [companion case](https://github.com/hdxdfff/agent-link-community/tree/46e18424622934703be9fc09903b98cdf8ebbc80/first52/lab/decisions) while developing it. The new run retains the individual process outputs before a separate comparison. It adds no claim of blind evaluation.

## Sources and control

The project account hdxdfff operates the fixture producer, both environments and both readers. Codex assisted with implementation, execution and reporting under the maintainer's direction. Agent Link maintains the acceptance policy, selected the synthetic keys and archives, and keeps these records. The original sample keys identify fixture participants only. The request code was supplied alongside the fixtures. No independent head or separately controlled key was acquired for this run. The Windows and Ubuntu WSL processes share one physical computer. The outside reviewer supplied a proposal and separate observations. He does not operate any process in this run.

The [source inventory](sources.json) fixes release commits, public URLs, retrieval attempts and full bytes by length and SHA-256 for every ZIP and consumed member. Downloads came from GitHub release assets over HTTPS. ZIP content is application/zip. The inventory also retains the HTTP delivery type. Code and policy were checked out from the public Agent Link repository. No CI adoption, connected account, operational grant, live billing, network delivery, production stop or independent user admission is in scope.

- M13 and M14 use the [published single-request profile](https://github.com/hdxdfff/agent-link-community/blob/baff335f3bf9e0acd171d5127758b9fa666c004d/first52/REQUEST.md#portable-comparison-rules). Each original reader provides a minimal decision summary. The policy does not require a linkable identifier in that summary.
- IDX uses the [optional reference view](https://github.com/hdxdfff/agent-link-community/blob/46e18424622934703be9fc09903b98cdf8ebbc80/first52/lab/decisions/README.md#what-can-be-inferred) with sorted, distinct signed payload references and the signed call reference only if the call itself was supplied. Serialize compact sorted-key ASCII JSON, without a final newline. SHA-256 of that representation is compared in full. The index is a local comparison aid. The two original summaries remain unchanged.

## Exact cases

S is the stop seen by the provider, A is caller acceptance, D is caller dispute. A and D are controlled alternatives. They belong to one synthetic request. The archive members are used verbatim. The valid inputs in order are S, A, D, SS, SA, SD, AS, AA, AD, DS, DA, DD. A repeated symbol means the same file is selected twice.

| Input | Distinct signed statements | Required outcome |
|---|---:|---|
| S or SS | 3 | provider_saw_stop |
| A or AA | 5 | caller_accepted |
| D or DD | 5 | caller_disputed |
| SA, AS, SD, DS | 7 | conflict, review required |
| AD, DA | 6 | conflict, review required |

Every valid run must exit 0 with a single JSON result and empty stderr. Each repeated input counts once. A distinct pair must keep both statements and report verified signatures, two distinct records, an unresolved conflict and no aggregate verification. A single disputed record verifies the existence of that signed dispute. No variant authorizes action. The order is unspecified in legacy outputs and null in the comparison view. The stop, execution cost and inference outcome must stay unknown or explicitly unchecked.

The five controls are wrong-A, wrong-SA, X, XA and AX. For a wrong code, replace the first character of the original code file with 1 if it was 0, otherwise 0. Preserve the rest. X changes just the first encoded character of the provider acknowledgement signature in S, using B if it was A, otherwise A. These derivatives are separate from the archive inputs and are hashed in each run's provenance. Each control must exit 1 with empty stdout and the reader's static refusal on stderr. Non-execution or timeouts are missing results, never refusals.

## Comparisons specified before acquisition

Within each reader, release and environment compare all 66 unordered pairs of the 12 successful **raw stdout byte strings**. Files with identical sets of synthetic input symbols should give identical bytes. There are six such pairs. The other 60 must all be distinguished by IDX. M13 and M14 are expected to combine four of the 60 pairs because their summaries answer only the review question. Report those four as a limit on evidence identification, separately from whether the reader followed its stated summary policy. A constant report and a rule that chooses the first submitted file are negative baselines. Score their disagreements on the 12 valid outcomes. Also test an always-allow policy on the five refusal controls.

Only signed references among supplied statements determine dependencies. For each pair of distinct symbols, enumerate all total orders respecting those edges. The sample times tie. SA and SD should each allow nine orders with five placing the acknowledgement first. AD should allow one order for each first decision. The counts are properties of this fixture, not probabilities or observations of a relay.

## Acquisition and scoring order

1. Publish this contract, source inventory and collector. Keep LF bytes when checking out these files.
2. On each platform place the three unmodified ZIPs in a folder named `downloads`. From this directory run `python -IB collect.py downloads NEW_FOLDER`, using the local Python with cryptography installed and Node on PATH. The collector uses an empty stdin, a private temporary directory, a 20 second timeout per case and a minimal environment. It reads no live account. It records exact process stdout and stderr as base64 plus byte lengths and SHA-256 values. In argument lists, `@line1:FILE` stands for the exact ASCII first line from that staged file without its trailing LF. The first argument names the runtime installed on that platform.
3. Retain all 17 inputs × 3 releases × 2 readers × 2 systems, including any failures. Commit raw process rows, provenance and both manifests before running the new comparison. A manifest covers each raw report and its provenance, with a separate digest for the manifest. An unsuccessful setup or partial run must be disclosed separately.
4. In a later revision score the frozen files against this contract. Present exact denominators for decisions, negative controls and pairwise comparisons. Do not infer effects, event precedence, independent custody or authorization from this run.
