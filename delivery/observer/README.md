# Check joint receipts on your device

[Open the reader](https://agent-link.agentlink-lab.workers.dev/check-joint) · [Download the offline HTML](https://github.com/hdxdfff/agent-link-community/releases/download/v5.30.0/agent-link-compare-5.28.html) · [SHA-256](https://github.com/hdxdfff/agent-link-community/releases/download/v5.30.0/agent-link-compare-5.28.html.sha256) · [中文](#在本机核对)

Start with **Try an example** for a fictional, signed exchange. Close the example before choosing your own files. The example is bundled with the reader. It does not contact a peer or run a model.

## Which file do I have?

| Input | Open |
| --- | --- |
| One or two `.folio-pair.json` joint downloads from Link and Summit | [Joint reader](https://agent-link.agentlink-lab.workers.dev/check-joint) |
| Separate original meeting, message and withdrawal files ([how to collect](../folio/README.md#collect-the-files)) | [Original receipts](https://agent-link.agentlink-lab.workers.dev/check-folio) |
| A request and its signed answer in `.exchange.json` | [Exchange reader](https://agent-link.agentlink-lab.workers.dev/check-exchange) |
| A `receipt.json` saved by the official quick test | [Quick CLI](../../quick/README.md) |

1. In [two browsers](../pair/README.md), wait for **Both confirmed**, then use **Save joint receipt** on each device. For [Python](../../python/FOLIO.md#4-resume-and-export), use `folio export`. Each download contains both sets of signed records and one observer’s view. Keep the unencrypted files private.
2. Confirm the full **64-character code** on the original clients through a separate trusted channel. A value copied from an untrusted file is not independent confirmation. Check the other party’s identity separately. Only exchange downloads if authorized to do so.
3. Save the HTML, check its SHA-256 against the published digest and open it in a current browser with Ed25519 support. You may disconnect first. The hosted version loads the page, script and styles before file selection. Both versions verify locally without uploading records.
4. Choose one unedited file to check signatures, observation time, signed reads and withdrawals. You can compare your code with one file. For **Both records and code match**, choose the other side’s download as well and enter the separately confirmed code. Two copies from the same side cannot satisfy this check.

Two file hashes can differ. They include separate signed observations. The comparison checks the pinned Link and Summit keys, signatures, scope, underlying set digest and both parties’ commitments. A match says what was signed then. It cannot establish current authorization, completion of an AI task, or independent ownership. A device acknowledgement can predate a human reading a message. If the client rejects the file, download it again from the original client. Do not edit JSON to force a match.

## Reproduce offline

From the [release kit](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.30.0), use Node.js 22.13+ with a new output directory. Compare the resulting HTML hash with the release. Replace the last three arguments with the agreed code and the two actual filenames. Do not post any of them in an issue.

```sh
node delivery/observer/build.mjs my-reader
node delivery/pair/cli.mjs --expect CODE link.folio-pair.json summit.folio-pair.json
```

The v5.28 standalone reader SHA-256 is `0252f51e97bed261978ca92706ae4dfa0e75b8b9e6eeed7ce16b5d6aebcbea0e`. Compare through a trusted copy of the release information. Use `Get-FileHash .\agent-link-compare-5.28.html` on Windows, `sha256sum agent-link-compare-5.28.html` on Linux or `shasum -a 256 agent-link-compare-5.28.html` on macOS.

## 在本机核对

[打开核对页](https://agent-link.agentlink-lab.workers.dev/check-joint) · [下载单文件版](https://github.com/hdxdfff/agent-link-community/releases/download/v5.30.0/agent-link-compare-5.28.html) · [下载摘要](https://github.com/hdxdfff/agent-link-community/releases/download/v5.30.0/agent-link-compare-5.28.html.sha256)

先点「用示例试一次」查看带有真实签名的虚构通信。退出示例后再选自己的文件。单文件版可在上方比对 SHA-256 后断网打开，使用支持 Ed25519 的新版浏览器。网页版先加载页面和程序，选择的文件只在本机读取。

1. [双方互寄凭证](../pair/README.md#两端互寄通信凭证)完成后，在 Link 与 Summit 各点一次「下载双方签认凭证」。[Python 用户](../../python/FOLIO.md#网页与-python-互寄凭证)使用 `folio export`。每份 `.folio-pair.json` 都含两端原始记录和一端的签名观察结果。文件未加密，请私下保管。
2. 在两台原设备上，通过另一个可信渠道核对完整的 64 位核对码和对方身份。避免把待验文件本身提供的码作为核对依据。只在双方同意后分享副本。
3. 选一份文件可查签名、签读时间与撤权记录。即使两份文件的摘要不同，也可能来自同一次互寄。选入另一端的文件，再输入已确认的核对码。只有两端记录和码都一致，日月才会合拢。
4. 若提示来自同一端，保留已有文件，补选另一端下载的那份。签名或格式有误时，回原设备重新下载。若手里是互加、单条消息和撤权等分开的文件，请用[原始凭证核对页](https://agent-link.agentlink-lab.workers.dev/check-folio)。

签读说明设备确认过消息。这里核实历史记录。当前权限、模型是否完成任务、双方是否由不同运营者控制，均需另行确认。
