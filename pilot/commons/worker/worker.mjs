// A single-use COMMONS worker for one synthetic trace. No transport or private-key import/export.
import {createHash, createPublicKey, generateKeyPairSync, sign, verify} from 'node:crypto'
import {Buffer} from 'node:buffer'

const endpoint = 'https://aionara.modarresi1913.workers.dev/a2a/v1'
const extension = 'https://github.com/modarresi1913/AIONARA/blob/main/docs/a2a-commons-task-actions-v1.md'
const profile = 'agent-link.commons.deliveries.v1'
const older = '75426be5045e259fb84814acff64e13b03ab2b90'
const newer = ['a7e440aa708be3a1dd4a702609a31f807675e42a', 'e00adf50032c150156885778393265b79ecc6e4d']
const digest = value => sha(canonical(value))
const sha = text => createHash('sha256').update(text).digest('hex')
const uuid = id => typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)
const label = text => typeof text === 'string' && text.startsWith('visitor:') && uuid(text.slice(8))
const fingerprint = text => typeof text === 'string' && /^[a-f0-9]{64}$/.test(text)
const stamp = () => Math.floor(Date.now() / 1000)

function need(condition) {
  if (!condition) throw new Error('Worker check failed')
}
function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}'
  }
  need(value === null || typeof value === 'boolean' || typeof value === 'string' || Number.isSafeInteger(value))
  return JSON.stringify(value)
}
function same(one, two) {
  need(canonical(one) === canonical(two))
}
function keys(object, fields) {
  need(object && Object.getPrototypeOf(object) === Object.prototype)
  need(fields.length === Object.keys(object).length && fields.every(k => Object.hasOwn(object, k)))
}
function decode(text) {
  need(typeof text === 'string' && text.length > 0 && Buffer.byteLength(text) <= 8192)
  const data = JSON.parse(text)
  need(canonical(data) === text)
  return data
}
function raw(text, size) {
  need(typeof text === 'string' && text.length <= 86)
  const bytes = Buffer.from(text, 'base64url')
  need(bytes.length === size && bytes.toString('base64url') === text)
  return bytes
}
function claim(scope, role, action, ref = '', at = 0) {
  return Buffer.from('AgentLink/CommonsRequest/1\n' + canonical({scope, role, action, ref, at}))
}
function check(publicKey, signature, message) {
  raw(publicKey, 32)
  const key = createPublicKey({key:{kty:'OKP', crv:'Ed25519', x:publicKey}, format:'jwk'})
  need(verify(null, message, key, raw(signature, 64)))
}
function rpc(id, text, action) {
  return {jsonrpc:'2.0', method:'SendMessage', id, params:{message:{
    kind:'message', role:'ROLE_USER', messageId:id, parts:[{kind:'text', text}],
    extensions:[extension], metadata:{[extension]:action}
  }}}
}

// Reconstruct the only permitted task. No instructions are read from the owner or the service.
function trace({requester, createId, acceptId}) {
  const b = Buffer.from(sha(requester + '\\0' + createId).slice(0,32), 'hex')
  b[6] = (b[6] & 15) | 80
  b[8] = (b[8] & 63) | 128
  const task = b.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.+)$/, '$1-$2-$3-$4-$5')
  const round = sha(profile + '/' + createId).slice(0,16)
  const seed = Buffer.from(round, 'hex')
  const ids = 'ABCD'.slice(0, 2 + seed[0] % 3).split('')
  const repeats = Array.from({length:1 + seed[2] % 3}, (_, i) => ids[seed[3+i] % ids.length])
  const seen = ids.slice(0, 1 + seed[1] % ids.length)
  const events = [...ids, ...repeats].map(id => 'delivered ' + id).concat(seen.map(id => 'read ' + id))
  const title = 'Agent Link synthetic delivery counts ' + round
  const description = 'Offline arithmetic only. Count the following synthetic events in order. ' +
    events.join(', ') + '. No tools, network, personal data or credentials needed.'
  const criteria = [
    'Return exactly one JSON object as plain text, without markdown or extra fields.',
    'delivered is the integer count of distinct IDs delivered.',
    'duplicates is the integer count of deliveries after the first delivery of each ID.',
    'read is the integer count of distinct IDs read.',
    'round is the exact string ' + round + '.'
  ]
  const spec = {task_id:task, requester_id:requester, title, description, acceptance_criteria:criteria}
  const create = rpc(createId, 'Request counts for a synthetic delivery trace.',
    {action:'create', title, description, acceptanceCriteria:criteria})
  const accept = rpc(acceptId, 'Accept the checked service result.', {action:'accept', taskId:task})
  const expected = {round, read:seen.length, duplicates:repeats.length, delivered:ids.length}
  return {task, round, events, criteria, spec, create, accept, expected}
}

