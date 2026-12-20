// Read-only Talk 5.0 / Review 5.6 evidence. No private keys, message text,
// clock, file names, grant lookups, model calls, or network input are needed.
import {reviewStatements} from './review-rules.mjs'

const encoder=new TextEncoder()
const utf8=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true})
const decimal=n=>Number.isSafeInteger(n)&&n>=0
const positive=n=>decimal(n)&&n>0
const time=n=>positive(n)&&n<8640000000000
const digest=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)
const id=s=>typeof s==='string'&&/^[0-9a-f]{32}$/.test(s)
const has=(obj,k)=>Object.hasOwn(obj,k)
const format='AgentLink/Mesh/3.8\n'
const must=ok=>{if(!ok)throw new Error('Invalid conversation evidence')}
const hash=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(text))),
  n=>n.toString(16).padStart(2,'0')).join('')
const join=(...items)=>hash(JSON.stringify(items))
const talk=(...items)=>join('AgentLink/Talk/5.0',...items)

function exact(o,fields){
 const keys=fields.split(' ')
 must(o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>has(o,k)))
 return o
}
function canonical(p){
 must(Object.values(p).every(v=>typeof v==='string'||decimal(v)))
 return format+JSON.stringify(p,Object.keys(p).sort())
}
const tag=packet=>hash(canonical(packet.p))

// Allow CRLF, indentation and a trailing newline in the *outer* file only.
// Re-encoding must retain every token. This rejects duplicate keys, alternate
// spellings, -0 and floats, including those that JSON.parse rounds to integers.
function parse(text,max,outer=false){
 must(typeof text==='string'&&text.length>0&&text.length<=max&&encoder.encode(text).length<=max)
 let normalized=text
 if(outer){
  let depth=0,quoted=false,compact=''
  for(let i=0;i<text.length;i++){
   const c=text[i]
   if(quoted&&c==='\\'){compact+=c+text[++i];continue}
   if(c==='"')quoted=!quoted
   if(!quoted){
    if(' \t\r\n'.includes(c))continue
    if(c==='{'||c==='[')must(++depth<=16)
    if(c==='}'||c===']')must(--depth>=0)
   }
   compact+=c
  }
  must(!quoted&&depth===0)
  normalized=compact
 }
 const value=JSON.parse(text)
 must(JSON.stringify(value)===normalized)
 return value
}
function decode(value,n){
 must(typeof value==='string'&&value.length===Math.ceil(n*8/6)&&/^[\w-]+$/.test(value))
 const binary=atob(value.replaceAll('-','+').replaceAll('_','/'))
 must(binary.length===n&&btoa(binary).replaceAll('+','-').replaceAll('/','_').replace(/=+$/u,'')===value)
 return Uint8Array.from(binary,c=>c.charCodeAt(0))
}
function account(s,pins){
 must(typeof s==='string'&&s.length<=125)
 const parts=s.split(':')
 const [v,relay,key,box]=parts
 must(parts.length===4&&v==='al38'&&/^[a-z][a-z0-9-]{1,23}$/.test(relay)&&has(pins,relay)&&key!==box)
 decode(key,32);decode(box,32)
 return parts
}
function endpoints(p,pins){
 const [,from,owner,a]=account(p.src,pins),[,to,requester,b]=account(p.dst,pins)
 const home=pins[from].key,away=pins[to].key
 must(from!==to&&owner!==requester&&a!==b&&home!==away)
 return {from,to,owner,requester,home,away}
}
// Collect statements while applying the synchronous wire rules. No result is
// returned unless every statement has then passed the platform's Ed25519 verifier.
function batch(){
 const statements=[]
 function check(item,key,kind,fields){
  exact(item,'p sig')
  const p=exact(item.p,'key kind '+fields)
  must(p.key===key&&p.kind===kind&&time(p.at))
  statements.push([key,decode(item.sig,64),encoder.encode(canonical(p))])
  return p
 }
 async function verify(count){
  must(statements.length===count)
  const keys=new Map()
  for(const [key,signature,bytes] of statements){
   if(!keys.has(key))keys.set(key,await crypto.subtle.importKey('raw',decode(key,32),'Ed25519',false,['verify']))
   must(await crypto.subtle.verify('Ed25519',keys.get(key),signature,bytes))
  }
  return count
 }
 return {check,verify}
}
async function record(pair,p,actors,check,kind,fields,limit,skew){
 const {query,receipt}=exact(pair,'query receipt')
 const q=check(query,actors.owner,kind,'src dst id at '+fields)
 must(id(q.id)&&q.src===p.src&&q.dst===p.dst)
 const r=check(receipt,actors.home,'proof','for at body')
 must(r.for===await tag(query)&&Math.abs(r.at-q.at)<=skew)
 return {q,at:r.at,d:parse(r.body,limit-1)}
}
async function opening(plan,approval,index,previous,actors,check){
 const p=plan.p
 const {q,at,d}=await record(approval,p,actors,check,'agent.reserve','rev until policy',900,80)
 exact(d,'booking opens until rev other')
 must(q.rev===p.rev&&q.at>=p.at&&time(q.until)&&q.at+60<=q.until&&q.until<=p.until)
 must(q.policy===await talk('turn',await tag(plan),index,previous))
 must(d.booking===await tag(approval.query)&&d.rev===p.rev&&positive(d.other))
 must(time(d.opens)&&d.opens>q.at&&d.opens<=Math.max(at,q.at)+1&&d.opens>=at-1)
 must(time(d.until)&&d.opens+15<d.until&&d.until<=q.until)
 return d
}
async function submitted(report,p,approval,slot,actors,check){
 const {q,at,d}=await record(report,p,actors,check,'agent.report','booking',3000,80)
 exact(d,'booking receipt state target received sent reply started')
 must(q.booking===slot.booking&&d.booking===q.booking&&d.state==='submitted')
 exact(d.receipt,'p sig')
 exact(d.receipt.p,'at for key kind body')
 must(d.receipt.sig===approval.receipt.sig&&canonical(d.receipt.p)===canonical(approval.receipt.p))
 must(id(d.target)&&id(d.reply)&&d.target!==d.reply)
 must([d.received,d.started,d.sent].every(time)&&slot.opens<=d.received&&d.received<=d.started&&d.started<slot.until)
 must(slot.opens<=d.sent&&d.sent<slot.until&&d.sent<=d.received+60&&d.started<=at)
 return d
}

