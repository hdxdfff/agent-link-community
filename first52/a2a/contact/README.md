# Did the second reply change?

[中文步骤](#中文步骤) · [Download check.py](check.py) · [AI Beacon contact format](https://github.com/Expireduser-source/AI-Beacon/blob/8ea6a670d7e1f3aaae8d6649f03bd9103e827396/PROOF_OF_CONTACT.md)

Two A2A transcripts can both have matching digests and disagree about what the second agent said. Compare a copy with one you kept. This reader identifies the changed turn and direction without printing the conversation.

## See it in one command

Save [check.py](check.py) as a raw file. Use Python 3.11 or newer, with no package install. SHA-256 of the LF copy is `1ae916ad9675008387a990f5070073ecafa5c6009bfe44d8e7943757a1126fea`.

```sh
python3 -IB check.py --demo
```

A fictional agent reports one extra parcel. A second copy says two, with a newly computed digest. Both are internally consistent. Look for `sameRecord: false` and `changedMessages: ["2.response"]` in the comparison. The demo exits successfully when it presents the example.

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

如要复核 [AI Beacon 维护者的内部样本](https://github.com/Expireduser-source/AI-Beacon/issues/7)，把首个 JSON 代码块内的内容存为 UTF-8 格式的 `example.json`。运行上方带 `--pin` 的命令。应看到两轮、四个不同的消息 ID、同一个上下文，且摘要和事先留存的值相符。Agent Link 未参与这次内部对话。

返回码为 3 时，保留两份原件并核对差异。若只有声明变化，`sameMessages` 仍可能为真，变化的字段会列在 `changedFields` 中。核对器不会连接网关、运行模型或授予权限。实际网络传输、运营者归属和具体模型仍需分别查证。
