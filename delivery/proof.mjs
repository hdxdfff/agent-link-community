// The same verifier runs on the browser, Node and the offline receipt reader.
// A relay can attest to delivery. Only the recipient's signed read can attest to a client read.
const encoder=new TextEncoder()
function requireValue(ok){if(!ok)throw Error('Unable to verify delivery evidence.')}
const int=x=>Number.isSafeInteger(x)&&x>=0
const time=x=>int(x)&&x>0&&x<8640000000000
const id=x=>typeof x==='string'&&/^[0-9a-f]{32}$/.test(x)
const digest=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)
function exact(o,s){
 const names=s.split(' ')
 requireValue(o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===names.length&&names.every(k=>Object.hasOwn(o,k)))
}
function encoded(s,n){
 requireValue(typeof s==='string'&&s.length===Math.ceil(n*8/6))
 const text=atob(s.replaceAll('-','+').replaceAll('_','/'))
 requireValue(text.length===n&&btoa(text).replaceAll('+','-').replaceAll('/','_').replace(/=+$/u,'')===s)
 return Uint8Array.from(text,c=>c.charCodeAt(0))
}
const serialized=p=>{
 requireValue(Object.values(p).every(v=>typeof v==='string'||Number.isSafeInteger(v)))
 return encoder.encode('AgentLink/Mesh/3.8\n'+JSON.stringify(p,Object.keys(p).sort()))
}
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),c=>c.toString(16).padStart(2,'0')).join('')
export const fingerprint=address=>hash(encoder.encode(address))
export const messageTag=packet=>hash(serialized(packet.p))
export function deliveryAccount(s,pins){
 requireValue(typeof s==='string'&&s.length<=125)
 const [v,name,key,box,...more]=s.split(':')
 requireValue(v==='al38'&&!more.length&&/^[a-z][a-z0-9-]{1,23}$/.test(name)&&Object.hasOwn(pins,name))
 encoded(key,32);encoded(box,32)
 return {name,key,box,node:pins[name].key}
}
const readJSON=(s,max)=>{
 requireValue(typeof s==='string'&&s.length<=max)
 const item=JSON.parse(s)
 // The relay emits compact JSON. A second interpretation of a repeated field is not evidence.
 requireValue(JSON.stringify(item)===s)
 return item
}
export function parseDelivery(text){
 requireValue(typeof text==='string'&&encoder.encode(text).length<=12288)
 return readJSON(text.trim(),12288)
}
export function encodeDelivery(record){
 exact(record,'query receipt')
 return JSON.stringify(record)+'\n'
}
// The browser-only reader has no signing library. Verify against the platform
// Ed25519 implementation there. Existing clients may pass their pinned NaCl.
export async function verifyStatement(s,key,kind,fields,nacl){
 exact(s,'p sig');exact(s.p,'key kind '+fields)
 requireValue(s.p.kind===kind&&s.p.key===key&&time(s.p.at))
 const data=serialized(s.p),sig=encoded(s.sig,64),publicKey=encoded(key,32)
 if(nacl===undefined){
  const imported=await crypto.subtle.importKey('raw',publicKey,'Ed25519',false,['verify'])
  requireValue(await crypto.subtle.verify('Ed25519',imported,sig,data))
 }else{
  requireValue(nacl.sign.detached.verify(data,sig,publicKey)===true)
 }
 return s.p
}
export async function verifyDelivery(record,{pins,nacl,expected}){
 exact(record,'query receipt')
 const {query,receipt}=record
 const {src,dst}=query.p
 const a=deliveryAccount(src,pins),b=deliveryAccount(dst,pins)
 requireValue(a.name!==b.name&&a.key!==b.key&&a.node!==b.node&&a.key!==a.box&&b.key!==b.box)
 const verify=(s,key,kind,fields)=>verifyStatement(s,key,kind,fields,nacl)
 const p=await verify(query,a.key,'status','id src dst target at')
 requireValue(id(p.id)&&id(p.target))
 const r=await verify(receipt,a.node,'proof','at for body')
 requireValue(r.for===await messageTag(query)&&Math.abs(r.at-p.at)<=95)
 const d=readJSON(r.body,6800)
 exact(d,'id tag state expires attempts notice')
 const {state,tag,notice}=d
 requireValue(p.target===d.id&&digest(tag)&&int(d.attempts)&&d.attempts<=8&&time(d.expires))
 requireValue(['queued','delivered','read','failed','expired','cancelled','revoked'].includes(state))
 if(['delivered','queued'].includes(state))requireValue(d.expires>=r.at-1)
 if(state==='expired')requireValue(d.expires<=r.at)
 if(expected){
  requireValue(src===expected.src&&dst===expected.dst&&d.id===expected.id&&tag===expected.tag)
  requireValue(time(expected.now)&&Math.abs(expected.now-r.at)<=120)
 }
 let signatures=2,deliveredAt=null,readAt=null
 if(state==='read'){
  const h=await verify(notice,b.node,'hop','op from to nonce at tag version claim')
  requireValue(h.op==='ack'&&h.from===b.name&&h.to===a.name&&id(h.nonce)&&h.tag===tag&&int(h.version)&&h.version>0)
  requireValue(h.at<=r.at+90&&h.at<=d.expires+90)
  const read=await verify(readJSON(h.claim,1550),b.key,'read','src dst id target at')
  requireValue(read.src===dst&&read.dst===src&&read.target===d.id&&id(read.id)&&Math.abs(h.at-read.at)<120)
  readAt=h.at
  signatures+=2
 }else if(notice!==null){
  requireValue(['delivered','cancelled','expired','revoked'].includes(state))
  exact(notice,'q receipt data')
  const h=await verify(notice.q,a.node,'hop','op from to nonce at tag version claim')
  requireValue(h.op==='put'&&h.from===a.name&&h.to===b.name&&id(h.nonce)&&h.tag===tag&&int(h.version)&&h.version>0)
  requireValue(h.at<=r.at&&h.at<=d.expires)
  if(h.claim!==''){
   const link=readJSON(h.claim,200)
   exact(link,'reply tag');requireValue(id(link.reply)&&digest(link.tag))
  }
  const accepted=await verify(notice.receipt,b.node,'proof','at for body')
  requireValue(accepted.for===await messageTag(notice.q)&&Math.abs(accepted.at-h.at)<=95&&accepted.at<=r.at+90)
  const body=readJSON(accepted.body,200)
  exact(body,'id state');exact(notice.data,'id state')
  requireValue(body.id===d.id&&body.state==='delivered'&&notice.data.id===d.id&&notice.data.state===body.state)
  deliveredAt=accepted.at
  signatures+=2
 }else requireValue(state!=='delivered')
 const code=await hash(encoder.encode(JSON.stringify(['AgentLink/Delivery/1',a.node,b.node,src,dst,d.id,tag,state,d.expires,
   readAt?await messageTag(notice):deliveredAt?await messageTag(notice.receipt):''])))
 return {state,id:d.id,tag,code,from:a.name,to:b.name,sender:await fingerprint(src),recipient:await fingerprint(dst),
  checkedAt:r.at,deliveredAt,readAt,expires:d.expires,attempts:d.attempts,signatures,
  clientRead:readAt!==null,executionConfirmed:false}
}
