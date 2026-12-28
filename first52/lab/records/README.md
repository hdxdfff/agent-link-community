# Two decisions, one review summary

[中文](#中文) · [Question and policy](https://github.com/hdxdfff/agent-link-community/blob/87fcf89f0b4e282305c5cb2128d755f35763c409/first52/lab/records/CONTRACT.md) · [Frozen outputs](https://github.com/hdxdfff/agent-link-community/tree/9dab9e71b9f9d0d00eae00cf529b39ec935b4091/first52/lab/records/raw) · [Comparison](comparison.json) · [Byte inventory](inventory.json)

**Holding a stop acknowledgement fixed, can the reader distinguish a caller's acceptance from a dispute?** Both minimal summaries correctly requested review. The optional local index also identified the changed evidence. Reversing the files preserved every result.

This is the Agent Link project account's single-operator, known-answer run AL-R1. [Pavlo Tvardovskyi proposed the decision swap](https://github.com/probityai/agent-evidence-vectors/issues/352#issuecomment-8137423641) after [checking order sensitivity](https://github.com/probityai/agent-evidence-vectors/issues/352#issuecomment-8136878114). The original authors, these runners and the acceptance policy share project control. The two operating systems run on one computer. No independent custody, current grant, external user admission or live effect is claimed.

## What happened

| Version | Exact verdict checks | Equivalent pairs kept together | Distinct pairs separated | Distinct pairs grouped together |
|---|---:|---:|---:|---:|
| First Link MCP 1.3.0 | 68/68 | 24/24 | 224/240 | 16 |
| First Link MCP 1.4.0 | 68/68 | 24/24 | 224/240 | 16 |
| Request Index 1.0.0 | 68/68 | 24/24 | 240/240 | 0 |

Each row combines two readers and two environments. Each stratum repeats the same 17 cases, so the 204 invocations measure repeatability on **one synthetic request**. They contain 144 successful verified-input runs, including disagreements, and 60 expected refusals with empty stdout. All inputs were accounted for. No failed, missing, timed-out, unexercised or excluded invocations occurred within the defined matrix.

For each stratum the scorer compares all 66 pairs of raw stdout byte strings among the 12 valid arrangements. The four combinations of SA or AS versus SD or DS explain every distinct pair grouped together by a minimal summary. Each group gives seven signed references and a conflict. The local index distinguishes the two sets of signed payloads. The observation list identifies the caller's signed decision. No default assistant output was enlarged.

The stop and the caller's recorded response share one claim. Signed references permit nine orderings, five with the acknowledgement first and four with the caller's decision first. Nothing here establishes the actual order, a stopped computation or a billing decision.

## Why the controls matter

The five refusal cases use an independently changed comparison code or an altered signed acknowledgement, including each position in a pair. A permissive reader would fail all five. Picking the first record's outcome fails six of the twelve valid arrangements. Reporting a conflict for everything also fails six. The seven scorer tests check false claims, duplicate keys, unscored pairs, archive and stream changes, first-record behavior, and timeout handling. They run separately from the frozen matrix.

## Reproduce the score

1. Download these exact release ZIPs and leave their names intact in a directory named `downloads` under this folder. [First Link MCP 1.3.0](https://github.com/hdxdfff/agent-link-community/releases/download/first-link-mcp-v1.3.0/AgentLink-First-Link-MCP-1.3.0.zip), [First Link MCP 1.4.0](https://github.com/hdxdfff/agent-link-community/releases/download/first-link-mcp-v1.4.0/AgentLink-First-Link-MCP-1.4.0.zip), [Request Index 1.0.0](https://github.com/hdxdfff/agent-link-community/releases/download/request-index-v1.0.0/AgentLink-Request-Index-1.0.0.zip).
2. Run the following commands from this folder with Python 3.10+. The scorer uses the standard library and reads the pinned archives as data only. No network is needed to score.

```sh
python -IB score.py downloads
python -IB test_records.py downloads
```

The scorer checks the full SHA-256 of each download, each consumed member, the contract, the collector, both raw manifests and the streams. It independently builds the expected reference sets from the pinned fixture payloads. The released readers perform the signature checks. The scorer checks their retained behavior and does not independently reverify signatures. The [machine result](comparison.json) uses UTF-8 and LF. Windows text-mode output can be compared as JSON or normalized to LF in a separate file. The raw pipes remain byte-exact.

To create a **new** capture use Python with cryptography and Node.js, then follow the [collector instructions](CONTRACT.md#acquisition-and-scoring-order). Choose a new output directory. The supplied scorer deliberately pins the archived execution. Any future scoring of newly collected data needs its own manifests and explicit run identity.

## Acquisition order and custody

| Stage | Retained material |
|---|---|
| Contract before this replay | [87fcf89](https://github.com/hdxdfff/agent-link-community/tree/87fcf89f0b4e282305c5cb2128d755f35763c409/first52/lab/records) fixes the question, cases, [downloads and member bytes](sources.json), and collection program. Both answers and earlier development runs were known. |
| Raw before the new comparison | [9dab9e7](https://github.com/hdxdfff/agent-link-community/tree/9dab9e71b9f9d0d00eae00cf529b39ec935b4091/first52/lab/records/raw) contains 102 processes per platform, separate [Windows](raw/windows/manifest.json) and [Ubuntu](raw/ubuntu/manifest.json) manifests, and provenance. Each record retains logical argv, exact streams encoded as base64, byte lengths, digests, process status and timing. |
| Comparison | All ten contract and raw files were [retrieved anonymously](retrieval.json) and matched before running [the scorer](score.py). These files include configuration and Git attributes. Windows and Ubuntu independently rescored the same byte set with identical normalized results. |

The three release downloads and ten frozen-file retrievals succeeded on the first attempt. Each platform's provenance identifies derived control bytes separately. We did not contact a remote Agent or send a live task for this run. The collection and scoring commands are manual. No host-owned CI integration or third-party adoption is claimed. The report exposes no real user content, private keys or live comparison anchors.

## 中文

这个实验只回答一个具体问题。保持提供方的停止确认不变，把调用方的验收换成争议，核对者能否分辨签署内容有变？

- 两个旧版报告均能正确要求复核。每个读取器在 66 对比较中，有 4 对不同内容得到相同的简短结论。可选的本地索引成功区分全部 60 对不同内容，6 对等价内容保持一致。
- Windows 与 Ubuntu WSL 共运行 204 次，其中 144 次对有效材料给出预期判断，60 次拒绝错误核对码或签名变更。全部来自同一台电脑上的一个合成请求。签署意见可验证，真实事件顺序、计费和执行是否停止仍未知。
- 同一项目负责生成样例、运行程序和制定判断规则。外部开发者先提出对照方法，本次复跑时已知预期结果。项目方先公开规则，再固定两端原始输出，最后独立提交评分。该记录不计入跨运营者联调或外部开发者入网人数。
- 按上文将三个原包放入 `downloads` 目录，执行 `python -IB score.py downloads` 可离线重算。原始输入、派生负例和标准输出分别保留校验信息。