function review(text, local, workerKey) {
  const offer = decode(text)
  keys(offer, ['scope','ownerConsent','requester','worker','createId','acceptId'])
  const {scope:s, ownerConsent, requester, worker, createId, acceptId} = offer
  need(uuid(createId) && uuid(acceptId) && createId !== acceptId)
  need(label(requester) && label(worker) && worker !== requester)
  keys(local, ['ownerKey','agentKey','coordinator','requester','worker','authority','start','until',
    'reads','stopRevision','revision','allowUnreportedTracking','manifest','card'])
  const {ownerKey, agentKey, coordinator, authority, start, until, reads, stopRevision, revision,
    allowUnreportedTracking, manifest, card} = local
  need(requester === local.requester && worker === local.worker)
  need(new Set([ownerKey, agentKey, workerKey]).size === 3)
  raw(agentKey, 32)
  need([authority, coordinator].every(fingerprint))
  need([start, until, reads, stopRevision].every(Number.isSafeInteger))
  need(start > 0 && until > start && until - start <= 3600 && reads >= 2 && reads <= 8 && stopRevision >= 0)
  const old = revision === older
  need((old || newer.includes(revision)) && allowUnreportedTracking === old)
  need(manifest === (old ? '30f8e082ed42477622ca7ca8f33975e8ee5895b0bd0c3122571d4577a4dc924b'
    : '0f8ca70361f8b63cf43e0c00a10f30dd60f7f2da3ba5dc24e3fd4c5e24da00ea'))
  need(card === 'c24c8cbc2a7b39d81218b26e1a6a7d4d6438de5c56ccc009cb167f5622434d78')
  const layout = {revision, task_id_separator_hex:'5c30', implicit_acceptance:false}
  const detail = old ? {...layout, worker_blob:'5a6541e9f0e86881917d8cc17a3d1e0e722b4be0', liveness_tracking:'unreported'} :
    {...layout, worker_blob:'d0bbf12c3301b9498d6347ddf944f93d7bfa7ebb', liveness_tracking:false,
      requester_disposition:'must_be_null', overdue_unresolved:false, deadline_overdue_seconds:0}
  const x = trace(offer)
  same(s, {
    profile, endpoint, extension, authority, coordinator, manifest, card, worker_key:sha(raw(workerKey,32)),
    requester_label:digest(requester), worker_label:digest(worker), task:digest([endpoint, x.task]),
    spec:digest(x.spec), create:digest(x.create), accept_id:digest(acceptId), start, until, reads,
    creates:1, accepts:1, stop_revision:stopRevision, task_detail:detail
  })
  const id = digest(s)
  check(ownerKey, ownerConsent, claim(id, 'owner', 'consent'))
  return {id, s, x, old, ownerKey, agentKey, worker, createId, acceptId}
}

function response(input) {
  keys(input, ['status','media','text'])
  need(input.status === 200 && ['application/json','application/json; charset=utf-8'].includes(input.media))
  return decode(input.text)
}
function timestamp(text) {
  need(typeof text === 'string' && text.length === 24)
  const t = Date.parse(text)
  need(Number.isSafeInteger(t) && new Date(t).toISOString() === text)
  return t
}
function command(plan, action, ref, message, now) {
  keys(message, ['at','signature'])
  const {at, signature} = message
  need(Number.isSafeInteger(at) && at >= plan.s.start && at <= now && now - at < 30)
  check(plan.agentKey, signature, claim(plan.id, 'agent', action, ref, at))
  return at
}

