// Offline aggregator. All trust roots are supplied by the application. A
// digest of the chosen evidence is NOT an independent statement of identity.
import {meetWire} from '../../messenger/intro-wire.mjs'
import {verifyReadback} from '../received.mjs'
import {deliveryAccount,fingerprint,messageTag,parseDelivery,verifyDelivery,verifyStatement} from '../proof.mjs'

const homes=['link','summit']
const json=JSON.stringify
const id=v=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v)
const int=n=>Number.isSafeInteger(n)&&n>0&&n<Number.MAX_SAFE_INTEGER
const reject=(kind='invalid',index=0)=>{
 throw Object.assign(Error('Unable to match the supplied records.'),{kind,index})
}
const need=(ok,kind,index)=>{if(!ok)reject(kind,index)}
export const limits=Object.freeze({files:52,bytes:12288})

function decode(s){
 need(typeof s==='string'&&s.length>0&&s.length<=limits.bytes)
 // UTF-8 BOM, control characters, extra objects and ambiguous encodings are
 // not emitted by either exporter. Limit nesting before JSON.stringify.
 need(!/[^\x20-\x7e]/.test(s.replace(/\r?\n$/,'')))
 let quoted=false,depth=0
 for(let i=0;i<s.length;i++){
  const c=s[i]
  if(quoted&&c==='\\'){i++;continue}
  if(c==='"')quoted=!quoted
  if(!quoted&&'{['.includes(c))need(++depth<=14)
  if(!quoted&&'}]'.includes(c))need(--depth>=0)
 }
 need(!quoted&&!depth)
 return parseDelivery(s)
}
function exact(obj,s){
 const fields=s.split(' ')
 need(obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===fields.length&&fields.every(k=>Object.hasOwn(obj,k)))
}

async function revoked(record,a){
 exact(record,'format query receipt')
 const p=await verifyStatement(record.query,a.key,'cut','src dst id at rev')
 need(id(p.id)&&int(p.rev))
 const r=await verifyStatement(record.receipt,a.node,'proof','at for body')
 need(r.for===await messageTag(record.query)&&Math.abs(r.at-p.at)<=95)
 const d=JSON.parse(r.body)
 exact(d,'rev mask until')
 need(json(d)===r.body&&d.rev===p.rev+1&&d.mask===0&&d.until===0)
 return {side:a.name,rev:p.rev,at:r.at,signatures:2}
}

async function inspect(s,pins,wire){
 const record=decode(s)
 const {query,receipt,format}=record
 const p=query.p
 const mark=async()=>[await messageTag(query),await messageTag(receipt)]
 if(format==='agentlink.meet.1'){
  need(s.length<=7601)
  const {role,code,signatures,at,body}=await wire.offline(json(record))
  const {offer,join,host,guest}=body
  const src=offer.p.src,dst=join.p.src
  const room=await messageTag(offer)
  return {src,dst,mark:await mark(),contact:{role,at,room,code,signatures,
   confirmed:Math.max(host.p.at,guest.p.at),side:deliveryAccount(p.src,pins).name,
   stages:await Promise.all([offer,join,host,guest].map(messageTag))}}
 }
 const {src,dst}=p
 const a=deliveryAccount(src,pins),b=deliveryAccount(dst,pins)
 if(format==='agentlink.revoke.1'){
  need(s.length<=3000)
  return {src,dst,cut:await revoked(record,a),mark:await mark()}
 }
 exact(record,'query receipt')
 if(p.kind==='status'){
  const d=await verifyDelivery(record,{pins})
  const {notice}=JSON.parse(receipt.p.body)
  const more=d.clientRead?{rev:notice.p.version,intent:await messageTag(JSON.parse(notice.p.claim))}:{}
  return {src,dst,mark:await mark(),out:{...d,...more}}
 }
 need(p.kind==='contact.readback'&&s.length<=6400)
 // Offline reference time, not a fresh challenge. Require the full reciprocal
 // match below before labeling either record as corroborated by its peer.
 const d=await verifyReadback(record,{pins,expected:{...p,id:p.target,now:receipt.p.at}})
 need(d.file&&d.match==='confirmed'&&d.recorded&&a.name===d.to&&b.name===d.from)
 return {src,dst,mark:await mark(),in:{from:d.from,to:d.to,id:d.id,tag:d.tag,rev:p.rev,until:p.until,
  expires:d.expires,intent:d.intent,checkedAt:d.checkedAt,signatures:d.signatures}}
}

