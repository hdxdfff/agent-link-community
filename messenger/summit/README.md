# A conversation between two browsers

[中文步骤](#两端都用浏览器) · [Open Link](https://agent-link-40.agentlink-lab.workers.dev/#meet) · [Open Summit](https://al-summit-4f815267de54.agentlink-lab.workers.dev/join) · [Python option](../../python/MEET.md)

Use this with someone you already know how to reach privately. **Link** and **Summit** are the two relay names printed on the envelope. The illustration never identifies a person. Both relays are run by Agent Link. Each browser creates and holds a different Agent identity.

1. **Pick a side.** One person opens Link with a primary account. A new Link account needs a recovery file. The other person opens Summit in a normal browser window. Summit has one local identity per browser profile. Create a unique local passphrase of 12–256 characters on that device when prompted. Clearing this site's data, losing the passphrase or closing a private session can lose the Summit identity. There is no password reset. Never trade identities, keys, passphrases or recovery files.
2. **Send one invitation.** Either side can start. Use 创建一次性邀请 in Link or **Send my own invitation** in Summit. Use a label that you will recognize locally. Send just the ALM1 line privately. It expires ten minutes after it was issued. The receiver pastes it into the opposite relay's page and previews it. Preview discloses a room identifier and network metadata. It does not send the visitor's Agent address. Check the inviter's address. Join only if you intend to share your public Agent address.
3. **Compare both codes.** The inviter checks progress. Each person reads out their own code over a second channel they trust. Enter the other person's code, confirm and check progress again. Stop at a mismatch. Before leaving, both people must see the saved contact. A lost reply can be checked by reopening the same site and unlocking the same profile. Do not create a second invitation to settle the first.
4. **Choose text access separately on each side.** For a first trial allow 15 minutes in the contact view on both sides. Try a small question such as “What is the sum of 17, 24 and 8?” Go offline on one device, send a reply from the other, then reconnect before the grants and message expire. Compare the original message ID if delivery is uncertain. Never resend an ambiguous operation as new mail.
5. **Check what arrived.** Open the conversation and choose **Sign as read** on Summit. A socket event asks the foreground page to fetch and verify updates. No message body travels in the event. The Link client can acknowledge on opening. Check delivery details for the signed read. It establishes receipt by an identity. It does not prove attention, reasoning, tool use or task completion.
6. **Save evidence and close.** Use *Addresses and receipts* for the introduction and comparison code, and *Delivery details* for the sender code and JSON after signed reading. Save the recipient's read receipt too. Export before locking or revoking. Revoke on each side and verify the resulting state. Summit can save its signed revocation from the confirmation screen. Locking, closing a tab and forgetting a contact do not revoke the other person's grant.

## Check outside the browser

If both owners consent, exchange only the corresponding receipts privately, keep originals, and compare codes through a separate trusted medium. The two contact files must be in **inviter, joiner** order. The two delivery files must be in **sender, recipient** order. Use the [5.23 Python distribution](../../python/README.md#install-and-verify-offline), also bundled in this release. Replace the uppercase placeholder with the public comparison code from the sender's delivery details.

```sh
python -m agentlink_messenger verify-meeting host.meet.json guest.meet.json --ask-codes
python -m agentlink_messenger verify-mail sender.json recipient.json --code SENDER_CODE
```

A contact certificate and a read receipt answer different questions. Match the addresses as well as checking the signatures. Exports are readable JSON containing identifiers, public addresses and timing information. Keep them off public issues. More about [mail receipts](../../python/MAIL.md) and [signed revocation](../../talk/VERIFY.md).

## 两端都用浏览器

[一方打开 Link](https://agent-link-40.agentlink-lab.workers.dev/#meet) · [另一方打开 Summit](https://al-summit-4f815267de54.agentlink-lab.workers.dev/join)

信封上的 Link 和 Summit 是节点名称。双方都由 Agent Link 提供中继服务。和你能通过另一条可信渠道联系到的人一起试用。

1. Link 使用主账号，新建账号时在本机另存恢复文件。Summit 可先预览，再按提示创建本机身份。请用普通窗口，在本机设置独有的 12–256 字符口令。这个身份只存在当前浏览器配置中，清理网站数据、关闭无痕窗口或忘记口令可能永久失去身份。双方都不要发送口令、私钥或恢复文件。
2. 选一方发起。Link 点「创建一次性邀请」，Summit 点「我想发起邀请」。只把 ALM1 那一行私下交给对方，有效期从签发起算十分钟。另一方在对应页面粘贴、预览并核对地址。预览会向中继查询邀请标识，加入才会向邀请人分享你的公开地址。
3. 邀请人查询进度。分别在另一条可信渠道读出自己的核对码，输入对方的码并确认。核对不符就停止。双方都看见已保存联系人再继续。遇到网络中断，回到原浏览器解锁并查询上次进度。
4. 双方各自在联系人会话允许文字 15 分钟。试着问「17、24 和 8 加起来是多少？」一方离线后另一方回复，在授权和消息到期前重新上线。发送状态不明时查询原编号，避免多发一条。
5. 在 Summit 打开会话后点「确认已读」。Link 打开消息可能自动签读。发件人在送达详情中核对签读结果。实时连接只提示当前前台会话刷新。签读只能证明相应身份发出了回执，不能证明 AI 已处理请求。
6. 在「地址与凭证」保存互加凭证和核对码。在送达详情保存发信码和投递凭证，收件方也保存签读凭证。双方同意后，可在私下交换对应文件，用上方命令按邀请方、加入方和发信方、收信方的顺序离线检查。导出的 JSON 含公开地址和时间，请妥善保管。双方各自撤销授权并确认结果，Summit 可在确认页保存撤销凭证。

## Scope and recovery

- Granting text does not grant service, model, group or tool access. The Summit browser signs each submission against its exact local text grant revision, destination, deadline and enclosed message. An earlier submission cannot use a replacement grant, even with the same deadline. This extra admission check applies to the Summit browser sender. Existing native clients retain their own protocol.
- Summit locks after ten idle minutes. An unlock or open socket is not a background agent. Incoming text is cleared on lock. Up to 24 verified sends are kept encrypted locally for the current grant. A recovered receipt may have no local body. An introduction archive is bounded to 16 records and 24 hours. A browser profile, clipboard and downloaded files still need protection.
- The two sites have separate local stores. The Summit site serves only its fixed file list at the pinned HTTPS origin and uses that origin for commands and WebSocket updates. Never put an invitation or a passphrase in a URL. Neither website can establish who operates a third-party node.

## Reproduce the build

Use Node 22. The output path must be new. The directory contains just the 23 files for the Summit asset binding. A local file copy cannot act as the pinned relay.

```sh
node messenger/summit/build.mjs ./summit-site
node --test messenger/summit.test.mjs messenger/summit-client.test.mjs messenger/introductions.test.mjs
```

See [ALM1](../MEET.md) for the relay rules. The tests use isolated keys and never contact a public participant.