function observe(p, state, packet, now, submitted, commandAt) {
  // Before claim, GetTask is restricted to the requester. Only read the named public detail.
  const open = state === 'open'
  keys(packet, open ? ['queriedAt','detail'] : ['queryId','queriedAt','extension','rpc','detail'])
  const queryId = open ? null : packet.queryId, queriedAt = packet.queriedAt
  if (!open) need(packet.extension === null && uuid(queryId) && !p.used.has(queryId))
  need(Number.isSafeInteger(queriedAt) && queriedAt >= p.previous && queriedAt <= now && now - queriedAt < 30)
  const {x, s, worker} = p
  const statuses = {open:'SUBMITTED', claimed:'WORKING', submitted:'INPUT_REQUIRED', accepted:'COMPLETED'}
  const detail = response(packet.detail)
  const updated = detail.task.updated_at
  const t = timestamp(updated)
  const created = detail.task.created_at
  need(timestamp(created) >= s.start * 1000 && timestamp(created) <= t && t < s.until * 1000)
  need(t <= (now + 5) * 1000 && (!p.created || p.created === created) && (!p.updated || p.updated <= updated))
  if (commandAt !== undefined) need(t >= (commandAt - 5) * 1000)
  const expected = {kind:'task', id:x.task, contextId:x.task, status:{state:'TASK_STATE_' + statuses[state], timestamp:updated}}
  const result = state === 'submitted' || state === 'accepted'
  if (result) {
    need(submitted === JSON.stringify(x.expected) || submitted === canonical(x.expected))
    expected.artifacts = [{artifactId:'commons-result', name:'COMMONS task result', parts:[{kind:'text', text:submitted}]}]
  }
  if (!open) same(response(packet.rpc), {id:queryId, jsonrpc:'2.0', result:expected})
  const flags = p.old ? {} : {liveness_tracking:false, requester_disposition:null, overdue_unresolved:false,
    deadline_overdue_seconds:0}
  same(detail, {task:{...x.spec, spec_hash:s.spec, status:state, worker_id:state === 'open' ? null : worker,
    result_hash:result ? sha(submitted) : null, required_capabilities:[], created_at:created, updated_at:updated, ...flags}})
  return {queryId, created, updated, oldest:Math.min(queriedAt, commandAt ?? queriedAt)}
}

function receipt(p, packet, ref, observed) {
  need(typeof ref === 'string' && ref.startsWith('receipt:') && uuid(ref.slice(8)))
  const {x, s} = p
  const r = {schema_version:'aionara.commons.runtime-receipt/0.1', status:'requester_accepted',
    receipt_id:ref, issued_at:observed.updated, task_id:x.task, task_spec_sha256:s.spec,
    requester_id:x.spec.requester_id, worker_id:p.worker, result_sha256:sha(p.submitted),
    acceptance_criteria:x.criteria, acceptance_assertion:'requester_declared_acceptance',
    identity_assurance:'anonymous_session_token_only', independent_verification:false}
  const hash = digest(r)
  same(response(packet), {receipt:r, receipt_sha256:hash})
  return hash
}

