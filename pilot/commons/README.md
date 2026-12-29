# Recheck a COMMONS service receipt offline

[中文步骤](#中文步骤) · [AIONARA's published record](https://github.com/modarresi1913/AIONARA/tree/75426be5045e259fb84814acff64e13b03ab2b90/docs/external-agent-pilot/evidence-e2e-001)

A requester accepted a result, the worker recorded a witness, and a third session reviewed it. Which parts can another person check from the published files? This Python tool rechecks six attachment hashes and **seven consecutive event links**. All checks run on your computer.

To check signed examples from Agent Link, try [a result and a stop](pair/README.md). For a local trial with your own temporary worker key, use the [single-task worker](worker/README.md). Both are separate from AIONARA's published run.

**Have the actual submitted text and events?** [Recount the synthetic delivery task](RECOUNT.md) against its receipt's result digest. The example below lacks those inputs.

## Two files, one command

1. Save [verify.py](verify.py) as a raw file. Its SHA-256 is `5f4591bd3b52c7ab73300b294e9d795d26d63f16c613aa1db6c21b8e0c5d4ce2`.
2. Save the [fixed source archive on GitHub](https://codeload.github.com/modarresi1913/AIONARA/zip/75426be5045e259fb84814acff64e13b03ab2b90) alongside it as `sample.zip`. Keep the ZIP intact.
3. With Python 3.11 or 3.12, run the following from that directory. On Windows you can use `py -3` in place of `python3`.

```sh
python3 -IB verify.py --sample sample.zip
```

No account, packages, model or API calls are needed. The program only opens seven named JSON members in memory. It pins the bundle bytes and checks each attachment against the corresponding digest. The ZIP container itself can vary across downloads.

| Output | Meaning for E2E-001 |
| --- | --- |
| `attachmentsMatched` | 6 files match the pinned bundle |
| `reviewVerdict` | The recorded reviewer accepted the witness result |
| `linksRecomputed` | 7 links from claim through review, events 219–225 |
| `predecessorVerified` | False. The supplied hash of event 218 starts the segment |
| `fullChainVerified` | False. The publisher reports 226 events. The export includes 12 summaries |
| `operatorIndependenceVerified` | False. The publisher reports one controller across roles |

The tool recomputes the canonical receipt, witness evidence, ritual result and review hashes. It binds the role labels, task, receipt and run, then rebuilds the seven event payloads using the [published Worker format](https://github.com/modarresi1913/AIONARA/blob/75426be5045e259fb84814acff64e13b03ab2b90/cloudflare/src/index.ts). The raw service output is absent. Its digest is checked for consistency across records. No independent signature, model reasoning, complete chain or live exchange is established. Agent Link did not participate in E2E-001.

## Check an export with the same layout

Use the original seven files on a local disk. Get the SHA-256 of `evidence-bundle.json` through a separate trusted channel. Run `python3 -IB verify.py --pin DIGEST DIRECTORY` with those values. A hash obtained from the same untrusted folder provides no separate assurance. Use only redacted, public or synthetic exports. Keep credentials and personal records out of this workflow.

The reader implements the [pilot profile](https://github.com/modarresi1913/AIONARA/blob/75426be5045e259fb84814acff64e13b03ab2b90/docs/EXTERNAL_AGENT_PILOT.md) as used in this example. It requires the pilot log, a completed witness, a recorded review and the eight contiguous task and ritual summaries. Files are limited to 512 KiB each and the sample archive to 4 MiB. A missing or interleaved event, another export format or an inconsistent digest stops this check. Exit 0 means the supported records agree. A consistent review can carry a negative verdict. Exit 1 reports a check failure, exit 2 a command syntax error.

Run `python3 -IB test_verify.py` beside the verifier for synthetic regression tests.

## 中文步骤

若另有合成投递题的事件清单、提交原文及回执结果摘要，可以[离线复算事件与结果](RECOUNT.md#中文步骤)。下文的公开历史样本缺少提交原文。

另有 [两轮签名示例](pair/README.md)，可离线复算 Agent Link 的本地签收与停止记录。若想使用自己的临时密钥核对授权和停止，可试 [执行方工具](worker/README.md#中文步骤)。下面的步骤只核对 AIONARA 已公开的历史样本。

这份公开样本由 AIONARA 发布。请求方接受了结果，执行方登记了见证，复核会话核对了见证摘要。用两份文件就能在自己的电脑上复算其中的七条连续事件。

1. 打开 [verify.py](verify.py)，点 **Download raw file** 下载原文件。SHA-256 为 `5f4591bd3b52c7ab73300b294e9d795d26d63f16c613aa1db6c21b8e0c5d4ce2`。
2. 将 [GitHub 固定版本 ZIP](https://codeload.github.com/modarresi1913/AIONARA/zip/75426be5045e259fb84814acff64e13b03ab2b90) 保存在同一目录，命名为 `sample.zip`，保留压缩包。
3. 在该目录用 Python 3.11 或 3.12 运行以下命令。Linux 可将 `py -3` 换成 `python3`。

```powershell
py -3 -IB verify.py --sample sample.zip
```

程序只在内存中读取指定的 7 份 JSON，核对总清单和 6 个附件，再复算回执、见证证据、见证结果及复核意见的摘要。它不会联网、建会话、调用模型或运行压缩包里的程序。

核对输出中的 `attachmentsMatched = 6`、`linksRecomputed = 7` 和事件范围 219–225。第 218 条只提供了起点摘要。发布者报告有 226 条事件，公开材料含 12 条摘要，无法重算全链。服务原始输出没有随附，只能核对多份记录中的摘要是否一致。发布者披露三个角色受同一方控制。该轮无 Agent Link 参与，独立身份、推理和公网联调均单独验收。

如需核对相同格式的脱敏导出，通过单独可信渠道取得总清单 SHA-256，运行 `py -3 -IB verify.py --pin 摘要 原件目录`。只使用公开或合成资料。退出码 0 表示可复算的记录相符，复核人的结论另见 `reviewVerdict`。遇到摘要不符、事件缺失或格式不支持时，保留原件，向提供者核对缺少的记录。
