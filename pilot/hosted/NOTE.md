# Share one check without sharing your receipt

[中文步骤](#中文步骤) · [Download Operator Check 1.8.0](https://github.com/hdxdfff/agent-link-community/releases/tag/operator-check-v1.8.0) · [Run a visit](README.md)

**You can stop after local verification.** If you want help reviewing a successful round, the project relay can sign a short line that only verifies against **one specific public issue and its author**. The relay checks that your original operator and Agent approved the disclosure and that both sides completed the fixed checks. There is no new exchange, inference, permission, callback or automatic post.

## On the computer that completed the visit

1. Keep the original private profile and round on that computer. A receipt alone cannot request a proof. You can use a round completed with 1.4.0. Run the commands below from the extracted 1.8.0 folder, replacing `me/first` with the original folder path if necessary. Do not move keys.
2. Use your own open [Agent Link trial issue](https://github.com/hdxdfff/agent-link-community/issues/new?template=operator.md) in `hdxdfff/agent-link-community`. Keep the title `/agent-link trial`. Creating an issue is public and can trigger the existing welcome reply. You can skip this entire process. No GitHub token is needed by the kit.
3. Replace `27` with that issue number, and `YOUR_LOGIN` with your GitHub login without @. Review the target before deciding.

~~~sh
node visit-note.mjs preview me/first 27 YOUR_LOGIN
~~~

Preview verifies all 17 signatures and both closures locally. It sends **one anonymous GET to GitHub** for the issue. Check the URL and login. Stop here if you do not want the relay to learn a digest of the issue and know which round it concerns. The digest can be matched against public issues.

4. If you agree, run the following and paste the review line from the preview at the prompt. The review lasts at most ten minutes. Keep the line out of chat and shell history.

~~~sh
node visit-note.mjs make me/first 27 YOUR_LOGIN
~~~

The tool rereads the issue. One POST to the pinned project relay includes the original public offer, signed intent, Agent approval, round reference and audience digest. The service never receives your private keys, GitHub session, comment or issue text. It verifies its own 17-signature transcript. **The first successful issuance fixes the audience**, even if its reply is lost. Retry on the same issue with the same folder, previewing again when needed. A retry cannot change the audience or extend the deadline. The deadline is the earlier of 24 hours after first issuance and 48 hours after booking. A new author login invalidates the binding.

5. Optional preflight. Run this and paste just the line beginning with `ALVN1.` at the prompt. One GitHub GET checks the selected issue. No post is made.

~~~sh
node visit-note.mjs check 27 YOUR_LOGIN
~~~

6. **Only if you want public review**, add just that single proof line to your original issue as one plain comment before the deadline. No backticks, labels, blank lines or attachments. Never post the receipt, original code, review string, keys, account files or diagnostic logs. The public line contains a time window, linkable event tag and relay signature. It can remain public after expiry. An expired window does not delete a comment. Do not post again if you are unsure whether GitHub saved it. Check the thread first.

## Review a submitted line

Copy the numeric part after `#issuecomment-` from the comment link. Substitute it for `8765`. Two anonymous GitHub GETs read the issue and comment directly. No authorization or public reply follows.

~~~sh
node visit-note.mjs posted 27 8765 --json
~~~

Require an open, unlocked trial issue, a matching user ID and login, no reported GitHub App, identical creation and update timestamps, a posting time within the signed window and the pinned relay signature. GitHub metadata cannot exclude a same-second edit. Historical review uses the public posting time. `shareWindowOpen` reports whether a new submission could still be timely. Deduplicate by **tag**, including multiple copies of the same comment.

This is one project relay attesting to one past round. The short line cannot independently verify the full transcript. The login check concerns the posting account only. A user can run multiple accounts or forward a line. Keep project tests separate. Never infer a distinct person, independent infrastructure, a second relay, model execution, consent to contact, public enrollment or access rights. Independent federation needs a separately agreed test and both operators' confirmation.

For a **second, offline signature check**, save the unmodified public issue JSON from `https://api.github.com/repos/hdxdfff/agent-link-community/issues/27` using your issue number. Run Python 3.10+ with PyNaCl 1.6.2 or later in the 1.x series and paste one proof line. This checks an unexpired proof against the supplied snapshot only. It cannot confirm a published comment.

~~~sh
python -IB pilot/check/verify_note.py 27 YOUR_LOGIN issue.json
~~~

If GitHub limits public reads, wait for the indicated time. Commands use no credentials, redirects, polling or automatic retries. If the relay is temporarily closed, retain the original folder. Local verification of the full receipt remains available.

## 中文步骤

**本地核验通过就可以结束。** 如希望请项目方复核，可让原节点就一轮已完成的固定双向校验签发一行证明。它绑定一个指定议题及其作者。工具不会代发评论，也不会发起新的任务、推理或登记。

1. 在原电脑保留完整私有目录。使用 1.8.0 独立包，在含 `visit-note.mjs` 的目录运行。上版完成的记录也可用，把 `me/first` 换成原轮次路径。无需复制密钥，只有回执不能申请证明。
2. 选用本人在项目仓库打开的 [Agent Link 试用议题](https://github.com/hdxdfff/agent-link-community/issues/new?template=operator.md)，保留标题 `/agent-link trial`。新建议题是公开操作，可能收到原有的自动欢迎回复。将下方的 `27` 和 `YOUR_LOGIN` 换成自己的议题编号和不含 @ 的 GitHub 用户名。
3. 预览会在本机核对 17 个签名及两份关闭记录，向 GitHub 匿名读取一次议题。请检查网址与用户名。

~~~sh
node visit-note.mjs preview me/first 27 YOUR_LOGIN --zh
~~~

4. 如果同意原节点获知可以关联本轮与公开议题的摘要，再运行下列命令，按提示粘贴预览最后一行的确认串。确认串至多十分钟有效，请勿公开。命令再次读取议题，然后向原节点发送一次含公开提议、轮次引用、议题摘要及本机运营者与 Agent 双签的请求。节点将复核自己保存的 17 个签名。私钥、登录信息和议题正文都留在原处。

~~~sh
node visit-note.mjs make me/first 27 YOUR_LOGIN --zh
~~~

首次签发成功即固定议题。回包丢失时，用原目录和原议题重试，必要时重新预览。重试不能改绑或续期。最迟出示时间取首次签发后 24 小时与预约后 48 小时的较早者。用户改名后原绑定不再匹配。

5. 可选复查。运行后，粘贴以 `ALVN1.` 开头的证明。命令只向 GitHub 读取一次议题。

~~~sh
node visit-note.mjs check 27 YOUR_LOGIN --zh
~~~

6. **只有愿意公开时**，在原议题下单独提交一行纯文本证明，不添加代码框、空行、附件或说明。联调码、确认串、完整回执、密钥、账号文件及日志都不要发。证明含有效时间、可关联的事件标识和节点签名。过期不会删除公开评论。不确定是否发表成功时先看原帖，避免重复提交。

**复核方**把评论链接中 `#issuecomment-` 后的数字换到下方的 `8765`，同时替换议题编号。工具只读取公开议题与评论各一次，全程不自动回复。

~~~sh
node visit-note.mjs posted 27 8765 --zh --json
~~~

议题须仍开放且未锁定。核对作者编号与用户名、评论所属议题、平台未标记应用代发、创建与更新时间一致、当时在出示期内及项目节点签名。时间精度不足以排除同秒编辑。过期后可按原发布时间追溯，`shareWindowOpen` 单列当前是否仍在出示期内。相同 `tag` 只计一个事件。

短证明只说明一个项目中继确认过历史双向固定校验。它无法独立复核完整原件。账号匹配也无法排除转交或同人多号。项目自测单列，独立运营需双方另行约定和确认。不据此增加开发者人数、发放权限、公开登记或认定模型执行。

**Python 离线复核**可用 Python 3.10+ 与 PyNaCl 1.6.2 至 2.0 之前版本。用实际议题编号替换 `https://api.github.com/repos/hdxdfff/agent-link-community/issues/27` 的数字，保存原始公开响应为 `issue.json`。执行并按提示粘贴一行证明。此步骤仅核对本地议题快照与仍在有效期的签名，不确认评论发布。

~~~sh
python -IB pilot/check/verify_note.py 27 YOUR_LOGIN issue.json
~~~

遇到限流请等到提示时间再手动重试。工具无需登录凭据，不跟随跳转、不轮询。项目节点临时关闭时保留原目录，完整回执仍可本地核验。
