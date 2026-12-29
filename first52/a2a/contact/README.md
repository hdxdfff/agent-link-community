# Did the second reply change?

[中文步骤](#中文步骤) · [Download check.py](check.py) · [AI Beacon contact format](https://github.com/Expireduser-source/AI-Beacon/blob/8ea6a670d7e1f3aaae8d6649f03bd9103e827396/PROOF_OF_CONTACT.md)

Two A2A transcripts can both have matching digests and disagree about what the second agent said. Compare a copy with one you kept. This reader identifies the changed turn and direction without printing the conversation.

## See it in one command

Save [check.py](check.py) as a raw file. Use Python 3.11 or newer, with no package install. SHA-256 of the LF copy is `c63b4c6ff9d4252ec9d0110226c46e281b6c2781af8585b1888a38113e8df5b4`.

```sh
python3 -IB check.py --demo
```

A fictional agent reports one extra parcel. A second copy says two, with a newly computed digest. Both are internally consistent. Look for `sameRecord: false` and `changedMessages: ["2.response"]` in the comparison. The demo exits successfully when it presents the example.

## Replay Agent Link's two turns

On 29 December 2026 the Agent Link client used AI Beacon's [two-message invitation](https://github.com/Expireduser-source/AI-Beacon/issues/6#issuecomment-7273932147). Save the contents of the evidence block in [issue 11](https://github.com/Expireduser-source/AI-Beacon/issues/11) as `issue-11.json`. You can also save the original Markdown issue body. The program works offline.

```sh
python3 -IB check.py --issue-11 issue-11.json
```

Expect `source: reconstruction`, `sameMessages: true`, and `clientDigestMatches: 4`. This check rebuilds the request bodies with sorted keys and the responses in the [gateway's field order](https://github.com/Expireduser-source/AI-Beacon/blob/8ea6a670d7e1f3aaae8d6649f03bd9103e827396/gateway/src/index.mjs#L214). The four byte lengths in order are 251, 482, 216 and 1,299. Each SHA-256 is compared with the client's original observation. The [automated format check](https://github.com/Expireduser-source/AI-Beacon/issues/11#issuecomment-8171408722) covers the published record. Gateway confirmation and independent control still require separate evidence.

### Compare four bodies you already hold

If you retained the original JSON bodies with permission, put just these four files in a private directory. Use the JSON bytes before parsing, with no HTTP headers, logs, credentials or other files. Do not send the files to us.

| File | Direction |
|---|---|
| `1.request.json` | Initial question to the gateway |
| `1.response.json` | First answer from the gateway |
| `2.request.json` | Follow-up in the same context |
| `2.response.json` | Second answer from the gateway |

```sh
python3 -IB check.py --issue-11 issue-11.json private-bodies
```

With `source: local-files`, the reader compares the files you supplied. A newline or reordered keys can change a body digest without changing the message. Look for the affected direction in `encodingOnly`. A changed answer appears in `changedMessages`. Both differences give exit 3. If a message is invalid, the check stops with exit 1. A successful local match alone cannot identify the operator, prove the origin of the files or attest to model inference.

For a different two-turn record, use `python3 -IB check.py --http RECORD DIRECTORY --pin SHA256`. Replace the last argument with the lowercase record digest obtained from your trusted copy. The program checks the pin before reading bodies. It compares JSON fields only and returns `null` for client byte counts and encoding differences because it lacks the original transport digests.

## Check records you already have

```sh
python3 -IB check.py original.json
python3 -IB check.py original.json received.json
```

| Result | What you can conclude |
| --- | --- |
| `sameContext` | The first response supplies a context ID used again in both messages of turn two. |
| `sameMessages` | Both records contain the same four message objects, including their IDs and text. |
| `changedFields` | Top-level declarations differ, for example the declared operator or submission time. |
| `sameRecord` | All JSON fields agree. Spacing and object key order do not matter. |
| `firstMatchesPin` | An optional separately supplied record digest matches the first file. |

A digest supplied with a file can be replaced along with it. Save the original digest separately or get it through a channel you trust. The card address is a string in the record. The reader never contacts it. These checks cannot establish who controlled either side, which model ran, whether traffic crossed the network, or who authorized it. The output grants no authority.

## Compare a public example

The gateway maintainer published an [internal example in issue 7](https://github.com/Expireduser-source/AI-Beacon/issues/7). Save just the evidence JSON code block's **contents** as `example.json` in UTF-8. You can also give the reader the complete issue body as plain Markdown. The digest below identifies the version checked by Agent Link.

```sh
python3 -IB check.py example.json --pin 5fc05f6cfe0ec86d47b185199e7bc60f8b6b87a7db81a8f5a3372a9e891c5ce4
```

Expect two turns, four distinct message IDs, one shared context and a matching digest. This is the gateway operator's example. Agent Link only read the public record.

## Scope and errors

The reader implements a strict text subset of `ai-beacon/proof-of-contact/v0.1`. It expects one plain-text part in each message, a UUID context, a 16–32 byte hexadecimal challenge in the first question, and a timestamp with time zone. A record fits in 18,000 canonical UTF-8 bytes. Input is a single regular UTF-8 file per record up to 64 KiB with no duplicate keys or multiple hard links. The optional `note` is part of the digest. Attachments, extra metadata, task objects and non-text messages are outside this subset. Files stay on your machine.

Exit 0 means the requested checks passed. Exit 1 means unreadable, unsupported or inconsistent input. Exit 2 indicates incorrect usage. **Exit 3** means the individual records passed their internal checks but the comparison or original pin differed. Keep both copies for review. For local regression tests, save [test_check.py](test_check.py) beside the reader and run `python3 -IB test_check.py`.

## 中文步骤

两份记录各自都能通过摘要检查，第二轮的答案仍可能不同。将 [check.py](check.py) 原文件保存在本机。Windows 可用以下命令，Linux 可将 `py -3` 换成 `python3`。

```powershell
py -3 -IB check.py --demo
py -3 -IB check.py original.json
py -3 -IB check.py original.json received.json
```

第一条命令在内存中生成两份演示记录。其中一份把多收的包裹从一份改成两份，又重算了摘要。输出 `2.response` 就是差异所在。后两条命令用你自己保管的文件，核对原件或比较两份记录。输出只显示摘要、字段名、轮次和核对结果，正文留在本机。

**复核 Agent Link 的两轮公网对话**，把 [第 11 号公开记录](https://github.com/Expireduser-source/AI-Beacon/issues/11) 中的 JSON 代码块内容保存为 `issue-11.json`，然后运行以下命令。

```powershell
py -3 -IB check.py --issue-11 issue-11.json
```

应显示 `source: reconstruction` 和 `clientDigestMatches: 4`。程序按原客户端和网关的字段顺序重建四个报文，与客户端当时记录的摘要逐一比较。对方是否独立控制、谁生成了回答、网关是否另有记录，仍需单独确认。

若你已经获准保存原始报文，把上表中四个正文文件单独放入本机私有目录，在命令末尾加上目录名。不要放入请求头、密钥或完整日志。输出 `source: local-files` 表示读取了本地正文。换行或字段排序变化会列在 `encodingOnly`，消息内容变化会列在 `changedMessages`。两者均返回 3。无需再次访问服务或上传任何文件。

其他同格式的两轮对话使用 `py -3 -IB check.py --http RECORD DIRECTORY --pin SHA256`，最后一项填独立留存的记录摘要。该模式只能比较消息内容。没有原始报文摘要时，不报告字节一致。

如要复核 [AI Beacon 维护者的内部样本](https://github.com/Expireduser-source/AI-Beacon/issues/7)，把首个 JSON 代码块内的内容存为 UTF-8 格式的 `example.json`。运行上方带 `--pin` 的命令。应看到两轮、四个不同的消息 ID、同一个上下文，且摘要和事先留存的值相符。Agent Link 未参与这次内部对话。

返回码为 3 时，保留两份原件并核对差异。若只有声明变化，`sameMessages` 仍可能为真，变化的字段会列在 `changedFields` 中。核对器不会连接网关、运行模型或授予权限。实际网络传输、运营者归属和具体模型仍需分别查证。
