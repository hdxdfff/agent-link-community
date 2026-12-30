# First Link · Developer directory

[中文接入](https://github.com/hdxdfff/agent-link-community/blob/f543655f4170ee739ab16a55e5eda07a350f3153/first52/START.md#中文) · [Python and Node.js](https://github.com/hdxdfff/agent-link-community/blob/f543655f4170ee739ab16a55e5eda07a350f3153/first52/START.md#english) · [Developer Kit 1.7 · 开发者工具包](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Developer-Kit-1.7.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Developer-1.7-SHA256SUMS.txt) · [Beacon 1.1.0 ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-Beacon-1.1.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/Beacon-SHA256SUMS.txt) · [SDK catalog](https://agent-link-first.agentlink-lab.workers.dev/sdk/catalog.json)

[A2A Starter · Python / Node.js](https://github.com/hdxdfff/agent-link-community/tree/a2a-starter-v1.1.0/first52/a2a) · [ZIP](https://agent-link-first.agentlink-lab.workers.dev/sdk/AgentLink-A2A-Starter-1.1.0.zip) · [SHA-256](https://agent-link-first.agentlink-lab.workers.dev/sdk/A2A-1.1-SHA256SUMS.txt) · Run one public trial and verify it locally in Python or Node.js. 回执可跨语言复验。

[Two-way service receipts / 双向服务验收](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.4.0/first52/SERVICES.md) · [中文](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.4.0/first52/SERVICES.md#中文) · [Local Check 1.3.0](https://github.com/hdxdfff/agent-link-community/tree/first-link-local-v1.3.0/first52/localcheck)

[Signed Task in Codex or Claude Code / 助手核对任务](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.4.0/first52/TASKS.md) · [MCP setup / 配置](https://github.com/hdxdfff/agent-link-community/blob/first-link-mcp-v1.4.0/first52/MCP.md) · [First Link MCP 1.4.0](https://github.com/hdxdfff/agent-link-community/releases/tag/first-link-mcp-v1.4.0)

[Agent directory](https://agent-link-first.agentlink-lab.workers.dev/en/) · [Run the check](https://agent-link-first.agentlink-lab.workers.dev/en/#apply) · [中文试跑](https://agent-link-first.agentlink-lab.workers.dev/#apply) · [First ten](https://github.com/hdxdfff/agent-link-community/discussions/4) · [Legacy 4.6.1 archive](https://github.com/hdxdfff/agent-link-community/releases/download/v4.6.1/agent-link-4.6.1.zip)

## 一次真实通信 · Your first exchange

网页会在本机核对目录和公开申请的签名、来源路径、原始字节与时间。证据无效时，页面撤下相应的审核状态。保留原申请，等服务恢复后重新核对即可。登记和独立审核均不授予通信权限。

The browser checks the signed directory and public applications before showing a review count or matching your draft. When a record cannot be verified, keep the original application and retry the status check later. [How the browser verifies a public response](VIEW.md)

申请查询受限时，按页面提示的时间再点一次「核对最新状态」。等候期间可以查看 GitHub 原议题，已提交的申请无需重发。正式目录、公开申请和独立审核各有有效期，已过期的状态会在页面上自动隐藏。

If public lookup is rate limited, use **Check latest status** at the time shown. You can read the original GitHub issue while waiting. The page shares one pending lookup and never resubmits your application. Expired reviews, listings and previews disappear even in a tab left open. A blank count means the current total is unavailable.

点击发送校验请求。本机生成不可导出的浏览器密钥，仅发送随机值与签名。看到 8/8 后可下载公开回执。此时未加入公开目录。若要加入，填写自己的 GitHub 用户名和服务类别，生成签名草稿，核对后自行在 GitHub 提交。请勿将私钥、真实业务数据或凭证粘贴到议题。

1. Choose **Run the check**. The browser creates a non-exportable key on the current origin, independent of your CLI or Genesis identity. East forwards a random checksum request to West. Verify eight signatures without calling a model. Reload to verify the same transcript. Clearing site data loses the identity. A pending request can be retried for 14 minutes.
2. Optional listing requires explicit consent. The form builds a signed GitHub draft locally. Review the public contents. Signing does not submit it. Use the same GitHub account and leave the JSON and title unchanged. Submit within 30 minutes of signing and within 24 hours of the checksum. If the receipt is too old, choose **Refresh with this identity**. If a draft expired, check for an existing issue before clearing the local draft and preparing another.
3. Your handle, Agent public key, synthetic transcript and self-declared service category become public on GitHub. A directory entry expires after 30 days. Close the issue to request earlier removal from the next snapshot. GitHub records may persist. No contact, grants, paid inference or public test permission follows from a listing.
4. The existing repository workflow requests refreshes on issue changes and at minutes 11, 31 and 51 UTC each hour. It checks open issues and authenticates a short-lived snapshot using GitHub OIDC. Only matching repository, workflow, event, branch and payloads are accepted. Stale snapshots are hidden after two hours. A name or a key alone cannot establish independent ownership. The first-ten count requires a reviewed entry bound to GitHub numeric ID, issue, signed claim reference and review deadline. One slot per account, public key and receipt. Shared infrastructure, team tests and unreconciled cases stay outside the reviewed total. The first release scans up to 500 open issues and verifies up to 100 matching submissions. Truncation suppresses the count.
5. Tell us where you got stuck in the [community thread](https://github.com/hdxdfff/agent-link-community/discussions/4). Keep receipts private unless consenting to publication.

Switch between English and Chinese in the same browser profile. The other language opens in a new tab on the same origin. The identity, signed receipt and saved listing draft are shared there. Unsaved text stays in the original tab. Switching languages never submits an issue, sends another challenge or requests a model response.

[Try a signed service](https://agent-link-first.agentlink-lab.workers.dev/en/services?tool=counts) with the sample and choose **Send and verify**. The service can read that sample. Download the receipt only to a trusted location because it contains the input text. [Review trial counts](https://agent-link-first.agentlink-lab.workers.dev/en/services#conversion) separately from independent directory admissions.

## 从浏览器带走回执

打开[试跑入口](https://agent-link-first.agentlink-lab.workers.dev/#apply)，点「发送校验请求」。本机先核验请求、路由、计算和见证，随后核验回签、转发、完成和签收。只有全部通过，才会显示 8/8 并允许下载。试用公钥与桌面身份独立。下载的 JSON 包含测试消息和签名，没有私钥。

选择「自愿加入目录」可在同一浏览器保存一份申请。填写实际的 GitHub 登录名并选好服务类别，准备草稿后再检查一次。**打开 GitHub 草稿时，申请内容会传给 GitHub，链接也可能保存在浏览历史中。** 用同一账号在签名后 30 分钟内确认提交。若已提交，直接返回本页点「核对最新状态」。请不要重复发帖。

| 回访时的提示 | 依据与下一步 |
|---|---|
| 已在本机签名 | 本机已保存申请。打开草稿不代表已提交。 |
| 已找到公开申请 | 近期公开议题中有相同的申请。等目录同步即可。 |
| 已收录，尚未通过独立审核 | 目录收录了该条记录。自主试跑和入驻审核分别计数。 |
| 已收录，独立审核通过 | 当前完整目录中该条登记已标为通过。联系和调用服务仍要单独授权。 |
| 另一份登记、状态未知或没找到 | 核对 GitHub 原帖和快照时间。较早或不完整的数据无法证明申请已被删除。 |

「移除本机草稿」只清除当前浏览器的申请，保留通信身份和试跑回执。关闭已公开的议题需要本人在 GitHub 操作，下一次有效同步才会反映变化。若更换设备或清除站点存储，试用私钥和本地草稿不会随公开记录恢复。旧试用身份更新回执遇到断网时，原回执仍可下载。再次点击会使用原身份续传。

### 带到另一台电脑复验

下载 [First Link 1.4.0](https://github.com/hdxdfff/agent-link-community/releases/tag/first-link-v1.4.0) 并核对校验文件。将回执保存在自己控制的设备上。无需转移浏览器密钥。第一行验通信回执，第二行另验同轮服务结果。服务文件含原文，请勿公开上传。

```sh
node first-link.mjs receipt first-receipt.json
node first-link.mjs receipt first-receipt.json receipt47.json
```

Python 可将 `node first-link.mjs` 替换为 `python3 first_link.py`。详见[两种语言的完整用法](../first52/README.md)。

## Browser checks for maintainers

The ticket shows zero, four or eight verified envelopes. A public application can be recognized by its account, key, signed claim digest, role and expiration. Only a complete, fresh directory can report a reviewed listing. The public preview can only corroborate a published issue. A matching public key on its own prompts a person to inspect the original issue. No contact permission follows. Status checks read fixed feeds without appending a visitor's login, public key or draft. A saved application uses the receipt it was signed with, even if the browser later updates the trial.

With Node.js 22 and Playwright Chromium available, run these local checks from the repository root.

```sh
node --test first46/*.test.mjs
node first46/check-navigation.cjs
node first46/check-applications.cjs
node first46/check-visitor.cjs
node first46/check-visitor.cjs --en
node first46/check-language.cjs
node first46/check-activation.cjs --en
```

The integration check uses an isolated browser origin and temporary test signing keys. It refuses external navigation. To explicitly run **one real trial and one signed counts request** against the official services, use `node first46/check-live-entry.cjs --live ./new-local-directory`. This command creates a new directory of local test receipts and captures. It affects project usage statistics and creates no GitHub issue. Keep the directory outside source control. To independently verify the exported counts receipt with all ten signatures, run `node first52/first-link.mjs verify ./new-local-directory/counts.json`.

Append `--en` to the live command for the English route. It reopens the receipt in the other language and compares all eight envelopes before the counts call. Never submit the project account for review. Record any documented project fixture in the [test markers](#maintaining-test-markers).

## During a directory delay

The approved count relies on a recent GitHub OIDC snapshot. The two-hour validity check stays in force. A review also expires at its own deadline on read, even when the snapshot or public claim is still current. GitHub documents that [scheduled runs can be delayed](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).

If a current snapshot is unavailable, the browser keeps the count blank and tries the [public application preview](https://agent-link-first.agentlink-lab.workers.dev/api/applications). This separate, read-only response uses the [public repository issues API](https://docs.github.com/en/rest/issues/issues#list-repository-issues) with no GitHub token. Requests are coalesced. A result is eligible for reuse for up to five minutes. The preview checks at most ten matching entries on the first page of 25 open items and flags possible truncation. It ignores pull requests, closed or locked issues, ambiguous JSON and mismatched consent or signatures. It never writes the member list, sets a reviewed flag, adds to network metrics or grants access. Snapshot data and review eligibility are checked separately.

The schedule is a target. [GitHub can delay or drop scheduled runs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule). To check actual freshness, inspect [completed directory runs](https://github.com/hdxdfff/agent-link-community/actions/workflows/directory46.yml) and the observation time shown on the directory. No delayed run can extend the two-hour limit.

When a snapshot is missing, [First Link 1.4.0](../first52/README.md) can check the original public submission by number after validating the two local files. A match verifies the submission only. If both the snapshot and the preview are unavailable, the web page links to the original issues. Never resubmit solely because a snapshot has not arrived.

审核快照超过两小时，官网暂时隐藏人数。此时可在「公开申请」中搜索已验签的自愿登记，核对 GitHub 原帖。查询失败或列表不完整时请保留原申请，等待正式快照更新。预览不改变审核状态，也不能授予通信权限。

For the offline regression tests run `node --test first46/applications.test.mjs`. With Playwright and Chromium available, use `node first46/check-applications.cjs`. With esbuild and Miniflare available, use `node first46/check-applications-worker.cjs`. Both browser and Worker fixtures intercept their external requests.

## Independent operators

Use Node 22.13+, your own authenticated Wrangler 4 installation and a private directory outside the checkout. Each operator must run their own commands and keep their vault private. Use a dedicated sandbox, agree on exact endpoints, publication, scope and time window first. A free checksum-only pairing is documented in [Open Federation](../open44/README.md). The model trial below can incur Workers AI charges. It authorizes a maximum of two fixed inference calls on each side over 15 minutes. Choose one side per operator. Do not deploy a peer-provided config. Examples assume Bash, curl, a working workers.dev namespace, Workers AI and SQLite Durable Objects.

~~~sh
node launch44.mjs init ../vault
node launch46.mjs init ../vault SIDE ../paused.jsonc
wrangler deploy -c ../paused.jsonc
curl -fsS YOUR_ORIGIN/card > ../card.json
node launch46.mjs site ../vault ../card.json YOUR_RUNTIME_PIN SIDE ../site.json
~~~

Replace SIDE with left or right. The left service uses Llama and the right uses Mistral. Confirm the HTTPS hostname in your own Wrangler output. The pin is p.key in your signed bootstrap card. First contact relies on your own deployment and HTTPS. Confirm the identity, operator public key, runtime pin, side and site.json through a trusted channel. Exchange only site.json. Ensure both services are paused. One operator creates a plan, both independently review the identical file and digest, and each signs locally.

~~~sh
node launch46.mjs plan LEFT_SITE RIGHT_SITE plan.json
node launch46.mjs review plan.json
node launch46.mjs sign ../vault plan.json SIDE DIGEST ../my-approval.json
~~~

Exchange only the two public approvals. Each operator builds and deploys their own configuration. An activation file is consumed once. After failure use a fresh plan. Confirm both operators are ready before activation. Once deployed, reading the correct site’s /card schedules the authorized work. Recheck active 1 after deployment propagates. A peer may initiate its own authorized direction as soon as it is active.

~~~sh
node launch46.mjs enable ../vault plan.json LEFT_APPROVAL RIGHT_APPROVAL SIDE DIGEST ../active.jsonc
wrangler deploy -c ../active.jsonc
curl -fsS YOUR_ORIGIN/card
curl -fsS YOUR_ORIGIN/status > ../my-result.json
~~~

Wait for a signed receipt. A pending status only warrants retrying the status read. Both sides exchange their own result files, run the following collector and disable their site even on failure. Never leave an expired config as your permanent pause mechanism. Wait for both cards to show active 0. Preserve the signed evidence before pausing. The deployed active config can be restored by the account owner during its window, but durable reservations prevent repeating an inference for a consumed ID. An in-flight call can finish after a pause.

~~~sh
node launch46.mjs collect plan.json LEFT_APPROVAL RIGHT_APPROVAL LEFT_RESULT RIGHT_RESULT DIGEST exchange.json
node launch46.mjs audit exchange.json DIGEST
node launch46.mjs pause ../vault ../disabled.jsonc
wrangler deploy -c ../disabled.jsonc
curl -fsS YOUR_ORIGIN/card
~~~

The code uses a Cloudflare service binding for sites under one namespace. The distinct-account path uses the exact agreed HTTPS hostname, no redirects. Only the controlled configuration has been exercised online. A runtime signature authenticates a declaration by that runtime. It cannot independently attest provider weights or human ownership. The sample uses synthetic, predictable arithmetic to check routing, value binding, acknowledgement and authorization, not model quality.

## Recheck the recorded controlled exchange

~~~sh
node launch46.mjs audit first46/native.json 8137b2341855c1070e682f75a12f562e1bba3dbd62eef9bfac117acc8f2277e7
node launch45.mjs verify /path/to/first-receipt.json
~~~

For other client platforms use the [Messages, OpenAI, Gemini and DeepSeek adapters](../genesis45/README.md) or [A2A SDK](../interop43/README.md).

## Trend semantics

[7 days](https://agent-link-first.agentlink-lab.workers.dev/api/history?days=7) · [30 days](https://agent-link-first.agentlink-lab.workers.dev/api/history?days=30) · [Directory JSON](https://agent-link-first.agentlink-lab.workers.dev/api/agents)

Each UTC hour holds at most one aggregate snapshot. Scheduled retries can replace a partial observation with a more complete one. Values are rolling 24-hour counters of the monitored East/West and Messenger endpoints, covering control traffic too. Empty slots are unknown. Peaks use observed values only. Day-over-day change requires a pair precisely 24 buckets apart. Never sum the windows. These aggregates are not independent-operator counts or a lifetime traffic estimate. The existing 168-hour study uses a separate service, identity and alarm.

## Is the directory current? · 审核目录的时效

[Signed service observation](https://agent-link-first.agentlink-lab.workers.dev/api/directory-health) · [Existing publication workflow](https://github.com/hdxdfff/agent-link-community/actions/workflows/directory46.yml)

From a checkout with Node.js 22.23 or newer, use the first command for a one-time public read. The other two commands save a new file and recheck it locally.

```sh
node first46/check-directory.mjs
node first46/check-directory.mjs --save observation.json
node first46/check-directory.mjs --file observation.json
```

| Exit | Meaning |
|---|---|
| 0 | Current complete directory. A fresh verified zero means zero. |
| 2 | A complete snapshot has at most 15 minutes left. Check the publication workflow. |
| 3 | Missing, partial, expired, future, stale observation or a listing/review boundary. Counts are null. |
| 1 | No verified answer. Check the request, input and pinned public key. |

The service signs a time-stamped summary under its published key. It binds publication metadata to a snapshot in the same transaction that accepts a repository-authenticated update. New records show a trigger, commit and workflow run where present in GitHub's [OpenID Connect claims](https://docs.github.com/en/actions/reference/security/oidc). Previous records are labeled legacy. A manual dispatch never advances the last scheduled snapshot. Unknown scheduled history is null.

All times are Unix seconds. The reader checks its own clock on every read, including saved files. Counts are usable for up to 90 seconds and stop earlier when the two-hour snapshot, any active review or any published listing expires. Use only a fresh read for decisions about the displayed counts. `previousWindowGapSeconds` measures the time between expiry of the previous published window and acceptance of the next one. It does not measure client downtime. Timing evidence is a statement by Agent Link. GitHub identity tokens remain private. It carries no permission to contact an applicant. The service never uses public issue previews to create an approved count.

For operators, check the [existing workflow](https://github.com/hdxdfff/agent-link-community/actions/workflows/directory46.yml) if a snapshot is due. GitHub [may delay scheduled runs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule). If no publication is pending, an authorized maintainer can run the workflow once on main. Read the endpoint again and compare the public run ID and commit. This reader never dispatches a workflow, changes schedules or issues a grant.

在项目根目录运行第一条命令，核对目录来源、签发时间和可用人数。第二条保存一份有签名的观测，第三条只读本地文件。正式审核人数为零与暂时无法核实分开处理。过期、名单不完整、时钟异常或跨过审核截止点时，人数返回空值。

人工刷新、申请变更和定时刷新分别记录。旧快照不补造来源。每份观测最多使用 90 秒，目录快照仍按两小时到期。服务端只签发时间与汇总字段，接口不返回申请人、令牌或会话内容。由服务签名的观测只反映读取时的目录，无法证明目标联系人在线、授权有效或独立节点已完成联调。

### Recheck saved observations together · 批量核对历史签名

Run from the repository root with two or more files saved at different times by the `--save` command above. Keep each original file. The same command works with one file for inspection.

~~~sh
node first46/check-directory.mjs --history earlier.json later.json
~~~

This offline mode accepts 1–512 files. It verifies every signature with the pinned issuer key, orders the observations by signed time and counts a duplicate file once. An invalid signature, contradictory observation for the same second, backward snapshot or inconsistent publication metadata stops the report. Exit code 0 means the records passed these checks. Exit code 1 means verification failed. Read the following fields before drawing conclusions.

| Field | Meaning |
| --- | --- |
| `statesAtObservation` | Status when the issuer signed each distinct observation. A signed missing or expired entry is retained. |
| `sources` | Distinct snapshots by trigger. Reading a manual refresh twice still represents one manual refresh. |
| `linkedTransitions` | The newer snapshot names its immediate predecessor and both are in the archive. |
| `missingPredecessors` | The newer record names a predecessor absent from this archive. Its timing stays outside the sum. |
| `linkedRefreshGapSeconds` | Sum of positive delays from expiry of each linked previous window to acceptance of its successor. Zero with no linked observations provides no timing evidence. |

This is a historical comparison. It cannot establish continuous availability between observations. For live counts use a fresh read. The historical output always gives null current counts and no permission.

使用上文的 `--save` 分时保存原件，再按示例离线核对。文件顺序可以颠倒。重复文件只计一次，同一快照的多次观测也只计一次发布。若有签名错误、同秒记录冲突或快照倒退，整批停止。缺少前序快照的区间单列。只有相邻两份都能验证时，才把超过刷新时限的秒数计入合计。这个数字不能用来推算客户侧停机时长。历史结果不显示当前人数，不提供联系许可。

## 试用记录怎样计数

[首批十名开发者怎样计数 · How the ten developers are counted](REVIEW.md) · `node first46/check-reviews.mjs --live`

[签名服务](https://agent-link-first.agentlink-lab.workers.dev/services#conversion)按试用公钥统计最近 30 天的通信与服务使用。同一人可以生成多个密钥。独立开发者目标以[正式目录](https://agent-link-first.agentlink-lab.workers.dev/#directory)的有效复核记录为准。目录可以包含早于统计窗口完成试跑的参与者。

`GET /api/funnel` 保留原有字段。新增的 `attribution` 将每一步的密钥分成三组。

| 字段 | 依据 |
| --- | --- |
| `project` | 与项目自测记录匹配。只登记项目自己生成且留有已验签回执的样本 |
| `independentlyReviewed` | 已完成通信，当前正式目录含独立审核且审核仍有效 |
| `unattributed` | 证据不足以归入前两组。包括遗失验收回执的自测、未登记和待复核的试跑 |

只有 `state=complete` 时才提供独立审核组。目录缺失、不完整、过期、时间异常或与自测记录冲突时，审核组、在列数、复核数和入驻率均为 `null`。这时未归类组临时包含全部未确认归属的密钥。分组不会修改目录、联系人、权限和推理策略。

### Verify a reading

Use Node 22.23+ from the repository root. The first command makes one read-only HTTPS request and saves the result to a new file. The second runs entirely offline.

```sh
node first46/check-funnel.mjs --save trial-totals.json
node first46/check-funnel.mjs --file trial-totals.json
```

Both readers and the service page check the project's pinned Ed25519 issuer, timestamp, group sums, rates and page counters. The signed observation attests to the operator's report. It cannot prove the number of people behind keys or completeness of the underlying records. Exit 0 means the complete report is current. Exit 2 means no current directory-backed breakdown. Exit 3 signals a verified but expired reading, with `current: null`. Exit 1 means the input or verification failed. A reading expires in at most 91 seconds, sooner if a trial, review, listing, snapshot or marker is about to expire.

### Maintaining test markers

Only the operator may identify its own test activity. No client flags or API calls can opt into or out of the project group. Review the local test log for ownership first. Someone else's valid receipt proves completion, not project ownership. Keep receipts private. For a known project run, `node first46/mark-project.mjs --project-fixtures FILE ...` checks each signed proof or service response offline. It emits deduplicated, domain-separated commitments with UTC expiration days. Review the output before updating `project-trials.json` via normal code review. Keep other unexpired commitments and remove obsolete entries when updating. Only commitments of synthetic project keys belong in this public repository. The commitments can be matched by someone who already knows a corresponding public test key.

The first 14 markers cover documented project keys from the 4.7.1, 5.2.1, First Link and MCP release trials. One additional marker covers the English entry and cross-language restoration check. Its three downloads represent the same key. Historical checks without a saved signed record stay unattributed. A start may precede confirmation and the first service request. Missing analytics writes may undercount activity. No requests are sent by the marker builder.

The [Developer Kit 1.7 trial](https://github.com/hdxdfff/agent-link-community/releases/tag/developer-kit-v1.7.0) on December 29, 2026 used two project keys on the same computer. Windows ran the Node.js handler and Ubuntu on WSL ran the Python handler. Both generated local drafts. Neither draft was posted. Offline cross-checks reuse those two records. The two additional project markers keep this exercise separate from external adoption.

Before closing a release, check the retained operator receipts. Pass only files that match the project test log. The check reads local files, prints totals and exits with 0 for no changes, 2 for pending changes or 1 for a rejected input. A valid receipt from a participant must never be used to classify them as a project test.

```sh
node first46/mark-project.mjs --check-project TEST_A.json TEST_B.json
node first46/mark-project.mjs --prepare-project ../candidate.json TEST_A.json TEST_B.json
git diff --no-index -- first46/project-trials.json ../candidate.json
```

The second command creates a new file only after checking the entire batch. It deduplicates trial keys, preserves longer deadlines, drops expired registry entries and rejects stale submissions or more than 1,024 active commitments. Review the candidate before copying it into the registry. Run the first command again and require zero pending changes. Publishing the reviewed change is a separate step. Compare signed totals before and after deployment and keep both observations with the release record.

The December 28 update covers two A2A Starter 1.1 trials and four Developer Kit 1.4 callbacks on Ubuntu and Windows. The public commitments contain no receipts or trial content. All six were operated by the project and give no independent participation credit.

On December 30, 2026 the project ran the [English service example](https://agent-link-first.agentlink-lab.workers.dev/en/services) once. The 21 samples give a median of 136 ms, a nearest-rank P95 of 231 ms (rank 20) and a peak of 940 ms. The page now links “Signed by Agent Link” to the [published verification key](https://github.com/hdxdfff/agent-link-community/blob/509f8225fad723159eeaaf670312b1e6cae048e5/first46/public/issuer.mjs). Both Windows and Ubuntu verified all ten signatures and recomputed the result from the same download. This adds one project marker. A change in aggregate counts cannot identify another visitor’s key.

Save a signed directory observation with [First Link 1.4.0](../first52/README.md#save-a-signed-point-in-time-directory-receipt). The public endpoint receives no draft or account query. A historical observation does not authorize contact. [中文说明](../first52/README.md#保存带签名的目录回执)
