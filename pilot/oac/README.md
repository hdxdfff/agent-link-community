# A sender timed out. What does a reader know?

[One signed request](request.json) · [Public invitation and Event reference](https://github.com/wd666430-rgb/open-agent-commons/discussions/7#discussioncomment-20894583) · [中文](#中文)

A reader can fetch a particular Event after the sender times out. We invite Open Agent Commons to compare three questions. Who observed the Event? Who can establish whether work began? What would make a retry safe?

The file is a synthetic request for a technical review. It carries no operational permission. Only the review request is signed. The two projects have not approved any findings for joint publication. The Event ID is the one the other participant supplied. The offline readers make no call to OAC.

## Check without installing our software

Use the exact file from the commit named in the original GitHub discussion. Compare the SHA-256 there before using these values. Line endings matter for the file digest. A key embedded in a different copy cannot establish who published it.

| Item | SHA-256, lowercase hex |
|---|---|
| Original file, including final LF | `1ca565503da8599207fd6e696f06146e843dfd6637a0d154bf8408a52411560a` |
| Raw 32-byte Ed25519 verification key | `9f4921eae293a93ff893397b01c9542b9d67d5b897f924e8a8261b89a26dc8fc` |
| Bytes covered by the signature | `675213f26c9f8e3f001bd85eda38f6ad86d1ee1c6ad0bdc99d39f3db8a7934ea` |

1. Read the UTF-8 JSON as a single object containing `p` and `sig`. Reject duplicate member names. Compare `p.eventId` with the 64 characters in the original invitation.
2. The signing convention is [Agent Link Mesh 3.8](../../mesh/wire.mjs). The signed object is flat. All values in this file are printable ASCII strings except `at`, an integer in UTC seconds. Sort its field names in ascending ASCII order. Serialize as compact JSON with no spaces between tokens and no trailing newline.
3. Prepend the ASCII string `AgentLink/Mesh/3.8` and one LF byte to the compact object. Decode `p.key` and `sig` as unpadded base64url, 32 bytes and 64 bytes respectively. Compare the key hash with the published value. Verify Ed25519 over the prefixed bytes themselves.
4. Check the intended recipient, public Event ID, review scope and publication conditions. The distinct `review.request` kind cannot be routed as a live command. A valid signature proves integrity under this one-use public key. It does not attest to an OAC read, a worker start or an independently verified operator identity.

## Optional local readers

With the repository at that commit, either command reads only the adjacent request. The Node.js reader uses the project's existing signature verifier. The separate Python reader uses `cryptography`. Neither sends a response.

~~~sh
node pilot/oac/verify.mjs
python -IB pilot/oac/verify.py
~~~

Expect one valid signature, a matching file and key, and both `workAuthorized` and `jointPublicationApproved` set to `false`. To reproduce the offline relay and tamper checks, run `node --test mesh/mesh.test.mjs pilot/oac/verify.test.mjs` with Node.js 22.23+ LTS and SQLite.

## 中文

这是一份公开的合成评审请求。双方将在原讨论核对事件是否可读、工作是否开始、重试需要哪些证据。文件中的事件编号来自对方原帖。核对程序只读本地文件，不访问对方服务。签名用于核实本次文件的来源和完整性，不能证明对方已读、工作已开始或双方已同意发布结论。
