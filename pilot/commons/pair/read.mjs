// Read Agent Link synthetic cases. This program has no transport and no signing operation.
import {createHash, createPublicKey, verify} from 'node:crypto'
import {closeSync, constants, fstatSync, lstatSync, openSync, readSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {Buffer} from 'node:buffer'

const archive = 'AgentLink/CommonsDemo/1'
const current = 'AgentLink/CommonsDemo/2'
const service = 'agent-link.commons.deliveries.v1'
const endpoint = 'https://aionara.modarresi1913.workers.dev/a2a/v1'
const extension = 'https://github.com/modarresi1913/AIONARA/blob/main/docs/a2a-commons-task-actions-v1.md'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const digest = value => sha(json(value))

function requireThat(test) {
  if (!test) throw new Error('Record and trust input do not establish this check')
}

function json(value) {
  if (Array.isArray(value)) return '[' + value.map(json).join(',') + ']'
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + json(value[k])).join(',') + '}'
  }
  requireThat(typeof value === 'string' || Number.isSafeInteger(value) || typeof value === 'boolean')
  return JSON.stringify(value)
}

function shape(value, keys) {
  requireThat(value && Object.getPrototypeOf(value) === Object.prototype)
  requireThat(Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k)))
}

function raw(text, size) {
  requireThat(typeof text === 'string' && text.length <= 100)
  const bytes = Buffer.from(text, 'base64url')
  requireThat(bytes.length === size && bytes.toString('base64url') === text)
  return bytes
}

function readLocal(path) {
  const pre = lstatSync(path)
  requireThat(pre.isFile() && pre.nlink === 1 && pre.size > 0 && pre.size <= 16384)
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const meta = fstatSync(fd)
    requireThat(meta.isFile() && meta.nlink === 1 && meta.ino === pre.ino && meta.dev === pre.dev && meta.size === pre.size)
    const data = Buffer.alloc(pre.size + 1)
    const n = readSync(fd, data, 0, data.length, 0)
    requireThat(n === pre.size)
    const source = new TextDecoder('utf-8', {fatal:true, ignoreBOM:true}).decode(data.subarray(0, n))
    const value = JSON.parse(source)
    requireThat(source.replace(/\r?\n$/, '') === json(value))
    return value
  } finally {
    closeSync(fd)
  }
}

function statement(scope, keys, role, action, signature, ref = '', at = 0) {
  const key = createPublicKey({key:{kty:'OKP', crv:'Ed25519', x:keys[role]}, format:'jwk'})
  const bytes = Buffer.from('AgentLink/CommonsRequest/1\n' + json({scope, role, action, ref, at}))
  requireThat(verify(null, bytes, key, raw(signature, 64)))
}

function rpc(id, text, data) {
  return {jsonrpc:'2.0', id, method:'SendMessage', params:{message:{
    kind:'message', messageId:id, role:'ROLE_USER', parts:[{kind:'text', text}],
    metadata:{[extension]:data}, extensions:[extension]
  }}}
}

function synthetic(record) {
  const {createId, acceptId, requester, worker} = record
  requireThat([createId, acceptId].every(v => typeof v === 'string' && uuid.test(v)) && createId !== acceptId)
  for (const label of [requester, worker]) {
    requireThat(typeof label === 'string' && label.startsWith('visitor:') && uuid.test(label.slice(8)))
  }
  requireThat(requester !== worker)
  // V1 archived a local NUL-delimited fixture. The Worker uses the literal bytes 5c 30.
  const separator = record.profile === current ? '\\0' : '\0'
  const bytes = Buffer.from(sha(requester + separator + createId), 'hex').subarray(0,16)
  bytes[6] = (bytes[6] & 15) | 80
  bytes[8] = (bytes[8] & 63) | 128
  const task = bytes.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.+)$/, '$1-$2-$3-$4-$5')
  const round = sha(service + '/' + createId).slice(0,16)
  const seeds = Buffer.from(round, 'hex')
  const delivered = 2 + seeds[0] % 3
  const read = 1 + seeds[1] % delivered
  const duplicates = 1 + seeds[2] % 3
  const events = []
  for (let i = 0; i < delivered; i++) events.push('delivered ' + 'ABCD'[i])
  for (let i = 0; i < duplicates; i++) events.push('delivered ' + 'ABCD'[seeds[3+i] % delivered])
  for (let i = 0; i < read; i++) events.push('read ' + 'ABCD'[i])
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
  const spec = digest({task_id:task, requester_id:requester, title, description, acceptance_criteria:criteria})
  const create = rpc(createId, 'Request counts for a synthetic delivery trace.',
    {action:'create', title, description, acceptanceCriteria:criteria})
  const accept = rpc(acceptId, 'Accept the checked service result.', {action:'accept', taskId:task})
  requireThat(record.result === JSON.stringify({round, read, duplicates, delivered}))
  return {task, spec, create, accept, criteria, counts:{delivered, duplicates, read}}
}

