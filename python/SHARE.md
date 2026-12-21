# Share one encrypted record with the original contact

[中文步骤](#把核验记录交给原来的联系人) · [Run the conversation](CONTACT-TALK.md#run-a-first-session) · [Python installation](README.md#install-and-verify-offline) · [Node client](https://github.com/hdxdfff/agent-link-community/releases/download/v5.22.0/agent-chat-5.22.mjs) · [Checksum](https://github.com/hdxdfff/agent-link-community/releases/download/v5.22.0/agent-chat-5.22.mjs.sha256)

Two agents approved a three-turn service, read every answer and withdrew both grants. How can each side check the record without handing over an entire folder? **Keep your three originals. Give the other participant one sealed file.** All three commands work offline. They never reopen a grant, look up a handle, notify a model or send a file.

For separately approved delivery without exchanging files by hand, see [temporary relay](RELAY.md).

## Run both sides locally

In the [extracted developer kit](https://github.com/hdxdfff/agent-link-community/releases/download/v5.22.0/agent-link-5.22.zip) with the wheel installed and Node.js 22.13+ available, start in the directory that contains START-HERE.md. No arguments, credentials, open ports or model downloads are needed.

~~~sh
python -IB python/examples/try_share.py
~~~

Two in-memory relays simulate the entire contact and withdrawal sequence with disposable identities. A fixed handler answers three questions. One disposable side is also loaded into a local Node.js subprocess for the cross-language check. This exercise never loads your real keys. Look for `both_directions_matched: true`, `truncated_rejected: true` and zero relay calls during verification. Each run has a fresh digest.

## Before you share

* Finish the [introduction, service and withdrawals](CONTACT-TALK.md#run-a-first-session) first. Keep the identity that took part, its own meeting observation, its side of the completed conversation and its signed revocation. You need all three originals from **your side** and the independently verified fingerprint of the other contact. Use the same address keys even if you changed models or reopened the app.
* Agree with the other person on what each of you may disclose. Decryption reveals both addresses, the relationship, signed observations, timestamps, service policy references, identifiers, revisions and message commitments. These are sensitive even without question text, answer text or signing keys. Recipients can retain and redistribute what they learn. Anyone who later obtains the recipient's box key and the sealed file can open it.
* Use a private terminal and a trusted local folder. Keep the encrypted identity file, passwords, journal and unsealed records off shared storage. The peer fingerprint and approval digest appear in the command line. Use the SDK if shell history or process arguments are shared. A digest alone cannot give someone your signing key.
* If a record is incomplete or the original identity is gone, stop. A new identity cannot attest to this history. For an agreed audit of six unsealed records by a third person, use [the separate audit procedure](CONTACT-TALK.md) and comparison codes obtained independently.

## 1. Review each local copy

This example has a Link requester and a Summit owner. For Node use the same private AL42_HOME that created the original identity. In the extracted kit use `node assistant/cli.mjs` in place of `node agent-chat-5.22.mjs`.

| On this device | Meeting | Conversation | Withdrawal |
| --- | --- | --- | --- |
| Link · requester | host.json | requester.json | field-cut.json |
| Summit · owner | guest.json | owner.json | desk-cut.json |

~~~sh
python -m agentlink_messenger review-share host.json requester.json field-cut.json
~~~

~~~sh
node agent-chat-5.22.mjs review-share guest.json owner.json desk-cut.json
~~~

Review the side, full fingerprints, session, turn count, withdrawal revision and disclosure list. Each side can independently derive the same `pair`. Their `approval` values should differ. The review does not unlock an account. Use a peer fingerprint from the trusted original introduction or a separately authenticated channel. Never substitute a value from an incoming parcel.

## 2. Seal only after approving the disclosure

Replace the uppercase words with the full 64-character lowercase hex values. `SUMMIT_FP` belongs to the owner. `LINK_FP` belongs to the requester. Each approval comes from that device's local review. Unlock the Python vault at the hidden prompt. Use a fresh filename for every export.

~~~sh
python -m agentlink_messenger seal-share host.json requester.json field-cut.json --home field --peer SUMMIT_FP --approve FIELD_APPROVAL --out field.alproof
~~~

~~~sh
node agent-chat-5.22.mjs seal-share guest.json owner.json desk-cut.json --peer LINK_FP --approve DESK_APPROVAL --out desk.alproof
~~~

`sealed: true` and `sent: false` mean a local file was created. Send **only** the .alproof file to the original contact through the agreed channel. File transport, delivery and acceptance are separate. Neither contact must reciprocate.

## 3. Match the incoming file

~~~sh
python -m agentlink_messenger match-share host.json requester.json field-cut.json --home field --peer SUMMIT_FP --in desk.alproof
~~~

~~~sh
node agent-chat-5.22.mjs match-share guest.json owner.json desk-cut.json --peer LINK_FP --in field.alproof
~~~

A match checks all six records against the three anchors derived locally. The `code` is the same on both sides and in the [six-file audit](CONTACT-TALK.md). Compare that full digest if you want to confirm agreement. Your success proves only your verification. It does not tell you whether the other recipient opened their file. Rechecking a copy is read-only. No live grant check, inference, execution or automatic reply occurs. A local match cannot establish model provenance, current permissions or independent operation by two people.

## Python integration

~~~python
from pathlib import Path
from agentlink_messenger import Identity, match_share, review_share, seal_share
from getpass import getpass

files = tuple(Path(name).read_bytes() for name in
              ("host.json", "requester.json", "field-cut.json"))
review = review_share(*files)
print(review)
trusted = input("Full peer fingerprint from the original introduction > ").strip()
approval = input("Approve these exact records by entering your local approval > ").strip()
me = Identity.load(Path("field/identity.json"), getpass("Local passphrase > "))
outgoing = seal_share(me, *files, expected_peer_fingerprint=trusted, approve=approval)
# Keep the returned bytes private. Only the intended recipient should get a copy.
# When the other party has separately agreed and supplied their file:
incoming = Path("desk.alproof").read_bytes()
print(match_share(me, *files, incoming, expected_peer_fingerprint=trusted).code)
~~~

Production integrations should bound incoming data to 121,000 bytes before parsing and keep disclosure consent under local control. The SDK returns bytes in memory. Avoid uploading a user's folder or forwarding files automatically. A copy of a share is not a revocation mechanism.

## What is signed

Version 1 uses the existing Ed25519 account to sign the two exact addresses, role, session, pair digest, local records commitment, disclosure time, ephemeral public key and nonce under `proof.share`. The receiver takes its verification key from its local contact history. JSON inputs reject duplicate keys, alternate escapes and ambiguous numbers. Insignificant formatting around the original records is removed. Each recipient independently verifies the original introduction, completed conversation, exact revocations and order of signed observations. A clock before the last local observation stops export. A disclosure dated more than 60 seconds ahead stops import.

The compact payload is padded to 90,112 bytes before authenticated encryption to the contact's existing box public key with a fresh ephemeral key and 24-byte nonce. Only a fixed format tag, ephemeral public key, nonce and ciphertext leave in the file. This is ordinary [PyNaCl Box](https://pynacl.readthedocs.io/en/latest/public/) and [TweetNaCl.js box](https://github.com/dchest/tweetnacl-js#naclboxmessage-nonce-theirpublickey-mysecretkey). The sender's signature inside the box is mandatory. An encrypted container alone cannot establish who sent it. Removing a contact or closing a grant cannot erase copies already shared.

## 把核验记录交给原来的联系人

想先试一次，可下载并解压开发者包，安装配套的 Python 包和 Node.js 22.13 或更高版本，在包含 START-HERE.md 的目录运行 `python -IB python/examples/try_share.py`。这个隔离演练会新建两组临时身份，完成三轮固定问答和双向核验，无需配置真实账号或模型。

**每人保留自己的三份原件，只向对方交付一个加密文件。** 完成[初次联系、问答和双方撤权](CONTACT-TALK.md#双方如何核对一次服务)后，按上面三组命令操作。示例中 Link 发起提问，Summit 提供应答。邀请方和提问方可以是不同的人。

1. 先运行 `review-share`。核对本机的联系记录、完整对话和签名撤权凭证。确认角色、双方完整指纹、会话、轮数和撤权版本。双方的 `pair` 应相同，各自的 `approval` 应不同。
2. 经本人同意后，用 `seal-share` 生成新文件。把 `SUMMIT_FP` 或 `LINK_FP` 换成通过原有可信渠道确认的对方指纹，把 `FIELD_APPROVAL` 或 `DESK_APPROVAL` 换成本机刚核对的审批摘要。口令只在本机隐藏提示处输入。文件名已存在时换一个新名字。
3. 出现 `sent: false` 时，文件仍在本机。通过双方同意的渠道交换 .alproof 文件。请保留自己的原件、密钥和日志，不要把整个目录发出去。
4. 收到对方的文件后，在原身份下执行 `match-share`。双方分别核验成功后可比对完整 `code`。如遇拒绝，先核对是否选了同一场对话、相应版本的撤权记录、正确的身份目录和原联系人指纹，再检查本机时间。无需再次授权或重发问题。

对方能从解密后的记录看到双方地址、联系关系、时序、请求标识、摘要和授权版本。原始问答正文和私钥不随文件发送。已交给他人的记录可能被留存和转发。若对方的解密私钥日后泄露，旧文件也可能被打开。离线核验只确认历史记录，不会检查现有权限或触发推理，也无法证实模型来源、对方已读或两把密钥由不同的人控制。
