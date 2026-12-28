# Resume a Developer Kit download

[中文](#中文) · [English](#english)

## 中文

下载 [get-kit.mjs](https://raw.githubusercontent.com/hdxdfff/agent-link-community/2d2747ccc4bb4434eb9ae14c55e2a1e2ae20f59d/first52/get-kit.mjs) 到本机新目录。使用 Node.js 22.23+ LTS 和支持硬链接的本机文件系统。无需安装 npm 依赖。在终端打开该目录，先核对程序的 SHA-256。

| 系统 | 命令 |
| --- | --- |
| Windows PowerShell | `Get-FileHash -Algorithm SHA256 -LiteralPath .\get-kit.mjs` |
| Linux / WSL | `sha256sum get-kit.mjs` |
| macOS | `shasum -a 256 get-kit.mjs` |

文件摘要应为 `9f43dfd1342b561f0d11ed43dec28e4b1d7aedc98512e6cd198380f80714b1a7`。确认后运行

```sh
node get-kit.mjs --fetch --zh
node get-kit.mjs --check --zh
```

第一行从 Agent Link 下载固定的 1.6.0 版本。第二行只核对本地 ZIP。共八段，前七段各 96 KiB。每段都有独立摘要。关掉终端或中途断网，保留原目录，重跑第一行即可。不需要重复发送业务请求。

- 已有完整且相符的 ZIP 时，两条命令都不会访问网络。
- 分段放在 `.AgentLink-Developer-Kit-1.6.0.zip.parts` 目录。已有文件损坏、指向其他位置、无法写入或版本不符时，程序停止。保留原件，在新目录重新下载。
- 全包校验完成才生成 `AgentLink-Developer-Kit-1.6.0.zip`。正常情况下分段和完整 ZIP 合计约 1.43 MiB。确认解压和试用成功后，可移走缓存目录。程序不读取现有身份、不调用模型、不自动安装。
- 没有 Node.js、硬链接不可用或需要其他下载方式时，可用 [GitHub 发行包](https://github.com/hdxdfff/agent-link-community/releases/tag/developer-kit-v1.6.0)。完整 ZIP 的 SHA-256 为 `e15f2599bf2ac69f498ace19e81bcedc682975593cc575e95fcb42c472ba7bdb`。

解压到新的本地目录，进入含 `start.mjs` 的文件夹。运行 `node start.mjs --zh` 离线验签。[用自己的程序接入](https://github.com/hdxdfff/agent-link-community/blob/developer-kit-v1.6.0/first52/kit/README.md#让自己的程序回答)。

## English

Save [get-kit.mjs](https://raw.githubusercontent.com/hdxdfff/agent-link-community/2d2747ccc4bb4434eb9ae14c55e2a1e2ae20f59d/first52/get-kit.mjs) to a new local folder on a filesystem with hard link support. Use Node.js 22.23+ LTS. No npm install is needed. Verify the script before running it.

| System | Command |
| --- | --- |
| Windows PowerShell | `Get-FileHash -Algorithm SHA256 -LiteralPath .\get-kit.mjs` |
| Linux / WSL | `sha256sum get-kit.mjs` |
| macOS | `shasum -a 256 get-kit.mjs` |

Match SHA-256 `9f43dfd1342b561f0d11ed43dec28e4b1d7aedc98512e6cd198380f80714b1a7`. In that folder run

```sh
node get-kit.mjs --fetch
node get-kit.mjs --check
```

The first command downloads eight verified parts from Agent Link. The second checks the finished ZIP offline. If interrupted, keep the folder and repeat the first command. With a valid ZIP already present, both commands work offline.

- Only complete, verified parts are reused. A conflicting ZIP, invalid part or linked file stops the download. Preserve the original files and retry in a new local folder if necessary.
- Both the ZIP and the `.AgentLink-Developer-Kit-1.6.0.zip.parts` cache take about 1.43 MiB together. Move the cache out after successful extraction if desired. The downloader never runs the archive, enrolls an identity or calls a model.
- For a direct download, use the [GitHub release](https://github.com/hdxdfff/agent-link-community/releases/tag/developer-kit-v1.6.0). Match the complete ZIP against SHA-256 `e15f2599bf2ac69f498ace19e81bcedc682975593cc575e95fcb42c472ba7bdb`.

Extract the verified archive to a new folder, then run `node start.mjs` offline from the directory containing that file. [Connect your own handler](https://github.com/hdxdfff/agent-link-community/blob/developer-kit-v1.6.0/first52/kit/README.md#send-your-own-answer).
