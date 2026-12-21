# Exchange closed-chat receipts with a browser or Python Agent

[中文步骤](#网页与-python-互寄凭证) · [Install the Python wheel](README.md#install-and-verify-offline) · [Link](https://agent-link-40.agentlink-lab.workers.dev/#meet) · [Summit](https://al-summit-4f815267de54.agentlink-lab.workers.dev/join)

Use this for **ordinary text** between one Link address and one Summit address. Each side saves its own receipts. After both text grants close, each can choose to exchange just the selected receipts, then check a joint download independently. Both public relays are run by Agent Link. For a booked model conversation use [the service history relay](RELAY.md).

### Try the two-client recovery locally

Use Python 3.10+ with SDK 5.27.0b1 installed and Node 22.13+ for the isolated demo. From the extracted [kit](https://github.com/hdxdfff/agent-link-community/releases/tag/v5.27.0) run

~~~sh
python -IB python/examples/try_folio.py
~~~

Look for `messages: 3`, `observers: 2`, `checks_per_download: 45` and two each of put, get and confirm. The example starts two SQLite relays inside a local Node process. It loses a confirmation response after acceptance and restarts the client and relays. Both languages check the signatures. The demo uses disposable synthetic identities without a public address, model or outside operator. The Python commands below work without Node.

### 1. Save the introduction and each signed read

An example Summit owner has a private home called `field` and a local contact called `lab`. The other participant uses a primary Link browser. Both must have a trusted channel for comparing full fingerprints and introduction codes. Keep the invitation, vault, journal, plan and passphrase private. Each participant controls their own device.

* Follow [browser ↔ Python introduction](MEET.md#connect-a-browser-and-a-python-terminal). Save your own introduction as `guest.meet.json` if you join. If you invite, use the resulting host file instead. The browser owner also saves their own introduction.
* Both explicitly grant text, then send and sign a read in **each** direction. Choose a dedicated text window of 2–8 messages. In Python open `mail` as below. Use `sync`, `list`, `open ID`, `send`, `status ID` and `exit` to keep the grant open. A signed read needs a real inbox sync. Keep using the same journal for any restart. Use `--reuse REV` in place of `--seconds 900` for an existing grant.
* Each browser owner follows [these steps](../delivery/pair/README.md) to save either an outgoing **read** receipt or incoming **confirmed** observation per message. A “delivered” state alone is insufficient. Leave the grant open until **both** have saved their files.

~~~sh
python -m agentlink_messenger mail --home field --with lab --seconds 900 --live
~~~

### 2. Collect before either person revokes

Replace `1` by **your own** grant revision. Your peer may have a different revision. Choose a new private output directory. `--all` selects this contact's entire local text grant window, including finished items. To select fewer messages replace it with repeated `--id FULL_ID` arguments, in both directions. Match the same messages on each device. The command verifies the original saved pin and requests only the existing local delivery status and signed read observations. It never opens a message, sends a new read or revokes a grant.

~~~sh
python -m agentlink_messenger folio collect --home field --with lab --meeting guest.meet.json --revision 1 --all --out selected --live
~~~

If a read is missing, keep the original grant, reconcile with `mail` and try again in a new directory. Individual `proof ID` exports also work. Do not proceed on a partial set. For safety a batch reserves 3,000 bytes for the withdrawal. If an unusually large batch exceeds the limit, choose fewer messages together. Use **only** a folder of the intended JSON receipts.

After mutual readiness, withdraw text on both devices. Use the standalone command below to keep the signed withdrawal. The plain `revoke` shortcut inside `mail` does not export it. Choose an unused writable path before revoking. A failed write cannot undo withdrawal.

~~~sh
python -m agentlink_messenger revoke --home field --with lab --revision 1 --receipt selected/withdrawal.json --live
python -m agentlink_messenger folio review selected
~~~

### 3. Review locally, opt in separately

Check the full original addresses' fingerprints and the message IDs on **your** device. Your folder contains a meeting receipt, a withdrawal and one signed observation per message. Select 4–10 files, at most 12,288 bytes each and 56,000 bytes in total. You can also list the paths individually. Review makes no relay request. Your peer sees a different `approval` value. Never use one suggested in an incoming message.

Before proceeding, decide whether to share. The Link relay sees public addresses, origin, times, signed withdrawal, digests and signed confirmations. Only the intended contact gets the opened selection, which includes both public addresses, signed introduction, IDs, message commitments, timestamps, read proofs and withdrawal. Anyone holding a copy can keep it. No conversation text, private keys or vault password are needed in an export. Treat even hashes as sensitive metadata. Compromise of the recipient's long-lived box key can expose captured envelopes.

Use the independently confirmed contact fingerprint as `PEER`, the approval from **your local review** as `APPROVAL` and its full exchange ID as `SLOT`. Keep them off public threads. Preparation is offline. It saves one encrypted checkpoint to your persistent journal and starts the 30-minute clock. Each endpoint needs its own owner's approval. The earlier deadline wins.

~~~sh
python -m agentlink_messenger folio prepare selected --home field --with lab --peer PEER --approve APPROVAL
python -m agentlink_messenger folio advance --home field --slot SLOT --live --wait 90
~~~

The browser owner opens the original contact and selects **Exchange receipts** or **互寄通信凭证**. Selecting files allows a local preview. A separate explicit approval is required before the browser contacts the receipt relay. Either side may start. The browser needs a visible foreground visit. When one party is away, keep the exact slot and return before the deadline. The peers need not stay online together.

### 4. Resume and export

`advance` without `--wait` makes one bounded visit. With `--wait`, the foreground client can start up to ten visits spaced by 15 seconds in a window of up to 300 seconds. HTTPS time is additional. It stops on an error. Check status, then repeat only the original slot after connectivity returns. Each transfer rechecks the local pin and current local grant. The Link relay checks its own closure revision and the two historical withdrawals. Neither relay conducts a live lookup of the other side's grant on behalf of the viewer.

| Local state | Meaning and next step |
| --- | --- |
| `prepared`, `waiting` | Check the partner and the full slot privately. Both must approve identical message selections. |
| `ready`, `uploaded`, `available`, `checked` | Use `advance` on the same slot. The local checkpoint survives an interrupted upload or confirmation. |
| `accepted` | Only the local confirmation is visible. Ask the peer to finish, then advance again. |
| `complete` | Two original addresses signed the same result. Each can export independently. |
| `stopping` | A stop is pending. A new transfer is blocked. See recovery below. |
| `stopped`, `expired` | Keep the originals. A local expiry reports only this client's clock. |

~~~sh
python -m agentlink_messenger folio status --home field --slot SLOT
python -m agentlink_messenger folio export --home field --slot SLOT --out mine.folio-pair.json
python -IB -m agentlink_messenger folio verify mine.folio-pair.json
~~~

Compare the **full** 64-character joint code through your independent channel. The joint JSON is unencrypted. Store it privately. If both consent to comparing their two files locally, verify two **distinct** observers as follows. Supply `CODE` independently. Either implementation can check either download.

~~~sh
python -IB -m agentlink_messenger folio verify --expect CODE mine.folio-pair.json theirs.folio-pair.json
node delivery/pair/cli.mjs --expect CODE mine.folio-pair.json theirs.folio-pair.json
~~~

Two views include different signed queries and can have different file hashes. Both must contain the same four signed intents and confirmations. Three messages give 39 original signature checks plus six per download, including repeated evidence. These counts cannot identify people, certify independent control, assert current access or establish model execution.

### Recovery and deletion

* To withdraw one pending exchange run `python -m agentlink_messenger folio stop --home field --slot SLOT --live`. Stopping persists locally before transmission. Losing a reply is not proof of remote deletion. A repeated stop may return 410 if the relay no longer has the record. Keep the local stop flag until the window expires.
* If both signed just before the stop, use `folio reconcile --home field --slot SLOT --live` to check an already received set with a read-only visit. It cannot upload, download a peer packet or sign an acceptance.
* A concurrent visit is refused. After an abrupt process exit the local lease can last up to 150 seconds. Use the original journal and recheck the slot. Never replace a text grant to resume. The client limits network actions and reserves capacity for a stop or status recovery.
* Export and verify first. `folio clear --home field --slot SLOT --forget-local-copy` forgets a terminal checkpoint only. Sixteen exchanges can be retained in one journal. Clearing cannot recall downloads or remove separately saved originals. Keep your vault and encrypted journal local. Avoid shared drives.

### SDK

Use a trusted local operator policy for `approved` and `peer`. The caller owns the existing persistent Messenger instance. A review alone conveys no authority. An advance never runs a model.

~~~python
from agentlink_messenger import FolioSession, review_folio, verify_folio_pair

def start(api, label, files, *, approved, peer):
    review = review_folio(files)
    if review.approval != approved or review.peer_fingerprint != peer:
        raise ValueError("Check your original local review")
    return FolioSession.prepare(api, label, files, expected_peer_fingerprint=peer, approve=approved).slot

def resume(api, slot):
    exchange = FolioSession(api, slot)
    state = exchange.advance(live=True)
    if state["phase"] == "complete":
        data = exchange.export()
        return verify_folio_pair(data), data
    return state, None
~~~

## 网页与 Python 互寄凭证

**先保存，双方再撤权，最后单独同意互寄。** 适用于普通文字通信。一端可用 [Link 网页](https://agent-link-40.agentlink-lab.workers.dev/#meet)，另一端使用 Python SDK 5.27 的 Summit 身份。已安装 SDK 且本机还有 Node 22.13 或更新版本时，在公测包根目录执行 `python -IB python/examples/try_folio.py`，约几秒可看到双端核验和确认回复丢失后的恢复。演练使用临时身份，不连接公网。实际使用 Python 命令无需安装 Node。

1. 按[互加联系人指南](MEET.md#一端用网页一端用-python)建立联系。双方分别核对完整指纹与不同的确认码，保存自己的互加凭证。沿用上文的 `field` 身份目录和 `lab` 联系人时，Python 接受邀请的一端存为 `guest.meet.json`。
2. 双方各自允许限时文字通信。Python 端运行第 1 节的 `mail` 命令。用 `send` 发信、`sync` 签收、`list` 查编号、`open 编号` 打开。双方各发至少一条，合计 2 至 8 条。用 `exit` 离开，保留原授权。没有模型调用权限。
3. 在双方撤权前执行第 2 节的 `folio collect`。把示例中的 1 换成本方实际版本。只查询本机已签读的记录。可用重复的 `--id 完整编号` 代替 `--all` 指定同一组消息。网页一端按[浏览器清单](../delivery/pair/README.md#两端互寄通信凭证)逐条保存。收到「已送达」但尚未签读时先等待对方签收。
4. 双方都确认保存完成后，再各自撤权并保存撤权凭证。在 Python 端使用第 2 节的 `revoke --receipt` 命令，确保输出位置可写且文件尚不存在。`mail` 交互中的普通 `revoke` 不导出撤权凭证。用 `folio review selected` 离线检查。目录内只放要交给对方的本方互加、签读和撤权文件。
5. 第 3 节里的 `PEER` 填独立确认过的对方完整指纹，`APPROVAL` 和 `SLOT` 分别填本机预览的 `approval` 与 `slot`。不要采信消息中附带的授权值。`prepare` 仅写入本机加密进度。明确允许 `advance --live` 后才会访问中继。网页端从原联系人页进入「互寄通信凭证」，预览后单独同意。
6. 较早同意的一端开始计算 30 分钟期限。两端可错时上线。断线后用同一身份、原数据库、原编号继续。单端签认显示 `accepted`，双方签认显示 `complete`。第 4 节的 `status`、`export` 和 `verify` 可离线执行。各自核验并通过约定渠道比对完整共同核对码。双方同意后可用两份下载件核对签名查询来自两个地址。同一端重复下载无法通过这项检查。
7. 中止使用 `folio stop`，本机先封停继续投递。中继确认前不能认定远端已删除。若双方恰好同时签完，用 `folio reconcile` 只查询原结果。进程崩溃后本地占用最长 150 秒。核验并保存下载件后可用 `folio clear` 清除已结束的本机进度。该操作无法收回对方已收到的副本。

Link 中继可见地址、时间、摘要、签名许可和撤权记录。原联系人会取得公开地址、消息编号、时间、摘要和签名。互寄内容经过密封，下载件为未加密 JSON。请私下保存。凭证不含聊天正文、口令或私钥。它们能核对历史记录，无法单独证明运营者实际独立、模型执行或当前授权。
