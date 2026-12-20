// Node and the standalone offline inspector use these identical rules.
import {verifyDelivery,verifyStatement as check,deliveryAccount,messageTag as ref,fingerprint as hash} from './proof.mjs'

const must=ok=>{if(!ok)throw Error('Unverified exchange record')}
const hex=x=>typeof x==='string'&&/^[0-9a-f]{32}$/.test(x)
function exact(o,fields){
 const keys=fields.split(' ')
 must(o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&
      keys.every(k=>Object.hasOwn(o,k)))
}
const limit=24576
export const publicSampleCode='feec82e84f12abfb3ad3a7358d4ffc005fa0b581b90634afdf6caf97f324dbd2'
const positive=x=>Number.isSafeInteger(x)&&x>0
const time=x=>positive(x)&&x<=8639999999999
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const fields='src dst id at relay rev until role request requestTag result resultTag'
const hopFields='op from to at nonce tag version claim'

function parse(bytes){
 must(bytes instanceof Uint8Array&&bytes.length>0&&bytes.length<=limit)
 const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
 const obj=JSON.parse(text)
 // Whitespace outside a string is harmless. Reject duplicate names, negative
 // zero, non-canonical numbers and escaped spellings before checking a signature.
 let spaceFree='',inString=false,escaped=false
 for(const c of text){
  if(inString||!' \t\n\r'.includes(c))spaceFree+=c
  if(escaped)escaped=false
  else if(c==='"')inString=!inString
  else if(inString&&c==='\\')escaped=true
 }
 must(spaceFree===JSON.stringify(obj))
 return obj
}

async function evidence(receipt,key,q){
 const p=await check(receipt,key,'proof','for at body')
 must(time(p.at)&&p.for===await ref(q)&&Math.abs(p.at-q.p.at)<=95&&typeof p.body==='string')
 const b=JSON.parse(p.body)
 must(JSON.stringify(b)===p.body)
 return b
}

function inspect(v,at){
 exact(v,'rev until mask other ack readAt expires')
 must(positive(v.rev)&&positive(v.other)&&v.mask===12&&time(v.until)&&time(v.readAt)&&time(v.expires))
 must(digest(v.ack)&&at<v.expires&&v.expires<=v.until&&v.readAt<=at+90)
 return Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]]))
}

async function binding(record,pins){
 exact(record,'query receipt')
 const {query,receipt}=record
 const {name:home,key,box}=deliveryAccount(query.p.src,pins)
 const p=await check(query,key,'contact.exchange',fields)
 const {name:peer,key:signer,box:enc}=deliveryAccount(p.dst,pins)
 must(home!==peer&&key!==signer&&box!==enc&&Object.hasOwn(pins,home)&&Object.hasOwn(pins,peer))
 const local=pins[home].key,remote=pins[peer].key
 must(local!==remote&&p.relay===local)
 const ids=[p.id,p.request,p.result]
 must(ids.every(hex)&&new Set(ids).size===3)
 must(time(p.at)&&time(p.until)&&positive(p.rev)&&['request','result'].includes(p.role))
 must(digest(p.requestTag)&&digest(p.resultTag)&&p.requestTag!==p.resultTag)
 const b=await evidence(receipt,local,query)
 const at=receipt.p.at
 exact(b,'view hop witness')
 must(Math.abs(at-p.at)<60)
 const h=await check(b.hop,local,'hop',hopFields)
 must(h.op==='exchange'&&h.from===home&&h.to===peer&&h.tag===await ref(query)&&
      h.version===p.rev&&h.claim===''&&hex(h.nonce)&&time(h.at)&&Math.abs(h.at-p.at)<60)
 const remoteView=await evidence(b.witness,remote,b.hop),then=b.witness.p.at
 must(Math.abs(then-h.at)<60&&Math.abs(then-at)<60&&Math.abs(then-p.at)<60)
 const own=inspect(b.view,at),other=inspect(remoteView,then)
 must(own.rev===other.other&&own.rev===p.rev&&own.until===p.until&&own.other===other.rev)
 must(own.ack!==other.ack&&at<other.expires&&other.readAt<=at+90&&
      Math.max(own.expires,other.expires)<=Math.min(own.until,other.until))
 return {p,local,remote,own,other,at}
}

async function checkRead(d,p,own,at,pins){
 const r=await verifyDelivery(d,{pins})
 const q=d.query.p
 must(q.src===p.src&&q.dst===p.dst&&![p.id,p.request,p.result].includes(q.id))
 must(r.clientRead&&r.signatures===4&&r.id===p[p.role]&&r.tag===p[p.role+'Tag']&&
      r.readAt===own.readAt&&r.expires===own.expires&&r.checkedAt<=at)
 const n=JSON.parse(d.receipt.p.body).notice
 must(await ref(n)===own.ack&&n.p.version===own.other)
}

async function closure(d,p,local,at){
 if(d===null)return null
 exact(d,'query receipt')
 const c=await check(d.query,p.key,'grant','src dst id at')
 must(c.src===p.src&&c.dst===p.dst&&hex(c.id)&&time(c.at)&&![p.id,p.request,p.result].includes(c.id))
 const g=await evidence(d.receipt,local,d.query)
 exact(g,'rev mask until')
 must(positive(g.rev)&&g.rev===p.rev+1&&g.mask===0&&g.until===0&&d.receipt.p.at>=at)
 return d.receipt.p.at
}

export async function verifyExchangeSide(bytes,{expectedCode,pins}={}){
 const obj=parse(bytes)
 exact(obj,'format observation delivery closure')
 must(obj.format==='agentlink.exchange-side.1')
 const {p,local,remote,own,other,at}=await binding(obj.observation,pins)
 await checkRead(obj.delivery,p,own,at,pins)
 const [a,b,la,lb,q,r]=p.role==='request'?
   [p.src,p.dst,local,remote,own,other]:[p.dst,p.src,remote,local,other,own]
 must(q.readAt<=r.readAt+90)
 const code=await hash(JSON.stringify(['AgentLink/ExchangeReceipt/1',la,lb,a,b,p.request,p.requestTag,
                                  p.result,p.resultTag,q,r]))
 if(expectedCode!==undefined)must(digest(expectedCode)&&expectedCode===code)
 const closedAt=await closure(obj.closure,p,local,at)
 return {role:p.role,publishedSample:code===publicSampleCode,requesterFingerprint:await hash(a),responderFingerprint:await hash(b),
  requestId:p.request,resultId:p.result,requestReadAt:q.readAt,resultReadAt:r.readAt,
  revision:p.rev,observedAt:at,closedAt,code,signatures:closedAt===null?8:10}
}

export async function verifyExchange(a,b,expectedCode,{requireClosed=true,pins}={}){
 must(digest(expectedCode)&&typeof requireClosed==='boolean')
 const l=await verifyExchangeSide(a,{expectedCode,pins})
 const r=await verifyExchangeSide(b,{expectedCode,pins})
 must(l.role!==r.role)
 const [request,result]=l.role==='request'?[l,r]:[r,l]
 const closures=Number(l.closedAt!==null)+Number(r.closedAt!==null)
 must(!requireClosed||closures===2)
 return {request,result,publishedSample:l.publishedSample,code:l.code,signatures:l.signatures+r.signatures,closures,
         executionConfirmed:false,independentOperatorsConfirmed:false}
}
