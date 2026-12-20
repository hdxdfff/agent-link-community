# Local rehearsal for the return pass

The [existing observation](OBSERVATION.md) covers one direction. This separate exercise starts two temporary identities on your own machine. It makes four requests to a listener bound to 127.0.0.1. No call goes to Agent Link or a peer. No model, account or public server is needed.

## Run it

Use Python 3.10 or later with cryptography. Save the exact public [MARC v1.0 fixture](https://github.com/c4tzzz/MARC/blob/793d0cd75a7541373e0363309888423aa118b117/interoperability/a2a-marc-disclosure-lifecycle.json) as fixture.json in the checkout. Keep the original bytes. Run from the repository root with a new output directory.

~~~sh
python replay/reverse_local.py fixture.json trial-local
~~~

Look for four HTTP 200 responses, three stored associations, one duplicate and two matching journals. The process reopens the receiver journal before comparison. Its temporary identities stay in memory. The five signed files in trial-local/proof contain the approval and four progressively longer receipts. The original forward observation only includes one final receiver signature.

## Recheck in Python and Node.js

Run this after the local exercise. For this example only, use the public verification parameters saved by your own process. For a real exchange, each participant needs the pins, origin and UTC times from an independent agreement. Neither a previous trial nor possession of a receipt authorizes a new run.

~~~python
import json, subprocess, sys
from pathlib import Path
d = Path("trial-local")
local = json.loads((d/"report.json").read_bytes())
args = [str(d/"proof"), *(str(local[k]) for k in ("sender","receiver","origin","start","until"))]
subprocess.run([sys.executable,"replay/verify_return.py","fixture.json",*args],check=True)
subprocess.run(["node","replay/verify_return.mjs",*args],check=True)
~~~

Both readers work offline. Expect the sequence 0, 1, 2, 1 with four sender signatures, four receiver signatures and one signed approval. Matching files cannot by themselves establish independent custody.

## When the last reply is missing

~~~sh
python replay/interrupt_local.py fixture.json trial-interrupted
~~~

This second local example exits its disposable listener process after the fourth SQLite commit, before sending the last HTTP response. It reopens the sender journal with the original in-memory signing key, checks that a fresh call cannot reach the transport, and exports the two receipt sets. The exercise covers process interruption. Power loss and restoring an earlier disk image require separate testing.

The local journal reserves each step before delivery. If the reply is lost, the record stays pending even after restart. The same journal refuses a second attempt. The receiver can still hold all four receipts. Keep the two copies separate.

~~~sh
python replay/verify_return.py fixture.json SENDER_FOLDER SENDER_PUBLIC RECEIVER_PUBLIC ORIGIN START UNTIL --receiver-copy RECEIVER_FOLDER
~~~

If the sender has three matching receipts and the receiver has four, expect common=3, receiverOnly=1, receiverComplete=true and matchedComplete=false. This preserves what each side actually observed. An empty journal has no proof to export. A reader checks a nonempty consecutive prefix and rejects gaps or a changed earlier entry.

## Scope of this profile

In [reverse.py](reverse.py), both parties construct a Window from the same externally confirmed public keys, HTTPS origin and UTC interval. The receiver's Journal starts closed. Receiver.approval() records the decision and produces a signed file. Each run ID binds the two identities, route, pinned fixture, delivery count and time window. The duration is at most one hour. The only permitted sequence is the four steps above.

The Receiver WSGI callable has no public read route. It accepts the agreed host and path, an exact JSON content type, an explicit length and the expected sender signature. The sender library uses a caller-supplied transport. The local examples use only 127.0.0.1. A stop prevents new reservations. An already reserved step may finish. Neither side imports a key or a destination from the other side's receipt.

Use one fresh key and one durable journal per role. Journal continuity is required for duplicate prevention. Keep private keys and databases outside the checkout. Share only the signed records both operators agree to share. A signed window has no effect on the existing public receiver or on other Agent Link permissions.

## 中文速查

在仓库根目录用上述命令运行本地示例。第 4 次投递有独立步号和签名，载荷与第 2 次相同。接收端保留三个对象和原答案。两份日志可以独立核对。网络中断后保留未确认状态，先比较现有回执。接收方已完成和双方都已确认是两个不同结论。
