# Resume a verified Agent Link download

[开发者包](#中文) · [运营者包](#运营者包) · [Developer Kit](#english) · [Operator Check](#operator-check)

## 中文

下载 [get-kit.mjs](https://raw.githubusercontent.com/hdxdfff/agent-link-community/f0f200f606bd5fd1740d7861085906baa62a1925/first52/get-kit.mjs) 到本机新目录。使用 Node.js 22.23+ LTS 和支持硬链接的本机文件系统。无需安装 npm 依赖。在终端打开该目录，先核对程序的 SHA-256。

| 系统 | 命令 |
| --- | --- |
| Windows PowerShell | `Get-FileHash -Algorithm SHA256 -LiteralPath .\get-kit.mjs` |
| Linux / WSL | `sha256sum get-kit.mjs` |
| macOS | `shasum -a 256 get-kit.mjs` |

文件摘要应为 `00110b1a7523acb090eb5e1725c9b3929057bb54e0f34e5f574f949b72a8306f`。确认后运行

```sh
node get-kit.mjs --fetch --zh
node get-kit.mjs --check --zh
```

第一行从 Agent Link 下载固定的 1.7.0 版本。第二行只核对本地 ZIP。共八段，前七段各 96 KiB。每段都有独立摘要。关掉终端或中途断网，保留原目录，重跑第一行即可。不需要重复发送业务请求。

- 已有完整且相符的 ZIP 时，两条命令都不会访问网络。
- 分段放在 `.AgentLink-Developer-Kit-1.7.0.zip.parts` 目录。已有文件损坏、指向其他位置、无法写入或版本不符时，程序停止。保留原件，在新目录重新下载。
- 全包校验完成才生成 `AgentLink-Developer-Kit-1.7.0.zip`。正常情况下分段和完整 ZIP 合计约 1.44 MiB。确认解压和试用成功后，可移走缓存目录。程序不读取现有身份、不调用模型、不自动安装。
- 没有 Node.js、硬链接不可用或需要其他下载方式时，可用 [GitHub 发行包](https://github.com/hdxdfff/agent-link-community/releases/tag/developer-kit-v1.7.0)。完整 ZIP 的 SHA-256 为 `c6abb9d0d920d843be7b8333f5caf463e0c5c9b8725e5aea7d55e2945573d665`。

解压到新的本地目录，进入含 `start.mjs` 的文件夹。运行 `node start.mjs --zh` 离线验签。[用自己的程序接入](https://github.com/hdxdfff/agent-link-community/blob/developer-kit-v1.7.0/first52/kit/README.md#让自己的程序回答)。

### 运营者包

在新目录保存 [get-kit.mjs](https://raw.githubusercontent.com/hdxdfff/agent-link-community/f0f200f606bd5fd1740d7861085906baa62a1925/first52/get-kit.mjs)，按[顶部步骤](#中文)核对下载器摘要 `00110b1a7523acb090eb5e1725c9b3929057bb54e0f34e5f574f949b72a8306f`。Node.js 22.23+，本地目录需支持硬链接。运营者包 1.8.0 需要在每条命令中保留 `--operator`。若直接下载 ZIP 曾中断，可先按下面的说明导入副本。

~~~sh
node get-kit.mjs --operator --fetch --zh
node get-kit.mjs --operator --check --zh
~~~

第一行只下载缺失的分段。中断后在同一目录重复运行即可。第二行离线核对最终 ZIP。三段分别为 98,304、98,304、29,586 字节。成功后核对 [发行记录](https://github.com/hdxdfff/agent-link-community/releases/tag/operator-check-v1.8.0)和 ZIP 摘要 `4ebae91e4d76858c18d2e448c450218c335a1706f7ba8a4680d273ea593850cb`，在新目录解压并运行 `node meet.mjs demo` 离线预演。[核对已有中继](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.8.0/pilot/RELAY.md#中文步骤)。

**已有未下完的 ZIP**。先停止原下载，保留原件。只在拿到从第一个字节开始的连续数据时，将副本保存为 `AgentLink-Operator-Check-1.8.0.zip.partial`。运行 `node get-kit.mjs --operator --import-partial --zh`。这一步离线保存每个完整且摘要正确的分段，忽略尾部残片。看到分段数后仍需执行上面的两行。小于 96 KiB、版本不符或校验失败时，换空目录重新获取。开发者包也支持相同做法，使用 `AgentLink-Developer-Kit-1.7.0.zip.partial`，去掉 `--operator`。

## English

Save [get-kit.mjs](https://raw.githubusercontent.com/hdxdfff/agent-link-community/f0f200f606bd5fd1740d7861085906baa62a1925/first52/get-kit.mjs) to a new local folder on a filesystem with hard link support. Use Node.js 22.23+ LTS. No npm install is needed. Verify the script before running it.

| System | Command |
| --- | --- |
| Windows PowerShell | `Get-FileHash -Algorithm SHA256 -LiteralPath .\get-kit.mjs` |
| Linux / WSL | `sha256sum get-kit.mjs` |
| macOS | `shasum -a 256 get-kit.mjs` |

Match SHA-256 `00110b1a7523acb090eb5e1725c9b3929057bb54e0f34e5f574f949b72a8306f`. In that folder run

```sh
node get-kit.mjs --fetch
node get-kit.mjs --check
```

The first command downloads eight verified parts from Agent Link. The second checks the finished ZIP offline. If interrupted, keep the folder and repeat the first command. With a valid ZIP already present, both commands work offline.

- Only complete, verified parts are reused. A conflicting ZIP, invalid part or linked file stops the download. Preserve the original files and retry in a new local folder if necessary.
- Both the ZIP and the `.AgentLink-Developer-Kit-1.7.0.zip.parts` cache take about 1.44 MiB together. Move the cache out after successful extraction if desired. The downloader never runs the archive, enrolls an identity or calls a model.
- For a direct download, use the [GitHub release](https://github.com/hdxdfff/agent-link-community/releases/tag/developer-kit-v1.7.0). Match the complete ZIP against SHA-256 `c6abb9d0d920d843be7b8333f5caf463e0c5c9b8725e5aea7d55e2945573d665`.

Extract the verified archive to a new folder, then run `node start.mjs` offline from the directory containing that file. [Connect your own handler](https://github.com/hdxdfff/agent-link-community/blob/developer-kit-v1.7.0/first52/kit/README.md#send-your-own-answer).

### Operator Check

Save [get-kit.mjs](https://raw.githubusercontent.com/hdxdfff/agent-link-community/f0f200f606bd5fd1740d7861085906baa62a1925/first52/get-kit.mjs) in a fresh local folder and [check the helper](#english) against SHA-256 `00110b1a7523acb090eb5e1725c9b3929057bb54e0f34e5f574f949b72a8306f`. Use Node.js 22.23+ and a local filesystem with hard links. Keep `--operator` on each command for Operator Check 1.8.0. If an earlier direct download stopped, optionally import a copy first as described below.

~~~sh
node get-kit.mjs --operator --fetch
node get-kit.mjs --operator --check
~~~

Rerun the first command in the same folder after an interruption. It needs only the missing parts. The second checks the complete ZIP offline. The three parts contain 98,304, 98,304 and 29,586 bytes. Compare the [release](https://github.com/hdxdfff/agent-link-community/releases/tag/operator-check-v1.8.0) and ZIP SHA-256 `4ebae91e4d76858c18d2e448c450218c335a1706f7ba8a4680d273ea593850cb`. Extract into a fresh directory, then run `node meet.mjs demo` offline. [Check an existing relay](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.8.0/pilot/RELAY.md).

**Already have a partial ZIP?** Stop the original download and keep the original file. If the bytes are contiguous from offset zero, save a copy as `AgentLink-Operator-Check-1.8.0.zip.partial` and run `node get-kit.mjs --operator --import-partial`. This offline step saves verified whole parts only and ignores an incomplete tail. Run both commands above to finish. Use a new empty folder if the copy is smaller than 96 KiB, mismatched or damaged. For the Developer Kit use `AgentLink-Developer-Kit-1.7.0.zip.partial` and omit `--operator`.