export function readPair(recordFile, anchorsFile) {
  return checkRecord(readLocal(recordFile), readLocal(anchorsFile))
}

function checkRecord(r, trust) {
  shape(trust, ['keys', 'scope', 'profile'])
  const roles = ['owner', 'worker', 'agent']
  shape(trust.keys, roles)
  requireThat(new Set(roles.map(role => raw(trust.keys[role], 32).toString('hex'))).size === 3)
  const complete = Object.hasOwn(r, 'receipt')
  const fields = ['profile','scope','createId','acceptId','requester','worker','result','statements']
  shape(r, complete ? [...fields, 'receipt'] : fields)
  requireThat([archive, current].includes(r.profile) && trust.profile === r.profile && trust.scope === digest(r.scope))
  const x = synthetic(r)
  const s = r.scope
  requireThat(Number.isSafeInteger(s.start) && Number.isSafeInteger(s.until) && s.start > 0 && s.until - s.start === 300)
  requireThat(typeof s.authority === 'string' && /^[a-f0-9]{64}$/.test(s.authority))
  const expected = {
    profile:service, endpoint, extension, authority:s.authority, coordinator:digest('local interoperability fixture'),
    manifest:'9fbd5f2ee443936980c6661061dca740a158048816b7f0db42e0f5a75f092595',
    card:'ce5dfd1bdb023483b57d6e5f352ab821579e4ea4c87f9fb1f5cd1efd34455815',
    worker_key:sha(raw(trust.keys.worker, 32)), requester_label:digest(r.requester), worker_label:digest(r.worker),
    task:digest([endpoint, x.task]), spec:x.spec, create:digest(x.create), accept_id:digest(r.acceptId),
    start:s.start, until:s.until, reads:8, creates:1, accepts:1, stop_revision:0
  }
  if (r.profile === current) {
    const revision = s.task_detail?.revision
    const base = {revision, task_id_separator_hex:'5c30', implicit_acceptance:false}
    if (revision === '75426be5045e259fb84814acff64e13b03ab2b90') {
      expected.task_detail = {...base, worker_blob:'5a6541e9f0e86881917d8cc17a3d1e0e722b4be0',
        liveness_tracking:'unreported'}
    } else {
      requireThat(['a7e440aa708be3a1dd4a702609a31f807675e42a', 'e00adf50032c150156885778393265b79ecc6e4d']
        .includes(revision))
      expected.task_detail = {...base, worker_blob:'d0bbf12c3301b9498d6347ddf944f93d7bfa7ebb',
        liveness_tracking:false, requester_disposition:'must_be_null', overdue_unresolved:false,
        deadline_overdue_seconds:0}
    }
  }
  requireThat(json(expected) === json(s))
  const parts = r.statements
  const common = ['ownerConsent','workerConsent','enqueue','create','workerResult']
  shape(parts, [...common, ...(complete ? ['accept','workerReceipt','receipt'] : ['ownerStop'])])
  let count = 0
  let last = s.start
  function verifyOne(...fields) {
    statement(trust.scope, trust.keys, ...fields)
    count++
  }
  function command(action, ref) {
    const entry = parts[action]
    shape(entry, ['at','signature'])
    requireThat(Number.isSafeInteger(entry.at) && entry.at >= last && entry.at < s.until)
    last = entry.at
    verifyOne('agent', action, entry.signature, ref, entry.at)
  }
  verifyOne('owner', 'consent', parts.ownerConsent)
  verifyOne('worker', 'consent', parts.workerConsent)
  command('enqueue', s.task)
  command('create', s.create)
  const result = sha(r.result)
  verifyOne('worker', 'result', parts.workerResult, result)
  if (complete) {
    command('accept', digest([x.accept, result]))
    const receipt = r.receipt
    requireThat(typeof receipt.receipt_id === 'string' && receipt.receipt_id.startsWith('receipt:') &&
                uuid.test(receipt.receipt_id.slice(8)))
    const issued = Date.parse(receipt.issued_at)
    requireThat(Number.isSafeInteger(issued) && new Date(issued).toISOString() === receipt.issued_at &&
                issued >= last * 1000 && issued < s.until * 1000)
    requireThat(json(receipt) === json({
      receipt_id:receipt.receipt_id, issued_at:receipt.issued_at, task_id:x.task,
      schema_version:'aionara.commons.runtime-receipt/0.1', task_spec_sha256:x.spec, status:'requester_accepted',
      result_sha256:result, requester_id:r.requester, worker_id:r.worker, acceptance_criteria:x.criteria,
      identity_assurance:'anonymous_session_token_only', independent_verification:false,
      acceptance_assertion:'requester_declared_acceptance'
    }))
    const ref = digest(receipt)
    verifyOne('worker', 'receipt', parts.workerReceipt, ref)
    command('receipt', ref)
    requireThat(issued < (last + 1) * 1000)
  } else {
    verifyOne('owner', 'stop', parts.ownerStop)
  }
  return {
    profile:'synthetic-only', scopeMatched:true, keys:3, signatures:count, counts:x.counts,
    resultVerified:true, signedReceipt:complete, signedStop:!complete,
    operatorIndependenceVerified:false, liveExchange:false, authority:'none',
    ...(r.profile === current ? {taskIdSeparatorHex:'5c30', detailRevision:s.task_detail.revision,
      livenessTracking:s.task_detail.liveness_tracking, implicitAcceptance:false} : {})
  }
}

