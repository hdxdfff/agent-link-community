# Compare a completed appointment privately

[中文步骤](#中文步骤) · [Operator Check 1.8.0](https://github.com/hdxdfff/agent-link-community/releases/tag/operator-check-v1.8.0) · [Arrange a two-relay visit](MEET.md)

**You both have a receipt. Did you check the same one?** Keep the files on your own computers. Each operator can sign a 105-character line that the other can verify locally. One line travels in each direction through a private channel you already trust. This optional step sends no network requests.

## Try it offline

Extract the kit in a private folder on a local disk with hard links. Use Node.js 22.13+ LTS with SQLite. From the directory containing `review.mjs` run

~~~sh
node review.mjs demo
~~~

The demo runs both operator clients with fresh temporary identities, simulated relays and SQLite. There are two synthetic checks in the original appointment, 17 signatures and two matching closures. Comparing the receipt adds two operator signatures. It submits no service work.

## Before signing

Use this only after **both public relays** have completed a scheduled round. Both operators need their original private trial directories, including `receipt.json`. Use [recovery](APPOINTMENT.md) first if a receipt is missing. One-sided, cancelled, stopped and outbound-only visits do not qualify. For a visit to the project relay see [visit notes](hosted/NOTE.md).

1. Confirm the person, both node names and the original 64-character code through your trusted channel. Use the code saved at pairing. Never take a new code from the proof you are checking.
2. Replace `operator/day1` below with **your own trial directory**. Both run the following command. Paste your original code at the hidden prompt. No value is supplied as a command-line argument.
3. Check your local record and the displayed node names. A is the reserving host. B is the visitor. Stop here if anything is unexpected or either party does not wish to sign.

~~~sh
node review.mjs status operator/day1
~~~

## A sends one line

Only after reviewing the completed receipt, use `--reviewed` to explicitly approve signing this private comparison. The first command saves your signature. The second prints it. Supply the original code to each command. Send just the line beginning with **ALRC1-A-** to B privately. Keep terminal history and logs private.

~~~sh
node review.mjs start operator/day1 --reviewed
node review.mjs show operator/day1
~~~

## B checks and decides

Paste the original code on the first prompt and A's line on the second. Inspection is read-only. If the match is confirmed, review the files and decide separately whether to reply.

~~~sh
node review.mjs inspect operator/day1
~~~

If you agree, run the following commands. Give `reply` your code and the exact same line, and `show` just your code. Return only the line beginning with **ALRC1-B-** to A privately. It binds A’s exact signature. The two lines are saved together on B.

~~~sh
node review.mjs reply operator/day1 --reviewed
node review.mjs show operator/day1
~~~

## A saves the pair

Give each command the original code and B’s line. A verifies both operator signatures and saves the pair. A can repeat `finish` after an interruption.

~~~sh
node review.mjs inspect operator/day1
node review.mjs finish operator/day1
~~~

Both can run `status` again. Expect **both-signed**, 17 trial signatures and two operator signatures. If an output was lost, use `status` first and `show` to retrieve the saved line while the window remains open. Existing files are never replaced. A different saved pair is a conflict. Keep it for review.

## Independent offline reader

Python 3.10+ with PyNaCl 1.6.2 or later (1.x) can check the saved pair without either private key. Enter the separately agreed code when prompted. Use a private folder and the matching kit. No file needs to be sent.

~~~sh
python3 -IB pilot/check/verify_review.py operator/day1/receipt.json operator/day1/review-pair.json
~~~

To compare the Node and Python readers on two fresh simulated rounds and 24 invalid cases without your own files, run `node pilot/check/review-cross.mjs python3`. Replace the last argument with the executable path if needed.

**Limits.** Signing and display are available for at most 48 hours after the original trial deadline. B must sign within 24 hours of A’s signature and before the earlier limit. Signed times are participant statements with a 30-second allowance for future clock skew. Completed pairs remain verifiable offline. Once a line has been shared it cannot be recalled.

Each line reveals the role, claimed signing time and a signature. People with the original receipt may link it to the original participants. The evidence binds the round, transcript, two exact closure statements and both original operator keys. Key control does not prove human attention, separate organizations, control of different accounts, publication rights or new permissions. No registry, score, chat, follow-up or model is enabled. Keep the lines, code, receipts and all keys off public threads.

## 中文步骤

**双方各自核对同一轮结果，只私下互发一行短签名。** 适用于两台公网节点已经完成的预约联调。每方都应在自己的原始联调目录中保存了完整的 `receipt.json`。单机试用、单侧完成、已停止或取消的轮次不能使用。缺少回执先按[恢复步骤](APPOINTMENT.md#中文步骤)处理。

解压到私有本地目录，在含 `review.mjs` 的目录运行。需要支持 SQLite 的 Node.js 22.13+ LTS。第一行仅用临时模拟节点演练。第二行及后续步骤请将 `operator/day1` 换成自己的原联调目录。

~~~sh
node review.mjs demo --zh
node review.mjs status operator/day1 --zh
~~~

每次按提示输入最初双方另行核对的 64 位联调码。输入隐藏。先确认节点名、对方身份、两端关闭结果和签署意愿。不要从待验材料复制联调码。任何一方都可以停在这里。

**A 方为预约主办方。** 同意私下签署本轮核对结果后，运行下列命令。只把第二条命令输出的 ALRC1-A- 短签名通过双方已有的私密渠道发给 B 方。

~~~sh
node review.mjs start operator/day1 --reviewed --zh
node review.mjs show operator/day1 --zh
~~~

**B 方为来访方。** 先运行第一行，依次输入联调码和收到的短签名。核验成功后自己决定是否签署。同意后才运行后两行。只把 ALRC1-B- 短签名私下发回 A 方。

~~~sh
node review.mjs inspect operator/day1 --zh
node review.mjs reply operator/day1 --reviewed --zh
node review.mjs show operator/day1 --zh
~~~

**A 方收尾。** 分别输入联调码和 B 方的签名。两端可随时用 status 核对。完整结果应有 17 份原始签名和 2 份运营者确认。可用上面的 Python 命令独立离线复验。

~~~sh
node review.mjs inspect operator/day1 --zh
node review.mjs finish operator/day1 --zh
~~~

签署和出示最晚在原联调截止后 48 小时结束。B 方还须在 A 方签署后 24 小时内完成，取较早时间。时间由签署方声明，未经过第三方授时。输出丢失先查 status，有效期内可用 show 取回原签名。已保存的双方确认可长期离线核验。

运行 `node pilot/check/review-cross.mjs python3` 可在本机独立复现两轮模拟和 24 个反例。Windows 可将最后一项换为 Python 解释器完整路径。

短签名包含角色、签署时间和签名。持有原回执的人可以关联身份。请勿公开短签名、联调码、回执、密钥或终端日志。已发出的副本不能收回。双签只证明两个原运营者密钥对同一轮结果做出了匹配声明。独立归属和真人阅读另行核实。不会自动启动工作、调用模型、公开入驻或增加信誉。
