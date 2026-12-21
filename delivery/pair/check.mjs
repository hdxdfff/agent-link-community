// The public reader needs no vault, NaCl secret, network, storage or clock.
// Recompute both selections first. Never trust a forwarded summary or slot.
import {inspectFolio} from '../folio/verify.mjs'
import {deliveryAccount,fingerprint,messageTag,verifyStatement} from '../proof.mjs'

export const protocol='AgentLink/FolioPair/1'
export const bounds=Object.freeze({count:10,record:12288,total:56000,seconds:1800,packet:120318,wire:128000,archive:150000})
export const sides=['link','summit']
export const json=JSON.stringify
export const hash=(purpose,...args)=>fingerprint(json([protocol+'/'+purpose,...args]))
export const now=()=>Math.floor(Date.now()/1000)
export function need(test,kind='invalid'){
 if(!test)throw Object.assign(Error('Unable to verify exchange'),{kind})
}
const whole=n=>Number.isSafeInteger(n)&&n>0&&n<Number.MAX_SAFE_INTEGER
const id=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x)
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
export const other=name=>name==='link'?'summit':'link'
export function shape(o,keys){
 const list=keys.split(' ')
 need(o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===list.length&&list.every(k=>Object.hasOwn(o,k)))
 return o
}
export function compact(s,max=bounds.wire){
 need(typeof s==='string'&&s.length<=max&&!/[^\x20-\x7e]/.test(s))
 let quote=false,depth=0
 for(let i=0;i<s.length;i++){
  const c=s[i]
  if(quote&&c==='\\'){i++;continue}
  if(c==='"')quote=!quote
  if(!quote&&'{['.includes(c))need(++depth<=16)
  if(!quote&&'}]'.includes(c))need(--depth>=0)
 }
 need(!quote&&!depth)
 const o=JSON.parse(s)
 need(json(o)===s)
 return o
}
export async function selection(values,trust,src,dst){
 const pins={link:{key:trust.link.key},summit:{key:trust.summit.key}}
 need(Array.isArray(values)&&values.length>=4&&values.length<=bounds.count,'count')
 const files=values.slice().map(s=>{
  need(typeof s==='string'&&s.length<=bounds.record,'count')
  const text=s.replace(/\r?\n$/,'')
  compact(text,bounds.record)
  return text
 })
 need(files.reduce((n,s)=>n+s.length,0)<=bounds.total,'count')
 const report=await inspectFolio(files,pins)
 const {contacts,cuts,transfers,entries,duplicates,accounts}=report
 const home=deliveryAccount(src,pins).name,peer=other(home)
 need(deliveryAccount(dst,pins).name===peer,'pair')
 need(accounts[sides.indexOf(home)].fingerprint===await fingerprint(src)&&
      accounts[sides.indexOf(peer)].fingerprint===await fingerprint(dst),'pair')
 need(!duplicates&&entries.length===files.length,'duplicate')
 need(entries.every(x=>x.side===home),'side')
 need(contacts.length===1&&cuts.length===1&&transfers.length===files.length-2,'partial')
 need(new Set(transfers.map(t=>t.from)).size===2&&transfers.every(t=>!t.paired&&
   (t.from===home?t.state==='read':t.state==='observer')),'partial')
 const entryOf=t=>entries.find(x=>x.id===t.id)
 const data=e=>JSON.parse(files[e.index-1])
 const cut=data(entries.find(x=>x.type==='cut'))
 const terms=[]
 for(const t of transfers){
  const e=entryOf(t),r=data(e),p=r.query.p
  const notice=e.type==='out'?compact(r.receipt.p.body,6800).notice:null
  const tag=notice?notice.p.tag:p.tag
  const claim=notice?await messageTag(compact(notice.p.claim,1550)):p.intent
  need(digest(tag)&&digest(claim)&&whole(t.rev)&&whole(t.expires))
  terms.push([t.id,t.from,t.rev,t.expires,tag,claim])
 }
 terms.sort((a,b)=>a[0]<b[0]?-1:1)
 // The two observers share these facts, not the individual files, timestamps
 // of status queries, or party-local approval. Neither can pick a third party.
 const slot=await hash('scope',...accounts.map(a=>a.fingerprint),contacts[0].stages,terms)
 const revision=cuts[0].rev
 const observed=Math.max(...entries.map(x=>x.at))
 const who=await messageTag(cut.receipt)
 const preview=await hash('review',slot,src,dst,report.digest,who,revision,bounds.seconds,pins.link.key,pins.summit.key)
 return {src,dst,home,peer,slot,report,cut,revision,observed,preview,who,files}
}
export async function combined(a,b,pins){
 need(a.src===b.dst&&a.dst===b.src&&a.slot===b.slot,'pair')
 const r=await inspectFolio(a.files.concat(b.files),pins)
 need(r.complete&&!r.duplicates&&r.directions===2&&r.matched===a.report.transfers.length&&r.matched===b.report.transfers.length,'conflict')
 return {report:r,code:await hash('joint',a.slot,r.digest)}
}
export const commitment=(a,file)=>hash('bind',a.preview,file)
export const role=h=>h==='link'?'owner':'requester'
const signFields='at id src slot offer other'
const pub=(src,pins)=>deliveryAccount(src,pins).key
async function intent(o,src,dst,slot,pins,t,expected){
 const p=await verifyStatement(o,pub(src,pins),'parcel.intent','at id src dst slot role revision file until binding cut')
 const side=deliveryAccount(src,pins).name
 need(p.src===src&&p.dst===dst&&p.slot===slot&&p.role===role(side)&&whole(p.revision)&&id(p.id))
 need(p.at<=t+60&&p.until===p.at+bounds.seconds&&digest(p.file)&&digest(p.binding)&&digest(p.cut))
 if(expected)need(p.cut===expected.who&&p.revision===expected.revision&&p.at>=expected.observed&&
   p.binding===await commitment(expected,p.file),'commitment')
 return p
}
async function accepted(ack,mine,theirs,pins,t,code){
 const p=await verifyStatement(ack,mine.p.key,'parcel.accepted',signFields+' code')
 need(id(p.id)&&p.id!==mine.p.id&&p.id!==theirs.p.id&&digest(p.code)&&p.code===code,'commitment')
 need(p.src===mine.p.src&&p.slot===mine.p.slot&&p.offer===await messageTag(mine)&&p.other===await messageTag(theirs))
 need(p.at<=t+60&&p.at>=Math.max(mine.p.at,theirs.p.at)-60&&p.at<Math.min(mine.p.until,theirs.p.until))
}
export async function verifyView({query,receipt},pins,own,offer,opposite,code,live=0){
 const {src,dst,home,peer,slot}=own
 const p=await verifyStatement(query,pub(src,pins),'parcel.exchange',signFields+' action receipt')
 const {action}=p
 const r=await verifyStatement(receipt,pins.link.key,'proof','at for body')
 const t=r.at
 need(id(p.id)&&p.id!==offer.p.id&&p.src===src&&p.slot===slot&&p.offer===await messageTag(offer))
 need(p.at>=offer.p.at-60&&p.at<offer.p.until&&['join','get','put','confirm','stop'].includes(action))
 need((['join','stop'].includes(action)?p.other==='':digest(p.other))&&(action==='confirm'?digest(p.receipt):p.receipt===''))
 need(r.for===await messageTag(query)&&Math.abs(p.at-t)<=60&&(!live||Math.abs(t-live)<120))
 const data=compact(r.body)
 await intent(offer,src,dst,slot,pins,t,own)
 if(action==='stop'){
  shape(data,'stopped slot')
  need(data.stopped===true&&data.slot===slot)
  return {phase:'stopped'}
 }
 const {state:s,body}=shape(data,'state body')
 shape(s,'slot until link summit uploaded linkMatch summitMatch')
 const mine=s[home],theirs=s[peer],first=s[home+'Match'],second=s[peer+'Match']
 need(s.slot===slot&&json(mine)===json(offer)&&s.until>t&&s.until>p.at&&(!live||live<s.until),'expired')
 need([0,1,2,3].includes(s.uploaded))
 if(action!=='get')need(body===null)
 if(theirs===null){
  need(action==='join'&&!s.uploaded&&s.until===mine.p.until&&first===null&&second===null)
  return {phase:'waiting',until:s.until}
 }
 const b=await intent(theirs,dst,src,slot,pins,t,opposite)
 need(b.id!==mine.p.id&&b.file!==mine.p.file&&s.until===Math.min(mine.p.until,b.until)&&Math.max(mine.p.at,b.at)<s.until)
 need(action==='join'||p.other===await messageTag(theirs))
 // The receiver's revision can differ on the two homes.
 const rev=own.report.transfers.find(x=>x.to===peer).rev
 need(b.revision===rev,'revision')
 if(first!==null||second!==null){
  need(s.uploaded===3&&first!==null&&opposite&&digest(code))
  await accepted(first,mine,theirs,pins,t,code)
  if(second!==null){
   await accepted(second,theirs,mine,pins,t,code)
   need(first.p.id!==second.p.id)
  }
 }
 const sent=!!(s.uploaded&(home==='link'?1:2))
 if(action==='put')need(sent)
 if(action==='get')need(s.uploaded===3&&!first&&typeof body==='string'&&body.length===bounds.packet&&await fingerprint(body)===b.file)
 if(action==='confirm')need(first&&p.receipt===await messageTag(first)&&first.p.id!==p.id)
 const phase=second?'complete':first?'accepted':!sent?'ready':s.uploaded===3?'available':'uploaded'
 return {phase,until:s.until,theirs,body,state:s}
}
export const format='agentlink.folio-pair.1'
export async function verifyArchive(text,pins){
 need(typeof text==='string'&&text.length<=bounds.archive)
 const d=shape(compact(text.replace(/\r?\n$/,''),bounds.archive),'format link summit query receipt')
 need(d.format===format&&['confirm','join'].includes(d.query.p.action))
 const src=d.query.p.src,home=deliveryAccount(src,pins).name
 const s=compact(d.receipt.p.body,6800).state
 const offer=s[home],dst=offer.p.dst
 const a=await selection(d[home],pins,src,dst)
 const b=await selection(d[other(home)],pins,dst,src)
 const {report,code}=await combined(a,b,pins)
 const v=await verifyView(d,pins,a,offer,b,code)
 need(v.phase==='complete')
 return {code,report,observer:home,at:d.receipt.p.at,scope:a.slot,confirmations:2,
  signatures:report.signatures+6,offline:true,executionConfirmed:false,operatorsVerified:false,liveGrantChecked:false}
}
