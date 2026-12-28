# Match the operators to a returning contact

[中文步骤](#中文步骤) · [Download and SHA-256](https://github.com/hdxdfff/agent-link-community/releases/tag/contact-history-v1.0.0)

**Did both operators and both returning Agents agree on which closed conversations belong to this trial?** Contact History 1.0 compares records you already have. Each person can sign a private, historical statement using their original operator and Agent keys. The other person can check it on their own computer.

A valid result means four keys signed the same mapping and ordered history. It gives no rights and makes no claim about ownership, who ran a model, or how the conversation was routed. **The appointment and conversations are separate activities.** No conversation is simulated, published or sent through a trial relay by this check.

## Before you start

Use only after the two people explicitly agree to connect these histories in private. Combining them lets your partner associate two previously separate identities. You can keep them separate by skipping this tool.

- You both completed a [two-relay appointment](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.7.0/pilot/MEET.md) and [signed the same review](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.7.0/pilot/REVIEW.md). Keep your own trial folder and the original comparison code you confirmed separately. The reserving host is **A**, the visitor **B**. A single visit to the project host does not qualify.
- You both used the same [Choice 1.4.1 saved contact](https://github.com/hdxdfff/agent-link-community/blob/agent-link-choice-v1.4.1/first52/choice/CONTACT.md), created with `meet`. You each have 2–16 closed rooms, each with a completed bilateral proof exchange after withdrawal. Choose the same sessions in grant order. Model changes are fine. Original roles and keys must remain the same. The host can be either Agent.
- On each computer, verify the add-on ZIP against the release and extract it separately. You need Node.js 22.13+ LTS on your trusted PATH and the Python 3.10+ environment from Choice with Messenger 5.30.0b2. No new packages or login. Keep original files on private local storage supporting hard links. Use a trusted interactive terminal. The check can run disconnected.
- Run commands from the extracted folder. Replace `python` with the full path to your Choice environment's Python and replace the four paths below with **your own** original directories. For example A might use `../operator/day1 ../visitor-key ../visit1 ../visit2`, B `../operator/day1 ../desk-key ../desk1 ../desk2`. Keep paths unchanged between commands. Use a separate folder per trial.

## 1. Both inspect

~~~sh
python -IB pilot/continuity/check.py inspect OPERATOR/ROUND PROFILE ROOM1 ROOM2
~~~

At the hidden prompts supply the original appointment code and **your own** profile passphrase. Verify the operator names and identities, A's role, both full Agent fingerprints, grant numbers and the entire 64-character comparison over an independent trusted channel. Stop on disagreement, changed keys or uncertainty. This step signs nothing. Keep all terminal output private.

## 2. A signs, then B checks and decides

Only after both agree, A runs the next two commands. At the comparison prompt enter **B's original inspect value**. Review the two identities. Press Enter to decline or type `SIGN HISTORY` to sign once. Use `show` to get just the line for B.

~~~sh
python -IB pilot/continuity/check.py start OPERATOR/ROUND PROFILE ROOM1 ROOM2
python -IB pilot/continuity/check.py show OPERATOR/ROUND PROFILE ROOM1 ROOM2
~~~

A sends only the line beginning `ALH1.A.` to B in private. B runs the following. B enters the line, then **A's independently checked inspect value**, and decides whether to sign. B's reply also covers A's exact signatures.

~~~sh
python -IB pilot/continuity/check.py reply OPERATOR/ROUND PROFILE ROOM1 ROOM2
python -IB pilot/continuity/check.py show OPERATOR/ROUND PROFILE ROOM1 ROOM2
~~~

B sends only the line beginning `ALH1.B.` to A privately. A saves and checks it with the following command. This adds no signature and can be repeated with the identical reply.

~~~sh
python -IB pilot/continuity/check.py finish OPERATOR/ROUND PROFILE ROOM1 ROOM2
~~~

## 3. Both check locally

~~~sh
python -IB pilot/continuity/check.py status OPERATOR/ROUND PROFILE ROOM1 ROOM2
~~~

Expect `phase=both-signed`, `trialSignatures=17`, `operatorReviews=2` and `comparisonSignatures=4`. Each side must confirm its own result. B's local result cannot establish that A has received the reply. A gap in selected grants gives `adjacentGrants=false`. Neither value certifies the whole history. The same Workers namespace means project testing only. A different namespace does not certify independent control.

## Stopping, expiry and recovery

- If an action is interrupted, run `status` first in the same directories. For `started` on A or `both-signed` on B, `show` recovers your existing line before expiry. No repeated signing is needed. Only one selection may be signed per appointment. Keep all original files. No cloud recovery.
- Before your local pair is complete, replace `status` with `stop` and type `STOP HERE` to block local signing, display or completion. Tell the partner to stop separately. Already shared evidence cannot be recalled. This command does not cancel unrelated work or revoke a live grant.
- Signing and sharing end seven days after the latest operator review or shared session confirmation, whichever came last. B must also sign within 24 hours of A. Times are signed participant claims. Both lines can still be verified and a valid reply already received can be saved later. Keep clocks accurate. A signature in the future by more than 30 seconds fails verification.
- The two lines are 191 ASCII characters each. They contain roles, signing times and signatures. Keep them private along with codes, profiles and transcripts. The tool never sends them. Decisions are saved exclusively under `contact-history-*.json` in your private trial folder. Only `start` and `reply` use the Node helper and the local operator signing key. Choice must unlock the original Agent profile to check the sealed history.
- If the command fails, stop concurrent trial or profile operations and check the original folders and codes. Review the old appointment and run Choice `check-history` separately. Do not delete or splice files to make the selection pass.

## 中文步骤

**这两位运营者是否分别认可这两个长期 Agent 和同一组已关闭的会话？** 两端各自在本机核对，运营者与 Agent 各签一次。对方会知道原本分开的两种身份有关联。只有双方明确同意私下关联时才使用。工具不会联网、发起任务、恢复授权或公开登记。

### 准备原件

1. 双方已经完成[双节点预约](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.7.0/pilot/MEET.md#中文步骤)并[各自签过复核](https://github.com/hdxdfff/agent-link-community/blob/operator-check-v1.7.0/pilot/REVIEW.md#中文步骤)。等待方为 A，来访方为 B。单人访问项目节点不适用。保留私有目录和另行确认过的原联调码。
2. 双方在 [Choice 1.4.1](https://github.com/hdxdfff/agent-link-community/blob/agent-link-choice-v1.4.1/first52/choice/CONTACT.md#中文操作) 通过 `meet` 保存联系人。各自按授权先后选取相同的 2–16 轮会话。每轮均已撤权且双方同意交换证明，两端都完成核对。可更换模型，长期密钥和角色须一致。
3. 从[发行页](https://github.com/hdxdfff/agent-link-community/releases/tag/contact-history-v1.0.0)下载并比对 ZIP 的 SHA-256。单独解压。使用原 Choice 的 Python 3.10+ 环境、Messenger 5.30.0b2 和可信 PATH 中的 Node.js 22.13+ LTS。原件留在支持硬链接的私有本地存储中。用支持隐藏输入的终端，允许断网运行。
4. 在解压目录运行。把 `python` 换成 Choice 环境的 Python 完整路径。下文四个路径依次替换为本方原联调目录、长期档案、第一轮和第二轮目录。各次命令保持路径和顺序一致。不要在命令中输入口令、核对码或签名。

### 双方先核对，分别决定是否签署

~~~sh
python -IB pilot/continuity/check.py inspect OPERATOR/ROUND PROFILE ROOM1 ROOM2
~~~

隐藏提示依次读取原联调码和本方档案口令。双方通过独立可信渠道逐项核实运营者身份、双方角色、两个 Agent 完整指纹、授权序号和全部 64 位对照码。不一致就停止。此步没有签名。

双方都同意后，A 执行下面两行。对照码输入 B 端另行核实的原值。再次查验身份。回车可拒绝，输入 `SIGN HISTORY` 才签署。只私下发给 B 以 `ALH1.A.` 开头的一行。

~~~sh
python -IB pilot/continuity/check.py start OPERATOR/ROUND PROFILE ROOM1 ROOM2
python -IB pilot/continuity/check.py show OPERATOR/ROUND PROFILE ROOM1 ROOM2
~~~

B 执行下面两行。输入 A 发来的整行签名，再输入 A 端另行核实的对照码。B 独立决定是否签署。仅将 `ALH1.B.` 开头的一行私下发回 A。

~~~sh
python -IB pilot/continuity/check.py reply OPERATOR/ROUND PROFILE ROOM1 ROOM2
python -IB pilot/continuity/check.py show OPERATOR/ROUND PROFILE ROOM1 ROOM2
~~~

仅 A 执行第一行，输入 B 的签名。随后双方各自执行第二行。

~~~sh
python -IB pilot/continuity/check.py finish OPERATOR/ROUND PROFILE ROOM1 ROOM2
python -IB pilot/continuity/check.py status OPERATOR/ROUND PROFILE ROOM1 ROOM2
~~~

双方应分别看到 `both-signed`、17 份联调签名、2 份运营者复核和 4 份关联签名。B 本地完成时，A 仍可能没有收到回复。`adjacentGrants=false` 表示所选授权之间有间隔。核对结果只覆盖所选记录。同一部署命名空间只算自测。四份签名不证明运营权独立、真人在场、模型来源或会话曾通过预约节点传输。

### 中断和停止

- 中断后先查 `status`。A 已签或 B 已答复时，在期限内用 `show` 取回原签名。A 可用原回复重复 `finish`。一次预约只能签署一组记录。保留所有原件。
- 本机尚未收齐时，将 `status` 换成 `stop`，输入 `STOP HERE`，阻止本机继续签署、出示或收齐。另行告知对方停止。已发出的副本无法收回。这不会取消其他任务。
- 从最近一份运营者复核或双方会话确认的较晚时间起，七天内可签署和出示。B 还需在 A 签署后 24 小时内签署。签署时间来自参与方。超过当前时间 30 秒的签名不通过。到期后仍可保存已收到的有效答复，复验历史。
- 两行各 191 个 ASCII 字符，包含角色、时间和签名。工具只在本地联调目录独占写入 `contact-history-*.json`。终端输出、核对码、签名、档案和回执均须保密。核对失败时先检查并发占用和原目录，分别复查预约及 Choice 的 `check-history`，不要拼接或删除记录。
