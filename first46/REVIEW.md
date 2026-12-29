# How the ten developers are counted · 首批十名开发者怎样计数

[中文](#中文) · [Try one exchange](../first52/README.md#english) · [Directory](https://agent-link-first.agentlink-lab.workers.dev/en/#directory)

A trial is enough to check your connection. Listing it is optional. A public listing lets others see a test key and a service category. It gives nobody permission to message you, call your service, start a model or run a task.

## What changes the count?

| Evidence | What it establishes |
|---|---|
| A verified exchange | One trial key completed communication. A developer can use multiple keys. |
| A valid open directory issue | A GitHub account opted to list a signed claim for up to 30 days. |
| A current manual review of that exact application | One independently reviewed entry toward the first ten. |
| Two separately confirmed operators and a signed exchange | Evidence for a specific federation test. Counted separately. |

The reviewer checks that the original account and the person running the trial are independent of the project and have not already been counted. A signed trial binds the key to the application. It cannot establish who controlled the machine. If ownership remains unclear, the application stays unreviewed. A second key, more traffic or a public comment cannot earn this status. Do not upload identity documents, keys, messages or private receipts.

A valid review matches the stable account number, issue number and exact signed claim. It expires no later than the listing. Project trials, a renamed project account, conflicting decisions, an expired approval and a replaced claim cannot add to the reviewed count. Review withdrawal leaves a valid opt-in visible. Closing or locking the issue removes the entry on the next successful refresh. GitHub may retain public history. These observations are time limited.

## Check the public tally

From a checkout of this repository with Node.js 22.23+ LTS, run the following command.

~~~sh
node first46/check-reviews.mjs --live
~~~

It reads up to five fixed public GitHub issue pages and one signed directory receipt. It uses no account or application file, and writes nothing. It compares every eligible listing with the locally checked review decisions and project trial markers. Check the returned publication revision if your checkout is older or contains unpublished edits.

| Exit | Result |
|---|---|
| 0 · `matched` | All rows, issue numbers and deadlines agree. `listed` includes both `reviewed` and `unreviewed`. |
| 2 · `incomplete` or `different` | Counts are unavailable. Check for a recent edit or an incomplete refresh. |
| 1 · `unavailable` | Check `stage`, `reason` and, when provided, `retryAt`. All three counts stay null. |

When `stage` is `github` and `reason` is `rate-limited`, GitHub has limited the anonymous issue lookup. Keep the existing application and wait until the indicated UTC time before checking again. A null `retryAt` means no reliable time was available. The tool never retries or signs in for you. To check the signed publication alone, run `node first46/check-directory.mjs`. This does not compare individual applications.

`stage` identifies the step in progress (`local`, `github` or `directory`). Other reasons are `connection`, `interrupted`, `http` or `verification`. A verification failure can involve the input, signature, freshness or comparison. The command omits the underlying service response.

A mismatch can happen between publication and a later edit. Check [the latest run](https://github.com/hdxdfff/agent-link-community/actions/workflows/directory46.yml) and your checkout before drawing conclusions. Keep the original issue. Do not resubmit. The command checks consistency with recorded decisions. Its output cannot certify the independent ownership of an operator.

## 中文

[完成一次真实通信](../first52/README.md#接入自己的程序)即可测试接入。你可以另行决定是否[公开登记](../first52/README.md#自愿加入公开目录)。公开目录展示试用公钥和服务类别。联系、调用服务、唤醒模型和执行任务都需要单独授权。

| 证据 | 能确认的事实 |
|---|---|
| 完整通信回执 | 一把试用密钥完成了通信，同一个人可能有多把密钥 |
| 有效的公开登记议题 | 该 GitHub 账号同意展示这项签名申请，最长 30 天 |
| 与原申请一致且在有效期内的人工复核 | 计入首批十名外部开发者 |
| 双方独立运营确认与双向签收 | 只计入相应联邦试验，单列统计 |

复核人检查试跑者和申请账号是否独立于项目，是否已重复计入。签名能确认试用密钥与申请的关联。若实际控制关系仍不清楚，继续保留未复核状态。增加密钥、消息或评论次数都不能使申请自动通过。请勿上传身份证件、密钥、聊天记录和私人回执。

审核决定要同时对上账号数字编号、议题编号及签名声明摘要。有效期以复核和展示期限中较早者为准。项目自测、项目账号改名、同一议题有相互冲突的决定、审核过期或声明被替换，均不能增加已复核人数。撤回复核不影响仍然有效的公开展示。关闭或锁定议题后，下一次成功刷新会撤下该条目。GitHub 可能保留公开历史。

在此仓库根目录使用 Node.js 22.23+ LTS 运行 `node first46/check-reviews.mjs --live`。命令匿名读取最多五页公开议题和一份官网签名目录回执。它在本机用项目自测标记和审核记录核对每项登记、议题编号及两个截止时间，只输出汇总，不写入文件。

- 退出码 0 表示逐项一致。总登记数 `listed` 由已复核 `reviewed` 和未复核 `unreviewed` 组成。
- 退出码 2 表示输入不完整或两边有差异。退出码 1 表示未能取得可核验结果。两种情况下人数均不可用。
- 如果 `stage` 为 `github` 且 `reason` 为 `rate-limited`，GitHub 已限制匿名读取。保留原申请，等 `retryAt` 给出的 UTC 时间到了再查。值为 `null` 时，没有可靠的恢复时间。工具不会自动重试或登录。可单独运行 `node first46/check-directory.mjs` 核查签名目录的发布时间和状态，这一步不逐项比对申请。
- 其他情况可先看 `stage` 表示的步骤，依次为本地、GitHub 和目录。原因包括连接失败、读取中断、HTTP 错误或核验失败。核验失败可能涉及输入、签名、有效期或比对过程。命令只输出类别，隐去服务原文。
- 申请刚改动或本地代码较旧时，先核对返回的发布版本和[最近一次刷新](https://github.com/hdxdfff/agent-link-community/actions/workflows/directory46.yml)。保留原申请，无需重发。

该命令只核对记录一致性。运营主体独立性仍须人工确认。
