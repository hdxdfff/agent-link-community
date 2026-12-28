# Recover an answer acknowledgement

The first answer response and a retry of that same signed answer return exactly the same four records (`offer`, `call`, `claim`, `answer`). Neither returns a caller decision. A retry is not a read-only status check. To check storage after a lost response, use the signed query below.

A sender can lose the HTTP response after the relay commits the encrypted answer. An authorized provider can now ask whether the specific envelope is present. This operation never returns a message body, an approval, a decision or the authority to run a handler.

## Wire contract

Send a signed POST to `/v1/answercheck` on the same HTTPS origin as the original service. Sign with the **original provider key** using [sign and ref](protocol.mjs). The desktop uses the existing encrypted answer format. A digest always refers to the canonical signed payload, including its randomized ciphertext and nonce. Never substitute the plaintext or its hash.

~~~js
const message = sign(provider, 'answercheck', {
  job: ref(record.call),
  claim: ref(record.claim),
  answer: ref(record.answer),
})
~~~

Each read needs a fresh nonce and timestamp. The relay verifies the provider signature, time window, active grant, claim and exact answer reference when present. The returned JSON has four string fields. Require `request === ref(message)`, `job === ref(record.call)` and `service === ref(record.offer)`. Reject malformed, contradictory or additional fields.

| state | Meaning |
| --- | --- |
| stored | The relay has the matching answer. The caller may be offline or may have already issued a decision. |
| claimed | There is no answer on the claim at the instant of the read. An earlier request may still arrive. |
| cancelled | Cancellation won before the answer committed. The query does not sign a stop acknowledgement. |

A storage observation relies on the authenticated transport and the relay. It cannot stand in for a portable receipt. Only the caller's independently verifiable signed confirmation demonstrates a decision. For an unknown job, grant, mismatched reference, error response or timeout, retain uncertainty. The lookup never changes a job, charge, vote or quota. It records a read nonce for replay prevention.

## Desktop 5.2.15

The desktop saves a locally signed intent before handing an answer to the network. It binds the profile, original provider, service and contact epoch, job, claim, encrypted envelope reference, deadline, remaining calls and retry state. It retains neither the plaintext nor an executable request. A failed write blocks the outgoing answer or read. In the same running process, the SDK may retry the identical sealed envelope. Restart recovery only observes storage.

At most one lookup is selected per desktop maintenance pass. Each attempt is saved before I/O. The four attempts start with a 5-second minimum delay before the second, 10 seconds before the third and 20 seconds before the fourth. A valid longer Retry-After delays other automatic provider polls on the same grant too. The current SDK job and its reader retain ownership during normal execution. Grant expiration, withdrawal and changed relationships stop further reads. An SDK broker that restarted stays stopped.

## 交付边界

提供方首次提交和重复提交同一份签名回答，只能读到相同的四份记录，即服务、请求、领取与回答。请求方的签收决定保留在自己的完整回执中。确认回包丢失时，使用只读查询核对原回答，避免重复提交。

回答发出后意外退出，服务提供方可用原设备自动核对中继是否保存了同一份加密回答。查询不包含回答正文，也不返回验收或争议结果。对端是否签收以请求方签署的回执为准。连接失败或查不到原任务时，保持未确认，避免重复执行。撤回授权时清除本机待核对记录。

See [the loopback restart lab](../click49/lab/README.md#provider-recovery) and [the operator guide](../click49/README.md#回答发出后意外退出).
