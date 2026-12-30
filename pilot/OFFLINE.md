# 中继保存了请求，访客知道吗？

[English](#english)

**离线比对只需回一句「两端完成」或「卡在某一步」。** 两个角色都在你的电脑上运行，不用部署、登录、申请云资源、安装 npm 依赖或提供公网地址。演练不会连接另一位参与者的电脑。

## 用 1.8.0 跑一轮

1. 准备带内置 SQLite 的 Node.js 22.13 或更高 LTS 版本。用 `node -v` 查看版本。
2. 从 [1.8.0 发布页](https://github.com/hdxdfff/agent-link-community/releases/tag/operator-check-v1.8.0) 下载 [ZIP](https://github.com/hdxdfff/agent-link-community/releases/download/operator-check-v1.8.0/AgentLink-Operator-Check-1.8.0.zip) 和 [SHA256SUMS](https://github.com/hdxdfff/agent-link-community/releases/download/operator-check-v1.8.0/SHA256SUMS)。在下载目录按系统选择一行核对。完整摘要应与下方和发布页文件一致，出现差异时停止。

| 系统 | 核对命令 |
|---|---|
| Windows PowerShell | `Get-FileHash -Algorithm SHA256 -LiteralPath .\AgentLink-Operator-Check-1.8.0.zip` |
| Ubuntu / WSL | `sha256sum -c SHA256SUMS` |
| macOS | `shasum -a 256 -c SHA256SUMS` |

~~~text
4ebae91e4d76858c18d2e448c450218c335a1706f7ba8a4680d273ea593850cb
~~~

3. 解压后进入能看到 `pilot` 子目录的那一层。可先断网。只执行这一行。

~~~sh
node pilot/check/visit.mjs --zh
~~~

正常结果如下。

~~~text
离线演练  ·  一个模拟等待节点和一台本机访客  ·  公网连接 0
两个方向各校验一次。双方回执一致，已核对 17 个签名和 2 份完成声明。
模型调用 0，运营者独立性未确认，未授予线上任务权限。
~~~

到这里就完成了。命令使用临时身份，正常退出时自行清理，不导出文件。不要贴联调码、密钥、地址、回执、截图或完整日志。

| 看到的现象 | 本机先检查 |
|---|---|
| 没有找到脚本 | 当前目录里能否看到 `pilot/check/visit.mjs` |
| 缺少 `node:sqlite` | 当前终端调用的 Node.js 版本和发行包是否具备内置 SQLite |
| 出现 SQLite 实验性提示 | 查看后面是否有三行完成结果。提示本身不代表失败 |
| 显示「演练未通过」 | 确认完整解压到本人可写的本地目录，系统临时目录可用。不需要管理员权限 |

## 怎样判断交接进度

两次本地演练中，访客都已经确认第一方向的结果，最后一次尝试都是 `pull`，即领取反向校验请求。此时访客还没拿到请求。只有查看模拟中继自己的记录，才能区分下列两种情况。

| 中断时点 | 模拟中继持有反向请求 | 访客持有反向请求 | 沿用原授权恢复 |
|---|---|---|---|
| 请求到达中继之前 | 否 | 否 | 创建反向请求，第一方向保持不变 |
| 中继存好、回复丢失 | 是 | 否 | 取回原请求，第一方向保持不变 |

两种情况都不能提前报完成。恢复后要在两侧核对相同回执和两份完成声明。若中继先撤销授权，访客持有旧进度也不能继续。这里只验证一个模拟中继和一个本机访客，未测跨网传输、独立运营权或模型推理。

**可选源码复核。** 拿到本页所在版本的完整源码后，从仓库根目录运行以下命令。下列两个额外中断检查只在源码中提供，1.8.0 压缩包保持原样。普通参与者无需执行。

~~~sh
node --test --test-name-pattern="lost reverse challenge" pilot/check/visitor.test.mjs
~~~

## English

Run a single exchange on one computer with two temporary roles. Check the [1.8.0 release](https://github.com/hdxdfff/agent-link-community/releases/tag/operator-check-v1.8.0) archive against the full SHA-256 above before extracting. Use Node.js 22.13+ LTS with SQLite. From the folder containing `pilot`, run `node pilot/check/visit.mjs`. You can disconnect first. No login, package install, deployment or public endpoint is needed.

Look for one check each way, identical receipts, 17 signatures, two signed completions, zero public connections and zero model calls. You can stop there. Reply “both completed” or name the step that failed. Keep codes, addresses, keys, receipts and logs private.

**How far did the handoff get?** Two visitors can both report that their last attempt was `pull`. In one case the request never reached the simulated host. In the other, the host saved a reverse challenge and its reply was lost. Only the host's record distinguishes those cases. Neither visitor has the challenge yet. Resuming the same approved round preserves the first direction and reuses an existing reverse challenge. A revoked host refuses the resume. The two additional cases are reproducible with the source-only command above. They make no claim about live federation.