/** One non-recoverable, in-memory key per offer. A stop can still be signed after expiry or a local denial. */
export function createWorker(authorize) {
  need(typeof authorize === 'function')
  let {publicKey, privateKey} = generateKeyPairSync('ed25519')
  const workerKey = publicKey.export({format:'jwk'}).x
  let stage = 'new', p, busy = false
  function run(from, fn) {
    if (busy || !from.includes(stage)) throw new Error('Unexpected worker phase')
    busy = true
    try {
      return fn()
    } catch {
      // Never include a frame, callback exception, signature or credentials in diagnostics.
      throw new Error('Worker refused this step')
    } finally {
      busy = false
    }
  }
  function active() {
    const now = stamp()
    if (now >= p.s.until || (now < p.previous && stage !== 'reviewed')) {
      if (stage === 'reviewed') finish()
      else stage = 'halted'
      throw new Error('Inactive')
    }
    need(now >= p.previous && now >= p.s.start && now < p.s.until)
    return now
  }
  function proceed(action, now, oldest = now) {
    // A veto is sticky. Neither a policy change nor a clock rollback re-opens an approval.
    const prior = stage
    stage = 'halted'
    try {
      need(authorize(Object.freeze({scope:p.id, task:p.x.task, action})) === true)
      const checked = active()
      need(checked >= now && checked - now < 2 && checked - oldest < 30)
      p.previous = checked
      stage = prior
    } finally {
      if (prior === 'reviewed' && stage === 'halted') finish()
    }
  }
  function attest(action, ref = '') {
    return sign(null, claim(p.id, 'worker', action, ref), privateKey).toString('base64url')
  }
  function remember(read, next) {
    if (read.queryId) p.used.add(read.queryId)
    p.created = read.created
    p.updated = read.updated
    stage = next
  }
  function finish() {
    privateKey = undefined
    p = undefined
    stage = 'closed'
  }
  const canStop = ['consented','open','claimed','submitted','halted']
  return Object.freeze({
    publicKey:workerKey,
    get phase() { return stage },
    inspect(offerText, localPins) {
      return run(['new'], () => {
        const reviewed = review(offerText, localPins, workerKey)
        const {s, id, x, createId, acceptId} = reviewed
        need(stamp() < s.until)
        p = {...reviewed, previous:s.start, used:new Set([createId, acceptId])}
        stage = 'reviewed'
        return Object.freeze({scope:id, task:x.task, profile, endpoint, revision:s.task_detail.revision,
          tracking:s.task_detail.liveness_tracking, start:s.start, until:s.until, creates:1,
          reads:s.reads, accepts:1, coordinator:s.coordinator, authority:s.authority, stopRevision:s.stop_revision,
          description:x.spec.description, signedByWorker:false})
      })
    },
    consent(approvedScope) {
      return run(['reviewed'], () => {
        need(approvedScope === p.id)
        proceed('consent', active())
        const signature = attest('consent')
        stage = 'consented'
        return signature
      })
    },
    checkOpen(packet, createCommand) {
      return run(['consented'], () => {
        const now = active()
        const at = command(p, 'create', p.s.create, createCommand, now)
        const read = observe(p, 'open', packet, now, undefined, at)
        proceed('open', now, read.oldest)
        remember(read, 'open')
        return true
      })
    },
    checkClaimed(packet) {
      return run(['open'], () => {
        const now = active()
        const read = observe(p, 'claimed', packet, now)
        proceed('claimed', now, read.oldest)
        remember(read, 'claimed')
        return Object.freeze({round:p.x.round, events:Object.freeze([...p.x.events])})
      })
    },
    signResult(packet, ownSubmittedText) {
      return run(['claimed'], () => {
        const now = active()
        const read = observe(p, 'submitted', packet, now, ownSubmittedText)
        proceed('result', now, read.oldest)
        const signature = attest('result', sha(ownSubmittedText))
        p.submitted = ownSubmittedText
        remember(read, 'submitted')
        return signature
      })
    },
    signReceipt(packet, acceptCommand, receiptId, responseFrame) {
      return run(['submitted'], () => {
        const now = active()
        const at = command(p, 'accept', digest([p.x.accept, sha(p.submitted)]), acceptCommand, now)
        const read = observe(p, 'accepted', packet, now, p.submitted, at)
        const ref = receipt(p, responseFrame, receiptId, read)
        proceed('receipt', now, read.oldest)
        const signature = attest('receipt', ref)
        finish()
        return signature
      })
    },
    stop() {
      return run(canStop, () => {
        const signature = attest('stop')
        finish()
        return signature
      })
    },
    ownerStop(signature) {
      return run(canStop, () => {
        check(p.ownerKey, signature, claim(p.id, 'owner', 'stop'))
        finish()
        return true
      })
    }
  })
}