export async function inspectFolio(files,trust){
 need(Array.isArray(files)&&files.length>=1&&files.length<=limits.files,'count')
 const raw=files.slice()
 const pins={link:{key:trust.link.key},summit:{key:trust.summit.key}}
 const wire=meetWire(pins)
 const contacts=[],cuts=[],marks=[],entries=[],messages=new Map(),seen=new Set()
 let pair,duplicates=0,signatures=0
 for(let i=0;i<raw.length;i++){
  const index=i+1
  let r
  try{r=await inspect(raw[i],pins,wire)}catch{reject('invalid',index)}
  const {src,dst,mark,contact,cut,out}=r
  const a=deliveryAccount(src,pins),b=deliveryAccount(dst,pins)
  need(a.name!==b.name&&new Set([a.key,a.box,b.key,b.box,a.node,b.node]).size===6,'invalid',index)
  const ids=a.name==='link'?[src,dst]:[dst,src]
  if(!pair)pair=ids
  need(pair[0]===ids[0]&&pair[1]===ids[1],'pair',index)
  const label=mark.join('.')
  if(seen.has(label)){duplicates++;continue}
  seen.add(label);marks.push(label)
  const item=contact||cut||out||r.in
  signatures+=item.signatures
  const type=contact?'contact':cut?'cut':out?'out':'in'
  entries.push({index,type,side:item.side||(out?item.from:item.to),at:item.at??item.checkedAt,
    signatures:item.signatures,id:item.id})
  if(contact){
   need(!contacts.length||(contacts.length===1&&contacts[0].role!==contact.role&&
     json(contacts[0].stages)===json(contact.stages)),'room',index)
   contacts.push(contact)
  }else if(cut){
   need(!cuts.some(x=>x.side===cut.side),'revision',index)
   cuts.push(cut)
  }else{
   const msg=messages.get(item.id)||{id:item.id,from:item.from,to:item.to}
   need(!msg[type]&&msg.from===item.from&&msg.to===item.to,'conflict',index)
   msg[type]=item
   messages.set(msg.id,msg)
  }
 }
 const introduced=contacts[0]?.confirmed||0
 const revisions=new Map()
 function revision(home,rev){
  if(!rev)return
  need(!revisions.has(home)||revisions.get(home)===rev,'revision')
  revisions.set(home,rev)
 }
 for(const c of cuts){
  revision(c.side,c.rev)
  need(c.at>=introduced,'chronology')
 }
 const transfers=[]
 for(const {id,from,to,out,in:inc} of messages.values()){
  const done=!!(out&&inc)
  if(done)need(out.clientRead&&out.tag===inc.tag&&out.rev===inc.rev&&out.intent===inc.intent&&
    out.expires===inc.expires&&out.readAt<=inc.checkedAt+90,'conflict')
  const rev=out?.rev??inc?.rev
  revision(to,rev)
  // The ACK's version is the recipient's local grant. Each side can be
  // on a different revision. Status can legitimately be inspected later.
  const read=out?.readAt
  if(read)need(read>=introduced&&cuts.every(c=>read<=c.at),'chronology')
  if(inc)need(inc.checkedAt>=introduced&&cuts.filter(c=>c.side===to).every(c=>inc.checkedAt<=c.at),'chronology')
  transfers.push({id,from,to,rev,paired:done,state:out?.state||'observer',readAt:read||null,
   recipientCheckedAt:inc?.checkedAt||null,senderCheckedAt:out?.checkedAt||null,
   expires:(out||inc).expires,code:out?.code||null})
 }
 const accounts=await Promise.all(pair.map(async(s,i)=>({home:homes[i],fingerprint:await fingerprint(s),
  relay:pins[homes[i]].key})))
 const digest=await fingerprint(json(['AgentLink/Folio/1',...accounts.map(a=>a.fingerprint),marks.sort()]))
 const matched=transfers.filter(x=>x.paired)
 const directions=new Set(matched.map(x=>x.from)).size
 const complete=contacts.length===2&&cuts.length===2&&directions===2&&matched.length===transfers.length
 return {digest,accounts,contacts,cuts,transfers,entries,duplicates,signatures,directions,matched:matched.length,
  complete,executionConfirmed:false,operatorsVerified:false,liveGrantChecked:false,offline:true}
}