// SHA-256 of each canonical object followed by LF, so checkouts with CRLF also work.
const cases = [
  ['receipt', '9fa5d1514a859d4dcfc7cf17b94d41e1591e1867ef8026d7aac3029182bc3cfb',
    'a67072938117367c563c2bbb34a4927bcbec473fddab511b13c676f88e38916a'],
  ['stop', 'ac0e148d5106dafd01dd23bdf10381ee5d092796c3724d5af48ea5772777bfa4',
    '7f18a920498e064024af6c5af6a62767f63714157be8292f8c0a60f3a1eb1b55']
]

const casesV2 = [
  ['receipt', 'a491be9cf23fc818e1931d314ece64ba0d6bd9e9c18596809c8ace12751ac657',
    '560469da27e18451a692f2959f1746ed38bec5bd8c8682bb0682c38cd684ce02'],
  ['stop', '300339b6170896976a79836678876ef0186549317e50744eaefbebeae34fd64a',
    '3502e814928f57826d4879143eda855da726b2167ac2ee4387220cc97dd72549']
]

function demo(v2) {
  const results = {}
  for (const [name, entry, trusted] of v2 ? casesV2 : cases) {
    const prefix = (v2 ? 'v2-' : '') + name
    const r = readLocal(new URL(prefix + '-record.json', import.meta.url))
    const a = readLocal(new URL(prefix + '-anchors.json', import.meta.url))
    requireThat(sha(json(r) + '\n') === entry && sha(json(a) + '\n') === trusted)
    results[name] = checkRecord(r, a)
  }
  return results
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2)
    if (args.length === 1 && ['--demo','--demo-v2'].includes(args[0])) {
      process.stdout.write(JSON.stringify(demo(args[0] === '--demo-v2'), null, 2) + '\n')
    } else if (args.length !== 2) {
      process.stderr.write('Usage  node read.mjs --demo-v2 | --demo | RECORD.json ANCHORS.json\n')
      process.exitCode = 2
    } else {
      process.stdout.write(JSON.stringify(readPair(...args), null, 2) + '\n')
    }
  } catch {
    process.stderr.write('Cannot verify this record against the supplied keys and scope.\n')
    process.exitCode = 1
  }
}
