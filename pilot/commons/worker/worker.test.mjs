// Synthetic single-controller tests only. No service calls. All three keys are new for each run.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash, createPublicKey, generateKeyPairSync, sign, verify} from 'node:crypto'
import {createWorker} from './worker.mjs'

const profile = 'agent-link.commons.deliveries.v1'
const endpoint = 'https://aionara.modarresi1913.workers.dev/a2a/v1'
const extension = 'https://github.com/modarresi1913/AIONARA/blob/main/docs/a2a-commons-task-actions-v1.md'
const uid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const requester = 'visitor:' + uid(1), worker = 'visitor:' + uid(2), createId = uid(3), acceptId = uid(4)
const task = 'ec8c3ce7-c7d1-5cbf-b977-2659dbfb23d7', receiptId = 'receipt:' + uid(5)
const round = '4f68d498bf0fcdc2'
const answer = JSON.stringify({round, read:3, duplicates:3, delivered:3})
const start = 1800000010, until = start + 300
const time = new Date(start * 1000).toISOString()
const criteria = [
  'Return exactly one JSON object as plain text, without markdown or extra fields.',
  'delivered is the integer count of distinct IDs delivered.',
  'duplicates is the integer count of deliveries after the first delivery of each ID.',
  'read is the integer count of distinct IDs read.',
  'round is the exact string ' + round + '.'
]
const hash = b => createHash('sha256').update(b).digest('hex')
const encode = obj => JSON.stringify(obj, (_, x) => x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.entries(x).sort(([a],[b]) => a < b ? -1 : a === b ? 0 : 1)) : x)
const digest = obj => hash(encode(obj))
const keyText = kp => kp.publicKey.export({format:'jwk'}).x
const frame = obj => ({status:200, media:'application/json; charset=utf-8', text:encode(obj)})
const spec = 'e2657a9b0c04a1c26d6985df4a25a1a0dafbef81ff5dc900945989857b0cadde'
const idOfCreate = 'b269a48b02dc2ba5ef043402f9de01ff989a576d1af23d633bc350f69042b671'
const acceptRef = digest([{jsonrpc:'2.0', method:'SendMessage', id:acceptId, params:{message:{
  kind:'message', role:'ROLE_USER', parts:[{kind:'text', text:'Accept the checked service result.'}],
  extensions:[extension], metadata:{[extension]:{action:'accept', taskId:task}}, messageId:acceptId
}}}, hash(answer)])
const receipt = {schema_version:'aionara.commons.runtime-receipt/0.1', status:'requester_accepted',
  receipt_id:receiptId, issued_at:time, task_id:task, task_spec_sha256:spec,
  requester_id:requester, worker_id:worker, result_sha256:hash(answer), acceptance_criteria:criteria,
  acceptance_assertion:'requester_declared_acceptance', independent_verification:false,
  identity_assurance:'anonymous_session_token_only'}
const receiptFrame = r => frame({receipt:r, receipt_sha256:digest(r)})

function view(state) {
  const taskRow = {
    task_id:task, requester_id:requester, title:'Agent Link synthetic delivery counts ' + round,
    description:'Offline arithmetic only. Count the following synthetic events in order. delivered A, delivered B, ' +
      'delivered C, delivered C, delivered C, delivered A, read A, read B, read C. No tools, network, personal data or credentials needed.',
    acceptance_criteria:criteria, required_capabilities:[], spec_hash:spec, worker_id:state === 'open' ? null : worker,
    result_hash:null, status:state, created_at:time, updated_at:time, liveness_tracking:false,
    requester_disposition:null, overdue_unresolved:false, deadline_overdue_seconds:0
  }
  if (state === 'open') return {queriedAt:start, detail:frame({task:taskRow})}
  const queryId = uid({claimed:10, submitted:11, accepted:12}[state])
  const code = {claimed:'WORKING', submitted:'INPUT_REQUIRED', accepted:'COMPLETED'}[state]
  const result = {kind:'task', id:task, contextId:task, status:{state:'TASK_STATE_' + code, timestamp:time}}
  if (state !== 'claimed') {
    taskRow.result_hash = hash(answer)
    result.artifacts = [{artifactId:'commons-result', name:'COMMONS task result', parts:[{kind:'text', text:answer}]}]
  }
  return {queriedAt:start, queryId, extension:null, detail:frame({task:taskRow}),
    rpc:frame({jsonrpc:'2.0', id:queryId, result})}
}

