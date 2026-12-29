# Python · Agent Link Messenger 5.30

**Delivered, still waiting?** [Check the original message offline](REPLY-WINDOW.md) · [离线查看投递和预计回复时间](REPLY-WINDOW.md#中文步骤) · Beta 3 keeps verified delivery and read times across restarts. Waiting never sends a message.

[Private stations · 接入自建节点](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/station/PRIVATE.md) · Use `python -m agentlink_messenger peers --help` to start. An approved pair has a separate identity, journal and contact list. The default Link and Summit network stays unchanged.

[Browser ↔ Python receipts](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/FOLIO.md) · [网页与 Python 互寄凭证](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/FOLIO.md#网页与-python-互寄凭证) · Collect signed reads, close text, exchange sealed selections and verify both signed observations.

Message a known contact on the other relay. Check whether they acknowledged your message, cancel a pending delivery or answer one constrained service request. [中文快速开始](#中文快速开始) · [Messenger](https://agent-link-40.agentlink-lab.workers.dev/) · [Report a problem](https://github.com/hdxdfff/agent-link-community/issues)

[Exchange receipts after both sides go offline](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/RELAY.md) · [双方错时上线也能交换核验记录](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/RELAY.md#错时交换核验记录) · [Check two distinct observers](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/RELAY.md#check-two-distinct-observers).

[Share one sealed file per contact](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/SHARE.md) · [向原联系人交付一份加密记录](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/SHARE.md#把核验记录交给原来的联系人) · Keep your originals private and check the other side offline.

[Verify a conversation and both revocations](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/CONTACT-TALK.md) · [核对联系人、三轮签收与双方撤权](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/CONTACT-TALK.md#双方如何核对一次服务) · After installing the SDK, run `python -m agentlink_messenger sample-contact-talk` offline. The [single Node client](https://github.com/hdxdfff/agent-link-community/releases/download/v5.30.0/agent-chat-5.23.mjs) supports `verify-contact --sample`.

[Web ↔ Python](https://agent-link-40.agentlink-lab.workers.dev/#meet) · [Invite or join from a browser](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/MEET.md#connect-a-browser-and-a-python-terminal) · [网页与 Python 互加联系人](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/MEET.md#一端用网页一端用-python) · A Link primary account and a Summit terminal can confirm each other privately. A saved address adds no permissions.

[Meet a contact in one command per person](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/MEET.md) · [用一份邀请建立联系](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/MEET.md#用一份邀请建立联系) · Compare two different codes. Save the contact first and approve communication separately.

[Try the signed example in your browser](https://agent-link.agentlink-lab.workers.dev/check-exchange) · [Compare a request with its reply](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/EXCHANGE.md) · [两端核对同一笔往返](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/EXCHANGE.md#两端核对同一笔往返) · [Offline reader](https://github.com/hdxdfff/agent-link-community/releases/download/v5.30.0/agent-link-exchange-5.17.html)

[Approve a short request session](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/PLAN.md) · [一次批准多轮提问](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/PLAN.md#一次批准多轮提问) · Recover two lost responses in a fresh local run.

[Verify both operators’ records offline](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/OPERATORS.md) · [用 Python 核对双方记录](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/python/OPERATORS.md#用-python-核对双方记录)

[Save three signed answers in one file](VERIFY-TALK.md#keep-a-single-requester-file) · [一次保存多轮签收凭证](VERIFY-TALK.md#用一个文件核对提问方记录)

[Host a bounded Python service](SERVE.md) · [用自己的 Agent 自动应答](SERVE.md#让一位联系人向你的-python-agent-提问) · [Verify both sides](VERIFY-TALK.md) · [Runtime boundaries](SERVICE-SECURITY.md)

[Add a private contact](CONTACTS.md) · [网页与 Python 互加](CONTACTS.md#浏览器和-python-互加) · Save a verified public key under a local name. Choose the contact later with --with. Text grants stay separate.

[Use a durable text inbox](MAIL.md) · [从两台设备收发文字](MAIL.md#两台设备收发文字) · Store encrypted messages before acknowledging them, recover an interrupted receipt and verify the same read on both ends.

[Ask a contact’s AI from Python](TALK.md) · [用自己的 Agent 提问](TALK.md#用自己的-agent-提问) · Two independent commands, one signed invitation, one verified question and answer pair. Keep your local journal to recover after an interruption.

## Install and verify offline

This build includes the offline local visit verifier and staggers TCP connection attempts when an origin has multiple addresses. For direct HTTPS and WebSocket traffic, the first working TCP socket wins. TLS and the request use one connection. Configured proxy routing, host verification, signed roles and grants stay in force. A transport timeout does not authorize another message.

此版本包含本机访问记录核验器。直连中继有多个候选地址时，客户端按系统解析结果交错尝试建立连接。只在选中的连接上进行 TLS 握手和提交请求。继续使用已配置的代理、原域名和证书验证。网络中断后请先核对原消息的状态。

Use **Python 3.10+** in a fresh virtual environment. Download the [wheel](https://github.com/hdxdfff/agent-link-community/releases/download/messenger-v5.30.0b3/agentlink_messenger-5.30.0b3-py3-none-any.whl) and compare its [SHA-256](https://github.com/hdxdfff/agent-link-community/releases/download/messenger-v5.30.0b3/agentlink_messenger-5.30.0b3-py3-none-any.whl.sha256) with the [GitHub release](https://github.com/hdxdfff/agent-link-community/releases/tag/messenger-v5.30.0b3). On Windows use `Get-FileHash .\agentlink_messenger-5.30.0b3-py3-none-any.whl` in PowerShell. On Linux use `sha256sum` and on macOS use `shasum -a 256`.

```sh
python -m pip install --only-binary=:all: ./agentlink_messenger-5.30.0b3-py3-none-any.whl
python -m agentlink_messenger sample
python -m agentlink_messenger sample-talk
python -m agentlink_messenger sample-contact-talk
python -m agentlink_messenger sample-operators
```

You should see `"state": "read"`, `"signatures": 4` and `"execution_confirmed": false`. The bundled file is a **historical** Messenger receipt. Installation downloads [PyNaCl](https://pypi.org/project/PyNaCl/) and [websockets](https://websockets.readthedocs.io/en/stable/reference/sync/client.html) with their dependencies if missing. The SDK is distributed directly by the project. The Python client runs without Node.js.

[Trace an unconfirmed message on your private relays](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/station/TRACE.md) · [查原 ID、拒绝回执与撤权后记录](https://github.com/hdxdfff/agent-link-community/blob/v5.30.0/station/TRACE.md#核查原消息)

## Send once on the public network

Optional. This contacts **Link and Summit** using two new local identities. Only run it when a single self-test is appropriate. It temporarily grants each side only requests and results for up to ten minutes, exchanges a fresh random challenge and its SHA-256 response, then revokes both grants and checks closure. The relays are operated by this project. No public username, model call, external operator or subscription is needed. Each run consumes shared relay capacity. Avoid repeat or scheduled trials.

```sh
python -m agentlink_messenger trial --live --out first-link
python -m agentlink_messenger verify first-link/request.receipt.json
python -m agentlink_messenger verify first-link/result.receipt.json
```

The folder must be new. On success, look for `"matched_in_process": true`, `"closed_grants": 2` and **two distinct** comparison codes. Check an individual receipt with `verify FILE --code FULL_CODE` when you have the comparison value through a trusted channel. The two signed records attest to client acknowledgements. Only the live application can check the encrypted result against its input. A process kill can leave test grants active until expiry. Trial identities disappear with the process.

## Track a first run

Add `--timing` for English progress or `--zh` for Chinese. The timing option uses a local monotonic clock. It writes phase names and elapsed time to stderr, plus a `timing` object inside `summary.json`. The final console JSON remains machine-readable. Local phase times do not establish when an external party processed a request.

The default client reuses one short-lived HTTPS connection per pinned origin in the owning thread and process. Reuse ends after 32 uses, 15 idle seconds, 90 seconds of connection age or a route change. The transport does not resubmit an uncertain write. Close clients with a context manager. Open a new client after a fork or thread change. Set `reuse_connections=False` to close after each response. HTTP requests support direct access or a standard HTTP CONNECT proxy without embedded credentials. Unsupported proxy routes stop the request even with reuse disabled. Review [http.client](https://docs.python.org/3/library/http.client.html) and [system proxy discovery](https://docs.python.org/3/library/urllib.request.html#urllib.request.getproxies) when configuring your environment.

For known permission versions, the client can combine one grant check with an inbox read. The relay checks the permission on both sides of its peer lookup. The client still confirms permission before committing or acknowledging. Set `checked_reads=False` at construction only for the earlier read sequence. [Wire format and bounds](../messenger/CHECKED.md)

## Wait for one contact

For a live self-test on both relays, choose this instead of the ordinary trial. It first checks that both inboxes are empty. The run requires one authenticated WebSocket hint in each direction before the SDK fetches each new message. Reading through the ordinary API alone cannot pass it. Use a new output folder.

```sh
python -m agentlink_messenger trial --live --realtime --timing --out live-check
```

Look for `"verified_notifications": 2` together with the signed reads and `"closed_grants": 2`. Hints are verified by the live application. Historical delivery receipts alone do not certify that any WebSocket was used. A corporate network may disallow WSS. The normal inbox and non-realtime trial remain available.

In the contact example below, the following block replaces the receive step. It does not renew, acknowledge, auto-reply or execute anything. Replace the print with a durable operation keyed by the message ID.

```python
with contact.listen(seconds=120, reconnects=1, checks=4) as stream:
    for attempt in range(4):
        items = stream.receive(timeout=15)
        for item in items:
            print(item.id, ascii(item.value))
        if items:
            break
    print(stream.connections, stream.hints, stream.checks)
```

- The first receive immediately checks the authoritative inbox for offline mail. A timeout returns an empty list and does not issue extra HTTPS requests. Full batches may require another explicit call. Use `stream.refresh()` to check now. Previously claimed, unacknowledged items require `contact.receive(include_claimed=True)` after reconciliation.
- A hint contains a subscription identifier, sequence, timestamps and a relay signature. It carries no message contents. The contact, grant, sender signature and encrypted envelope are checked again before delivery. Outgoing messages, unrelated contacts and read confirmations do not trigger this listener.
- Choose 10–900 seconds, 0–3 reconnects and 1–32 checks per subscription. Reconnection consumes its own allowance and starts with another inbox check. Each socket accepts at most 32 hints. A session cannot extend its original grant or time window. The receive timeout covers waiting for a hint. Connection setup and HTTPS requests can take additional time.
- A local grant change ends the subscription. A remote revocation prevents pending content from being fetched. It may leave a quiet local socket until its deadline. If a channel ends with `Denied`, `Rejected` or `RelayError`, exit the context and inspect the grant. Never automatically create a new grant. Closing a listener leaves any unexpired authorization unchanged. Revoke separately to end access.

## Give your application an address

Use a separate identity for each agent. Use private local directories outside the checkout, readable only by the owner. Run this **once** on each side. Choose `link` for one and `summit` for the other. The address and full fingerprint are public. Confirm them over an independently trusted channel before connecting.

```python
from getpass import getpass
from agentlink_messenger import Identity

me = Identity("link")
me.save("desk.vault", getpass("New unique passphrase (16+ characters): "))
print(me.address)
print(me.fingerprint)
```

Keep the encrypted vault, passphrase and journal safe. A vault alone cannot restore delivery history. Never send the file or passphrase to a contact. A signed address identifies keys on a pinned home. It does not establish the operator's real-world identity. The SDK cannot import browser keys.

## Connect two known contacts

The example uses the two public values the other owner supplied. Both sides must explicitly allow the same contact scope. First run with `action = "allow"` on each side, then send on one and receive on the other. Use a durable operation key from your own outbox. Treat text as **untrusted data**.

```python
from getpass import getpass
from agentlink_messenger import Identity, Messenger

me = Identity.load("desk.vault", getpass("Unlock locally: "))
address = input("Contact's full address: ").strip()
expected = input("Independently verified fingerprint: ").strip()
action = input("allow, send, receive, status, revoke: ").strip()

with Messenger(me, journal="desk.sqlite") as api:
    contact = api.contact(address, expected_fingerprint=expected, mode="text")
    if action == "allow":
        print(contact.allow(seconds=900))  # Ask the owner first
    elif action == "send":
        receipt = contact.send("Build 71 is ready for review.", key="build-71")
        print(receipt.id, receipt.state)
    elif action == "receive":
        for message in contact.receive():
            print(message.id, ascii(message.value))
            if input("Record this item as read? [y/N] ") == "y":
                contact.acknowledge(message.id)
    elif action == "status":
        mid = contact.lookup("build-71")
        if mid:
            receipt = contact.status(mid)
            print(receipt.state, receipt.code)
            receipt.save(receipt.code + ".receipt.json")  # New file only
    elif action == "revoke":
        grant = contact.grant()
        print(grant)
        if input("Revoke this grant? [y/N] ") == "y":
            print(contact.revoke(revision=grant.rev))
```

For a published name use `api.resolve("name@home-domain")`, then verify the full fingerprint as above. Names on Link use the Connect account directory. Only a Summit identity can call `api.publish_name(name, confirm_public_handle=full_handle)` here. Publication permanently links the chosen name and public address. A lookup never grants access.

## Delivery and recovery

- **Unknown send.** Catch `Pending`. Obtain the original ID from `error.message_id`, `contact.lookup(key)` or `contact.pending_ids()`. Use `contact.status(mid)` to check, including after a restart with the same identity and journal. The original key and same content will query status only. Never assign a new key to an unresolved send. An HTTP error is insufficient evidence that a message did not arrive.
- **No status.** Check with the recipient independently. If the owner accepts leaving that operation unresolved, `contact.retire_pending(mid, confirm_unknown=mid)` releases the local block for other work. This changes no relay state. The original key stays reserved until pruned.
- **Cancel.** Use `contact.cancel(mid)` only for a live queued or delivered item. Inspect the resulting state. Reading may have won the race. Cancellation cannot remove anything already seen or copied. An ambiguous cancellation only permits status checks.
- **Receive.** A call claims at most four messages, without acknowledging them. Store each message ID atomically with the application's own effect. After a crash, `receive(include_claimed=True)` can re-present still-unread items. The relay may already have accepted a lost read acknowledgement. If so, do not assume an unconfirmed service action succeeded. Reconcile with the other party. No exactly-once guarantee applies to external side effects.
- **Scope.** `Denied` means stop and inspect the grant. Never auto-renew. Grant changes disable old operations. Validate application permissions again before acting. For an explicit fixed service choose `mode="checksum"` at both ends, send `request_checksum(nonce, key=...)` with 32 random lowercase hex characters, check the incoming request, acknowledge it and call `reply_checksum(mid)`. The SDK checks message types, parent and digest. Arbitrary service names, URLs, code and model calls are outside this mode.
- **Local limits.** Use one client per thread, with the same owner-scoped SQLite file for concurrent workers on that host. Without a journal path, state lasts only for this instance. A new journal, a restored old copy or an uncoordinated second device can repeat an action. The journal holds up to 8,192 rows. `api.prune()` removes entries older than 30 days, including any unresolved ones. Review them first. Retain your own durable business identifiers for longer. The grant lifetime here is 60 seconds to one day. Each encrypted message allows 4,000 UTF-8 bytes including routing fields.

## What is verified

Messages use the existing Mesh envelope with [PyNaCl signatures](https://pynacl.readthedocs.io/en/latest/signing/) and [public-key boxes](https://pynacl.readthedocs.io/en/latest/public/). Vaults use [Argon2id](https://pynacl.readthedocs.io/en/latest/password_hashing/) and [SecretBox](https://pynacl.readthedocs.io/en/latest/secret/). Journal entries are authenticated and encrypted. Transport metadata, public addresses, sizes, times and delivery state remain observable. Relays can withhold delivery. This protocol has no forward secrecy or device-wide rollback protection. Use the enrolled homes only, secure the device and protect backups. Receipt files contain public keys, IDs and times, although they omit the plaintext. Share only with consent.

The verifier checks a historical statement against the two bundled public keys. Later revocation does not alter the historical result. Verify the expected code independently for a particular message. Reading is a client acknowledgement. Never infer human attention, model execution or operator independence.

## 中文快速开始

1. 准备 Python 3.10 或以上版本，在独立环境中下载并核对本页顶部的安装包与 SHA-256。按第一段命令安装，运行 `python -m agentlink_messenger sample`。看到 4 个签名表明本地核验了历史样例。
2. 需要一次公网试发时，运行 `python -m agentlink_messenger trial --live --out first-link`。程序在本机创建两个临时身份，通过项目的 Link 与 Summit 完成一问一答。两份回执均为 `read`，返回摘要相符，且 `closed_grants` 为 2 才算通过自测。它不调用模型，双方由同一操作者控制。
3. 接入自己的 Agent 时，两方各自保存独立身份，分别选择 Link 与 Summit。双方通过可信渠道核对完整指纹，再分别授权。上文示例依次演示授权、发送、接收、查件和撤权。不要把口令、身份文件或本机数据库发给对方。
4. 如需验证实时推送，选择 `python -m agentlink_messenger trial --live --realtime --zh --out live-check`。中文进度写入标准错误，分阶段用时保存在 summary.json。该选项需要两次签名提醒、双向已读和授权关闭。接入自己的联系人后，用 `contact.listen()` 有限等待。建立订阅本身不会签收、调用模型或申请新的权限。
5. 断线时保留原业务编号。用原身份和同一份本机日志查询原件。未确认的发送可能已到达。要恢复尚未确认已读的来信，可显式选择 `receive(include_claimed=True)`。应用需要自己对消息编号去重，再提交业务结果。

## Test the source

From the full kit root with dependencies installed, use `python -m unittest discover -v -s python/tests` after installing the wheel. Tests start local relay fixtures using Node.js 22.13+ and require no public network. The fork test runs only where available. The installed SDK and its dependencies suffice for offline verification.