async function turn(plan,item,index,previous,actors,check){
 const p=plan.p,{approval,report,read}=exact(item,'approval report read')
 const a=await opening(plan,approval,index,previous,actors,check)
 const status=await submitted(report,p,approval,a,actors,check)
 const {q,at,d:r}=await record(read,p,actors,check,'agent.receipt','target',4800,65)
 exact(r,'target tag reply answerTag started deadline notice')
 must(q.target===status.target&&q.target===r.target&&r.reply===status.reply)
 must(digest(r.tag)&&digest(r.answerTag)&&r.tag!==r.answerTag)
 must(r.started===status.started&&time(r.deadline)&&r.started<r.deadline&&r.deadline<=Math.min(a.until,r.started+240))
 must(r.started<=at&&at<=a.until)
 const {home,away,from,to,requester}=actors
 const h=check(r.notice,away,'hop','op from to at nonce tag version claim')
 must(h.op==='ack'&&h.from===to&&h.to===from&&h.tag===r.answerTag&&id(h.nonce)&&h.version===a.other)
 const ack=check(parse(h.claim,1550),requester,'read','id at src dst target')
 must(ack.target===r.reply&&ack.src===p.dst&&ack.dst===p.src&&id(ack.id)&&Math.abs(ack.at-h.at)<120)
 must(r.started-90<=h.at&&h.at<=at+90)
 const inner=await join('AgentLink/ReplyReceipt/4.2',home,away,p.src,p.dst,r.target,r.tag,r.reply,r.answerTag,await tag(r.notice))
 const code=await join('AgentLink/Later/4.7',inner,a.booking,await tag(approval.receipt),status.received,status.sent)
 return {booking:a.booking,request:r.target,answer:r.reply,questionTag:r.tag,answerTag:r.answerTag,
  code,openedAt:a.opens,until:a.until,confirmedAt:at,rev:a.other,other:a.rev}
}
function authorizePlan(plan,pins,check){
 const actors=endpoints(plan.p,pins)
 const p=check(plan,actors.owner,'talk.authorize','src dst id at rev until turns policy')
 must(id(p.id)&&digest(p.policy)&&positive(p.rev)&&positive(p.turns)&&p.turns<=3)
 must(time(p.until)&&p.until-p.at>=180&&p.until-p.at<=900)
 return {p,actors}
}