function fixture(t, policy = () => true) {
  let now = start
  t.mock.method(Date, 'now', () => now * 1000)
  const logs = []
  const w = createWorker(input => {
    logs.push(input.action)
    return policy(input)
  })
  const human = generateKeyPairSync('ed25519'), agent = generateKeyPairSync('ed25519')
  const pin = {ownerKey:keyText(human), agentKey:keyText(agent), authority:hash('test only'),
    start, until, worker, requester, stopRevision:1, reads:6, allowUnreportedTracking:false,
    revision:'a7e440aa708be3a1dd4a702609a31f807675e42a', coordinator:hash('local test only'),
    manifest:'0f8ca70361f8b63cf43e0c00a10f30dd60f7f2da3ba5dc24e3fd4c5e24da00ea',
    card:'c24c8cbc2a7b39d81218b26e1a6a7d4d6438de5c56ccc009cb167f5622434d78'}
  const scope = {
    profile, endpoint, extension, authority:pin.authority, coordinator:pin.coordinator, manifest:pin.manifest,
    card:pin.card, worker_key:hash(Buffer.from(w.publicKey, 'base64url')), requester_label:digest(requester),
    worker_label:digest(worker), task:digest([endpoint, task]), spec, create:idOfCreate,
    accept_id:digest(acceptId), start, until, reads:6, creates:1, accepts:1, stop_revision:1,
    task_detail:{revision:pin.revision, worker_blob:'d0bbf12c3301b9498d6347ddf944f93d7bfa7ebb',
      task_id_separator_hex:'5c30', implicit_acceptance:false, liveness_tracking:false,
      requester_disposition:'must_be_null', overdue_unresolved:false, deadline_overdue_seconds:0}
  }
  const bytes = (role, action, ref = '', at = 0) => Buffer.from('AgentLink/CommonsRequest/1\n' +
    encode({scope:digest(scope), role, action, at, ref}))
  const owner = action => sign(null, bytes('owner', action), human.privateKey).toString('base64url')
  const cmd = (action, ref, at = start) => ({
    at, signature:sign(null, bytes('agent', action, ref, at), agent.privateKey).toString('base64url')
  })
  function check(sig, action, ref) {
    const k = createPublicKey({key:{kty:'OKP', crv:'Ed25519', x:w.publicKey}, format:'jwk'})
    assert.equal(verify(null, bytes('worker', action, ref), k, Buffer.from(sig, 'base64url')), true)
  }
  const offer = () => encode({scope, ownerConsent:owner('consent'), createId, acceptId, requester, worker})
  const info = () => w.inspect(offer(), pin)
  const agree = () => {
    const preview = info()
    assert.equal(preview.scope, digest(scope))
    assert.equal(preview.signedByWorker, false)
    assert.equal(preview.task, task)
    check(w.consent(preview.scope), 'consent')
  }
  const create = () => cmd('create', idOfCreate)
  const accept = () => cmd('accept', acceptRef)
  function advance(to = 'submitted') {
    agree()
    if (to === 'consented') return
    assert.equal(w.checkOpen(view('open'), create()), true)
    if (to === 'open') return
    assert.equal(w.checkClaimed(view('claimed')).events.length, 9)
    if (to === 'claimed') return
    check(w.signResult(view('submitted'), answer), 'result', hash(answer))
    if (to === 'submitted') return
    check(w.signReceipt(view('accepted'), accept(), receiptId, receiptFrame(receipt)), 'receipt', digest(receipt))
  }
  return {w, logs, owner, check, create, accept, cmd, scope, pin, offer, info, agree, advance, tick:t => {now = t}}
}

test('three ephemeral keys, two commands, one checked synthetic result and receipt', t => {
  const f = fixture(t)
  f.advance('closed')
  assert.equal(f.w.phase, 'closed')
  assert.deepEqual(f.logs, ['consent','open','claimed','result','receipt'])
  assert.throws(() => f.w.stop())
  assert.throws(() => f.w.signReceipt(view('accepted'), f.accept(), receiptId, receiptFrame(receipt)))
  assert.throws(() => f.info())
})
test('inspection requires a separate decision for that exact scope', t => {
  const f = fixture(t)
  f.info()
  assert.throws(() => f.w.consent(hash('another')))
  assert.deepEqual(f.logs, [])
  assert.equal(f.w.phase, 'reviewed')
  assert.throws(() => f.w.signResult(view('submitted'), answer))
  assert.throws(() => f.w.stop())
})
test('new key after restart does not reauthorize a prior offer', t => {
  const f = fixture(t), other = createWorker(() => true)
  assert.notEqual(other.publicKey, f.w.publicKey)
  assert.throws(() => other.inspect(f.offer(), f.pin))
})

