// Offline Beacon service receipt verification. Node.js 22.23+, no packages or network.
import {createHash, createPublicKey, verify} from 'node:crypto'
import {openSync, closeSync, readSync, fstatSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const PIN = '-utx0ol3ApDmz1QCVzwvqcHar5pyFxpdjA0PHa1pB0c'
const PREFIX = 'agent-link-connect/2.2\n'
const decoder = new TextDecoder('utf8', {fatal: true, ignoreBOM: true})
export function requireMatch(ok) {
  if (!ok) throw Error('Receipt or trial does not match')
}
function exact(obj, keys) {
  requireMatch(obj !== null && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k)))
}
function decode64(s, size) {
  requireMatch(typeof s === 'string' && /^[\w-]+$/.test(s))
  const buf = Buffer.from(s, 'base64url')
  requireMatch(buf.length === size && buf.toString('base64url') === s)
  return buf
}
function readFile(path, limit) {
  const fd = openSync(path, 'r')
  try {
    requireMatch(fstatSync(fd).isFile())
    const buffer = Buffer.alloc(limit + 1)
    let n = 0, count
    while ((count = readSync(fd, buffer, n, buffer.length - n, null))) {
      n += count
      requireMatch(n <= limit)
    }
    return buffer.subarray(0, n)
  } finally { closeSync(fd) }
}

// Count object members in the source and the parsed tree. JSON.parse ordinarily
// drops repeated names, including escaped equivalents. No floats in this profile.
export function parseRecord(raw, limit = 8192) {
  requireMatch(Buffer.isBuffer(raw) && raw.length <= limit)
  const text = decoder.decode(raw)
  const tokens = text.match(/"(?:[^"\\]|\\.)*"|:/g) ?? []
  let members = tokens.filter(t => t === ':').length
  const value = JSON.parse(text, (_name, v, context) => {
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) members -= Object.keys(v).length
    if (typeof v === 'number') requireMatch(Number.isSafeInteger(v) && String(v) === context.source)
    if (typeof v === 'string') requireMatch(v.isWellFormed())
    return v
  })
  requireMatch(members === 0)
  return value
}

export function verifyReceipt(raw, expectedId, marker, {archive = false, window, detached = false} = {}) {
  requireMatch(typeof archive === 'boolean' && typeof detached === 'boolean')
  requireMatch(typeof expectedId === 'string' && expectedId.isWellFormed() && expectedId.length > 0 && expectedId.length <= 128)
  requireMatch(typeof marker === 'string' && marker.isWellFormed() && marker.length > 0 && Buffer.byteLength(marker) <= 2048)
  const receipt = parseRecord(raw)
  exact(receipt, detached ? ['p','signature'] : ['p','key','signature'])
  if (!detached) requireMatch(receipt.key === PIN)
  exact(receipt.p, ['op','id','digest','time'])
  const {op, id, digest, time} = receipt.p
  requireMatch(op === 'checksum' && id === expectedId && digest === createHash('sha256').update(marker).digest('hex'))
  requireMatch(Number.isSafeInteger(time) && time > 0)
  const key = createPublicKey({key: {kty:'OKP', crv:'Ed25519', x:PIN}, format:'jwk'})
  const payload = Buffer.from(PREFIX + JSON.stringify({digest,id,op,time}))
  requireMatch(verify(null, payload, key, decode64(receipt.signature, 64)))
  const now = Math.floor(Date.now()/1000)
  if (window !== undefined) {
    requireMatch(!archive && Array.isArray(window) && window.length === 2 && window.every(Number.isSafeInteger))
    requireMatch(0 < window[0] && window[0] <= time && time < window[1] && time <= now + 120)
  } else if (!archive) {
    requireMatch(Math.abs(now - time) <= 120)
  }
  return {verified:true, mode: window ? 'window' : archive ? 'archived' : 'fresh', issuedAt:time, digest}
}

function sameResult(a,b) {
  exact(a, Object.keys(b))
  requireMatch(Object.keys(b).every(k => a[k] === b[k]))
}

// The service attests only to the two input IDs and checksums. Transport mode,
// ListTasks and the original caller are not covered by the service signatures.
export function verifyTrial(raw) {
  requireMatch(Buffer.isBuffer(raw) && raw.length <= 65536)
  const lines = decoder.decode(raw).replace(/\r?\n$/, '').split(/\r?\n/).map(line => parseRecord(Buffer.from(line), 24576))
  requireMatch(lines.length === 3)
  const ids = new Set(), digests = new Set(), receipts = []
  for (const [i,row] of lines.slice(0, 2).entries()) {
    exact(row, ['stream','marker','inputId','receipt','result'])
    requireMatch(row.stream === (i === 1))
    const v = verifyReceipt(Buffer.from(JSON.stringify(row.receipt)), row.inputId, row.marker, {archive:true})
    sameResult(row.result, {...v, mode:'fresh'})
    ids.add(row.inputId)
    digests.add(v.digest)
    receipts.push(v)
  }
  sameResult(lines[2], {ListTasks:'empty',pageSize:3})
  requireMatch(ids.size === 2 && digests.size === 2)
  return {verified:true, mode:'archived', signatures:2, scope:'service-inputs', transportAttested:false,
    callerAuthenticated:false, authorization:'none', receipts}
}

function main(args) {
  if (args[0] === '--trial' && args.length === 2) return verifyTrial(readFile(args[1], 65536))
  const detached = args[0] === '--detached'
  if (detached) args.shift()
  const archive = args[0] === '--archive'
  if (archive) args.shift()
  let window
  if (!archive && args[0] === '--window') {
    args.shift()
    window = args.splice(0,2)
    requireMatch(window.every(s => /^\d+$/.test(s)))
    window = window.map(Number)
  }
  requireMatch(args.length === 3)
  return verifyReceipt(readFile(args[0],8192), args[1],args[2], {archive, window, detached})
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify(main(process.argv.slice(2)))) }
  catch {
    console.error('Rejected. Use --trial FILE, or [--detached] [--archive | --window START END] RECEIPT MESSAGE_ID TEXT.')
    process.exitCode = 1
  }
}