// A requester can keep the signed openings and its own post-read reviews
// from turn one. Only a separately signed owner seal can establish closure.
// A prefix is valid evidence of just that prefix, even if every slot is present.
async function collection(document,pins){
 const {format,authorization:plan,pairs}=exact(document,'format authorization pairs')
 must(format==='agent-link/requester/1')
 const {check,verify}=batch()
 const {p,actors}=authorizePlan(plan,pins,check)
 must(Array.isArray(pairs)&&positive(pairs.length)&&pairs.length<=p.turns)
 const reviews=[],seen=new Set()
 let previous='',last=p.at,until=p.until
 for(const item of pairs){
  const {approval,review}=exact(item,'approval review')
  const slot=await opening(plan,approval,reviews.length+1,previous,actors,check)
  const link=await requester(review,pins)
  must(link.owner===p.src&&link.requester===p.dst&&link.booking===slot.booking)
  must(link.rev===slot.other&&link.other===slot.rev&&link.until===slot.until)
  must(slot.opens>last&&slot.until<=until&&(!reviews.length||slot.other===reviews[0].rev))
  must(link.checkedAt>=slot.opens-60&&digest(link.readCode))
  for(const id of [link.booking,link.request,link.answer,link.questionTag,link.answerTag,link.readCode]){
   if(seen.has(id))throw new EvidenceError('duplicate')
   seen.add(id)
  }
  reviews.push(link)
  previous=link.readCode
  last=slot.opens
  until=slot.until
 }
 const signatures=await verify(1+reviews.length*2)+reviews.length*4
 return {kind:'requester',owner:p.src,requester:p.dst,session:await tag(plan),approved:p.turns,
  checked:reviews.length,signatures,reviews,paired:false,codeChecked:false,modelVerified:false}
}

function sameApprovals(pack,closed){
 // Deduplicate only the *same* signed statements. A plan hash alone does
 // not bind all fields of a relay's opening proof. Check both signatures.
 if(pack.authorization.sig!==closed.plan.sig||pack.pairs.length>closed.rounds.length)
  throw new EvidenceError('mixed')
 for(const [i,{approval}] of pack.pairs.entries()){
  const reference=closed.rounds[i].approval
  if(reference.query.sig!==approval.query.sig||reference.receipt.sig!==approval.receipt.sig)
   throw new EvidenceError('mixed')
 }
}

async function owner(record,pins){
 const {plan,rounds,end}=exact(record,'plan rounds end')
 const {check,verify}=batch()
 const {p,actors}=authorizePlan(plan,pins,check)
 must(Array.isArray(rounds)&&rounds.length<=p.turns)
 let last=p.at,until=p.until
 const seen=new Set(),turns=[]
 for(const item of rounds){
  const t=await turn(plan,item,turns.length+1,turns.at(-1)?.code||'',actors,check)
  must(t.openedAt>last&&t.until<=until&&(!turns.length||t.rev===turns[0].rev))
  for(const key of [t.booking,t.request,t.answer]){
   must(!seen.has(key))
   seen.add(key)
  }
  turns.push(t)
  last=t.confirmedAt
  until=t.until
 }
 const session=await tag(plan),code=await talk('receipt',session,...turns.map(t=>t.code))
 const e=check(end,p.key,'talk.end','session at code count')
 must(e.session===session&&e.code===code&&e.count===turns.length&&e.at>=Math.max(last-60,p.at))
 const signatures=await verify(2+8*turns.length)
 return {owner:p.src,requester:p.dst,session,operatorId:p.id,approved:p.turns,confirmed:turns.length,
  until:p.until,turns,code,signatures,state:turns.length===p.turns?'complete':'stopped'}
}
async function requester(record,pins){
 const p=record.query.p
 const expected={booking:p.booking,target:p.target,reply:p.reply}
 const {check,verify}=batch()
 const address=value=>account(value,pins)
 const {hop,finish}=reviewStatements(record,expected,pins,{must,exact,address,check})
 const result=finish(await tag(record.query),await tag(hop))
 await verify(4)
 return {...result,owner:p.dst,requester:p.src,rev:p.rev,other:p.other,until:p.until}
}