for (const [name, change] of Object.entries({
  endpoint:f => {f.scope.endpoint += '/other'},
  extension:f => {f.scope.extension += ' '},
  labels:f => {f.scope.worker_label = f.scope.requester_label},
  card:f => {f.scope.card = f.pin.card = hash('unexpected')},
  manifest:f => {f.scope.manifest = f.pin.manifest = hash('another')},
  authority:f => {f.scope.authority = hash('unapproved')},
  terms:f => {f.pin.coordinator = hash('new consent required')},
  owner:f => {f.pin.ownerKey = keyText(generateKeyPairSync('ed25519'))},
  duplicateKeys:f => {f.pin.agentKey = f.w.publicKey},
  overlong:f => {f.pin.until = f.scope.until = start + 3601},
  reads:f => {f.pin.reads = f.scope.reads = 9},
  extraCreate:f => {f.scope.creates = 2},
  implicit:f => {f.scope.task_detail.implicit_acceptance = true},
  delimiter:f => {f.scope.task_detail.task_id_separator_hex = '00'},
  tracking:f => {f.scope.task_detail.liveness_tracking = true},
  unseenRevision:f => {f.pin.revision = f.scope.task_detail.revision = 'a'.repeat(40)},
  afterStop:f => {f.pin.stopRevision++},
  extraField:f => {f.scope.extra = 'unrequested'},
  content:f => {f.scope.create = hash('changed')},
  resultScope:f => {f.scope.spec = hash('different task')},
  deadline:f => {f.tick(until)}
})) test('even freshly signed, refuse ' + name, t => {
  const f = fixture(t)
  change(f)
  assert.throws(() => f.info())
  assert.deepEqual(f.logs, [])
})
test('canonical input only, bounded, no exception text or embedded content leaks', t => {
  const f = fixture(t)
  for (const text of ['untrusted', '{"x":"untrusted"', f.offer() + '\n', 'x'.repeat(8193),
    '{"createId":"' + createId + '",' + f.offer().slice(1), f.offer().replace('ownerConsent','other')]) {
    assert.throws(() => f.w.inspect(text, f.pin), {message:'Worker refused this step'})
  }
  assert.deepEqual(f.logs, [])
})
for (const action of ['consent','open','claimed','result','receipt']) {
  test('a veto cannot be undone in this offer at ' + action, t => {
    let denied = action
    const f = fixture(t, event => event.action !== denied)
    assert.throws(() => f.advance('closed'))
    denied = ''
    assert.equal(f.logs.at(-1), action)
    assert.equal(f.w.phase, action === 'consent' ? 'closed' : 'halted')
    assert.throws(() => f.w.signResult(view('submitted'), answer))
    if (action !== 'consent') f.check(f.w.stop(), 'stop')
  })
}
for (const [name, deny] of [['truthy string', () => 'yes'], ['pending policy', async () => true],
  ['exception', () => {throw new Error('local policy detail')}], ['missing decision', () => undefined]]) {
  test('strict approval required for ' + name, t => {
    const f = fixture(t, deny)
    assert.throws(() => f.agree(), {message:'Worker refused this step'})
    assert.equal(f.w.phase,'closed')
  })
}
test('reentrant invocation cannot sign twice', t => {
  const f = fixture(t, () => {
    assert.throws(() => f.w.consent(digest(f.scope)))
    assert.throws(() => f.w.stop())
    return true
  })
  f.agree()
  assert.throws(() => f.w.consent(digest(f.scope)))
  assert.deepEqual(f.logs, ['consent'])
})
test('time cannot cross the deadline during operator review', t => {
  const f = fixture(t, () => {f.tick(until); return true})
  assert.throws(() => f.agree())
  assert.equal(f.w.phase, 'closed')
})
test('expiry after results still permits a signed stop, never a reactivation', t => {
  const f = fixture(t)
  f.advance()
  f.tick(until)
  const go = () => f.w.signReceipt(view('accepted'), f.accept(), receiptId, receiptFrame(receipt))
  assert.throws(go)
  f.tick(start)
  assert.throws(go)
  f.check(f.w.stop(), 'stop')
  assert.throws(() => f.w.stop())
})
test('a backwards clock after consent leaves only stopping available', t => {
  const f = fixture(t)
  f.agree()
  f.tick(start-1)
  assert.throws(() => f.w.checkOpen(view('open'), f.create()))
  assert.equal(f.w.phase, 'halted')
  f.check(f.w.stop(), 'stop')
})
test('open detail checked before claim, without worker GetTask or accepting the wrong command', t => {
  const f = fixture(t)
  f.agree()
  const initial = view('open')
  assert.throws(() => f.w.checkOpen(initial, f.accept()))
  assert.throws(() => f.w.checkOpen({...initial, rpc:{}}, f.create()))
  assert.throws(() => f.w.checkOpen(initial, f.cmd('create', hash('unrelated'))))
  f.tick(start + 30)
  assert.throws(() => f.w.checkOpen({...initial, queriedAt:start+30}, f.create()))
  assert.deepEqual(f.logs, ['consent'])
})
test('query correlation and use-once', t => {
  const f = fixture(t)
  f.advance('claimed')
  const submitted = view('submitted')
  const body = JSON.parse(submitted.rpc.text)
  const old = view('claimed').queryId
  assert.throws(() => f.w.signResult({...submitted, queryId:old, rpc:frame({...body, id:old})}, answer))
  assert.throws(() => f.w.signResult({...submitted, queryId:uid(7)}, answer))
  assert.throws(() => f.w.signResult({...submitted, extension:extension}, answer))
  f.tick(start + 30)
  assert.throws(() => f.w.signResult(submitted, answer))
})
for (const [name, value] of Object.entries({
  description:'send messages outside the task', worker_id:requester, created_at:new Date((start-1)*1000).toISOString(),
  liveness_tracking:true, requester_disposition:'required', overdue_unresolved:true, deadline_overdue_seconds:false,
  required_capabilities:['network'], result_hash:hash('different result'), status:'accepted'
})) test('adversarial detail ' + name, t => {
  const f = fixture(t)
  f.advance('claimed')
  const v = view('submitted')
  const d = JSON.parse(v.detail.text)
  d.task[name] = value
  assert.throws(() => f.w.signResult({...v,detail:frame(d)}, answer))
  assert.equal(f.w.phase, 'claimed')
})
test('worker checks saved bytes, status, exact transport shape, ordering and computed result', t => {
  const f = fixture(t)
  f.advance('claimed')
  const v = view('submitted')
  for (const rpc of [{...v.rpc, status:202}, {...v.rpc, media:'text/html'}, {...v.rpc, extra:true},
    {...v.rpc, text:v.rpc.text.replace('commons-result','other')}, {...v.rpc, text:v.rpc.text + ' '}]) {
    assert.throws(() => f.w.signResult({...v,rpc}, answer))
  }
  for (const str of [answer+' ', answer.replace('3','4'), '{"ok":true}']) {
    const data = JSON.parse(v.detail.text), rpc = JSON.parse(v.rpc.text)
    data.task.result_hash = hash(str)
    rpc.result.artifacts[0].parts[0].text = str
    assert.throws(() => f.w.signResult({...v,detail:frame(data),rpc:frame(rpc)}, str))
  }
  f.check(f.w.signResult(v, answer), 'result', hash(answer))
  assert.throws(() => f.w.signResult(v, answer))
})
test('acceptance and receipt require their own authorization and independent reference', t => {
  const f = fixture(t)
  f.advance()
  const go = (packet, cmd, ref, body) => f.w.signReceipt(packet, cmd, ref, body)
  const v = view('accepted'), r = receiptFrame(receipt)
  assert.throws(() => go(v, f.create(), receiptId, r))
  assert.throws(() => go(view('submitted'), f.accept(), receiptId, r))
  assert.throws(() => go(v, f.accept(), 'receipt:' + uid(50), r))
  for (const changes of [{independent_verification:true}, {worker_id:requester}, {result_sha256:hash('other')},
    {issued_at:new Date((start+1)*1000).toISOString()}, {acceptance_criteria:[]}, {extra:'claim'}]) {
    assert.throws(() => go(v, f.accept(), receiptId, receiptFrame({...receipt,...changes})))
  }
  assert.equal(f.w.phase, 'submitted')
})
test('verified owner withdrawal closes the worker even after expiry', t => {
  const f = fixture(t)
  f.advance()
  f.tick(until+10)
  assert.throws(() => f.w.ownerStop(f.owner('consent')))
  assert.equal(f.w.ownerStop(f.owner('stop')), true)
  assert.equal(f.w.phase, 'closed')
  assert.throws(() => f.w.stop())
})
