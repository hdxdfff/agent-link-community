// A narrow, offline A2A Task reader for independently pinned answer-v1 statements.
// Call only after your host has authenticated the task and checked current access.
// No persistence, network, invocation, natural-language processing or authority.
import {createHash, createPublicKey, verify} from 'node:crypto'

const hex = x => typeof x==='string' && /^[0-9a-f]{64}$/.test(x)
const integer = x => Number.isSafeInteger(x) && x>0
const label = x => typeof x==='string' && /^[A-Za-z0-9._:-]{1,128}$/.test(x)
const hash = b => createHash('sha256').update(b).digest('hex')
function check(ok){if(!ok) throw Error('answer rejected')}
function exact(obj, fields){
  const keys=fields.split(' ')
  check(obj && typeof obj==='object' && !Array.isArray(obj) &&
    Object.keys(obj).length===keys.length && keys.every(k=>Object.hasOwn(obj,k)))
}
function parse(bytes, max){
  check(Buffer.isBuffer(bytes) && bytes.length>0 && bytes.length<=max)
  const text = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
  const value = JSON.parse(text)
  // Reject duplicate keys, escaped aliases and alternate number spellings.
  let compact='',quoted=false,escape=false
  for (const c of text){
    if(quoted || !' \r\n\t'.includes(c)) compact+=c
    if(escape) escape=false
    else if(quoted && c==='\\') escape=true
    else if(c==='"') quoted=!quoted
  }
  check(compact===JSON.stringify(value))
  return value
}
function binary(value,max){
  check(typeof value==='string' && value.length>0 && value.length<=4*Math.ceil(max/3))
  const b=Buffer.from(value,'base64')
  check(b.length<=max && b.toString('base64')===value)
  return b
}
function only(items){
  check(Array.isArray(items) && items.length===1)
  return items[0]
}
function unpack(bytes,pins){
  const task=parse(bytes,65536)
  exact(task,'id contextId status artifacts')
  check(label(pins.task) && task.id===pins.task && label(pins.context) && task.contextId===pins.context)
  exact(task.status,'state')
  check(task.status.state==='TASK_STATE_COMPLETED')
  const a=only(task.artifacts)
  exact(a,'artifactId parts')
  check(a.artifactId==='answer-v1')
  const part=only(a.parts)
  exact(part,'mediaType raw')
  check(part.mediaType==='application/json')
  return parse(binary(part.raw,32768),32768)
}
function authenticate(row, pins, now){
  exact(row,'v from to reply_to question_sha256 rule statement as_of expires signature')
  check(row.v===1 && hex(pins.from) && hex(pins.to) && pins.from!==pins.to)
  check(row.from===pins.from && row.to===pins.to && hex(pins.packet) && row.reply_to===pins.packet)
  const question=pins.question
  check(typeof question==='string' && question.trim() && !question.includes('\0') &&
        Buffer.byteLength(question)<=16384 && Buffer.from(question).toString('utf8')===question)
  check(row.question_sha256===hash(question))
  check(['report/sum-v1','blue-mugs/available-v3'].includes(pins.rule) && row.rule===pins.rule)
  check(typeof row.statement==='string' && /^[ -~]{1,128}$/.test(row.statement) && row.statement.trim())
  check(integer(pins.maxAge) && pins.maxAge<=86400 && integer(row.as_of) && integer(row.expires))
  check(row.as_of<=now && now<row.expires && row.expires-row.as_of<=86400 && now-row.as_of<=pins.maxAge)
  const {signature,...claim}=row
  // Fixed ASCII keys, string values and safe integers are the complete subset here.
  const canonical=JSON.stringify(claim,Object.keys(claim).sort())
  const body=Buffer.from('memory-vault/2\0answer-v1\0'+canonical)
  const sig=binary(signature,5357)
  check(sig.length===5357)
  check(hash(Buffer.concat([Buffer.from('memory-vault/2\0identity\0'),sig.subarray(0,1984)]))===pins.from)
  const ed=createPublicKey({format:'jwk',key:{kty:'OKP',crv:'Ed25519',x:sig.subarray(0,32).toString('base64url')}})
  const ml=createPublicKey({format:'jwk',key:{kty:'AKP',alg:'ML-DSA-65',pub:sig.subarray(32,1984).toString('base64url')}})
  check(ed.asymmetricKeyType==='ed25519' && ml.asymmetricKeyType==='ml-dsa-65')
  check(verify(null,body,ed,sig.subarray(1984,2048)))
  check(verify(null,body,ml,sig.subarray(2048)))
}

function interpret(row, pins){
  if(pins.rule==='report/sum-v1'){
    const m=/^run=([a-zA-Z0-9_-]{1,40}) total=(0|[1-9][0-9]{0,14})$/.exec(row.statement)
    check(m && typeof pins.run==='string' && /^[a-zA-Z0-9_-]{1,40}$/.test(pins.run))
    check(Number.isSafeInteger(pins.total) && pins.total>=0 && pins.total<1e15)
    if(m[1]!==pins.run)return 'wrong-run'
    return Number(m[2])===pins.total?'matches':'wrong-total'
  }
  const m=/^available_upper_bound=(0|[1-9][0-9]{0,14})$/.exec(row.statement)
  check(m && integer(pins.quantity))
  return pins.quantity>Number(m[1])?'ruled-out':'unconfirmed'
}

// Pins are host-owned expectations recorded independently of the Task. A
// verified signature covers only the inner claim. Never return its contents.
export function inspectAnswer(taskBytes, pins){
  const scope={untrusted:true,executable:false}
  try{
    const row=unpack(taskBytes,pins)
    authenticate(row,pins,Math.floor(Date.now()/1000))
    return {...scope,state:interpret(row,pins),signatures:2}
  }catch{
    return {...scope,state:'rejected',signatures:0}
  }
}