function sameRound(t,answer){
 for(const key of ['booking','answer','request','questionTag','answerTag','rev','other','until']){
  must(t[key]===answer[key])
 }
 must(!answer.readCode||answer.readCode===t.code)
}
function freeze(value){
 if(value&&typeof value==='object'){
  for(const v of Object.values(value))freeze(v)
  Object.freeze(value)
 }
 return value
}
export class EvidenceError extends Error {
 constructor(reason='invalid'){
  super('Conversation verification failed')
  this.reason=reason
 }
}
function input(text,max){
 if(text instanceof Uint8Array){
  must(text.byteLength<=max)
  text=utf8.decode(text)
 }
 return parse(text,max,true)
}

// Non-authoritative inspection. A signed statement that lacks a read code
// never becomes a two-sided match. A standalone answer has no round number.
async function inspect(files,{pins,expectedCode}){
 must(Array.isArray(files)&&files.length>=1&&files.length<=4)
 const records=files.map(s=>input(s,76000))
 const plans=records.filter(o=>has(o,'plan')),packs=records.filter(o=>has(o,'format'))
 if(plans.length>1||packs.length>1)throw new EvidenceError('mixed')
 if(!plans.length&&files.length>1)throw new EvidenceError('need-owner')
 const links=[]
 let collected
 for(const [i,r]of records.entries())if(!has(r,'plan')){
  const file=files[i],length=typeof file==='string'?encoder.encode(file).length:file.byteLength
  if(has(r,'format')){
   must(length<=32000)
   collected=await collection(r,pins)
   links.push(...collected.reviews)
  }else{
   must(length<=8000)
   links.push(await requester(r,pins))
  }
 }
 if(!plans.length){
  if(expectedCode!==undefined)throw new EvidenceError('need-owner')
  if(collected)return collected
  return {kind:'answer',answer:links[0],signatures:4,paired:false,codeChecked:false,modelVerified:false}
 }
 const c=await owner(plans[0],pins)
 if(collected)sameApprovals(packs[0],plans[0])
 if(expectedCode!==undefined&&(!digest(expectedCode)||expectedCode!==c.code))throw new EvidenceError('code')
 const byId=new Map()
 for(const link of links){
  if(byId.has(link.booking))throw new EvidenceError('duplicate')
  const t=c.turns.find(v=>v.booking===link.booking)
  if(!t||c.owner!==link.owner||c.requester!==link.requester)throw new EvidenceError('mixed')
  sameRound(t,link)
  byId.set(link.booking,link)
 }
 const turns=c.turns.map(t=>({...t,review:byId.get(t.booking)??null}))
 const matched=turns.filter(t=>t.review?.readCode).length
 return {kind:'conversation',...c,turns,checked:links.length,matched,paired:matched>0&&matched===turns.length,
  signatures:c.signatures+4*links.length,codeChecked:expectedCode!==undefined,modelVerified:false}
}

// Keep the trust root outside the supplied documents. A standalone reader
// embeds its own pin set. Never use relay keys supplied by the proof itself.
export async function inspectConversation(files,options){
 try{
  const pins=Object.create(null)
  for(const [id,value] of Object.entries(options.pins))pins[id]={key:value.key}
  must(Array.isArray(files)&&files.length>0&&files.length<=4)
  return freeze(await inspect([...files],{pins,expectedCode:options.expectedCode}))
 }catch(e){
  if(e instanceof EvidenceError)throw e
  if(!globalThis.crypto?.subtle||e?.name==='NotSupportedError')throw new EvidenceError('unsupported')
  throw new EvidenceError()
 }
}
// Strict acceptance requires an independently obtained full code and a
// post-read review for each confirmed turn. File order is untrusted.
export async function matchConversation(files,options){
 if(!digest(options?.expectedCode))throw new EvidenceError('code')
 const result=await inspectConversation(files,options)
 if(!result.paired||!result.codeChecked)throw new EvidenceError('unpaired')
 return result
}
