// One verified address and one selected, revocable text window. The UI
// cannot ask for service, history replication, a partial address or inference.
import {messageTag,verifyDelivery,encodeDelivery} from '../../delivery/proof.mjs'
import {reconcile,conversation} from '../../delivery/pending.mjs'
import {advance,cancellable} from '../../delivery/state.mjs'
import {receiving} from '../../delivery/receiving.mjs'
import {requireThat as need,checkedGrant,equalGrant,textOnly,time,validMessage} from './policy.mjs'
const utf=s=>new TextEncoder().encode(s)
const decode=x=>new TextDecoder('utf-8',{fatal:true}).decode(x)
const hex=(x,n)=>typeof x==='string'&&x.length===n&&!/[^a-f0-9]/.test(x)
const states=['queued','delivered','cancelled','expired','failed','revoked','read']

// Store recent proof references, never outgoing ciphertext to replay. Only
// confirmed outgoing bodies are retained here, encrypted at rest. No
// received text is stored on disk. Undisplayed inbox items stay with the relay.
async function archive(session,pin,ready){
 const {db,history:key,src}=session
 const slot='receipts/'+await conversation(src,pin.address)
 const aad=utf(JSON.stringify(['AgentLink/Summit/receipts/1',slot,src,pin.tag]))
 async function edit(grant,patch){
  for(let n=0;n<5;n++){
   need(ready(),'closed')
   const old=await db.read(slot)
   let data={rev:grant.rev,until:grant.until,rows:[]},changed=false
   if(old!==undefined){
    need(old.v===1&&old.box instanceof Uint8Array&&old.box.length<=260000&&
     old.iv instanceof Uint8Array&&old.iv.length===12)
    data=JSON.parse(decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:old.iv,additionalData:aad},key,old.box)))
    need(Number.isSafeInteger(data.rev)&&data.rev<=grant.rev&&Array.isArray(data.rows)&&data.rows.length<=24,'stale')
    if(data.rev!==grant.rev||!textOnly(grant)){
     data={rev:grant.rev,until:grant.until,rows:[]}
     changed=true
    }
    need(data.until===grant.until,'stale')
    for(const r of data.rows){
     need(hex(r.id,32)&&hex(r.tag,64)&&r.value?.id===r.id&&r.value.tag===r.tag&&states.includes(r.value.state)&&
      r.value.executionConfirmed===false&&Number.isSafeInteger(r.at)&&r.at>0)
     if(r.text!==null)validMessage(r.text)
    }
   }
   need(ready(),'closed')
   if(patch){
    need(textOnly(grant),'stale')
    const prior=data.rows.find(x=>x.id===patch.id)
    need(advance(prior?.value,patch.value),'stale')
    const item={...patch,at:prior?.at??patch.at,text:patch.text??prior?.text??null}
    data.rows=[item,...data.rows.filter(x=>x.id!==item.id)].sort((a,b)=>b.at-a.at).slice(0,24)
    changed=true
   }
   if(!changed)return data.rows
   let next
   if(data.rows.length){
    const iv=crypto.getRandomValues(new Uint8Array(12))
    const box=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},key,utf(JSON.stringify(data))))
    need(box.length<=260000,'full')
    next={v:1,iv,box}
   }
   const current=()=>ready()&&(!patch||textOnly(grant))
   need(current(),'closed')
   if(await db.swap(slot,old,next,current))return data.rows
  }
  need(false,'busy')
 }
 return edit
}
export async function mailbox(session,pin,active){
 const {src,pins,journal,book,read}=session,dst=pin.address
 const ready=()=>session.valid()&&active()
 const c=session.connect(dst,ready)
 const cache=await archive(session,pin,ready)
 const guard=()=>need(ready(),'closed')
 async function known(){
  guard()
  const saved=await book.get(pin.label)
  guard()
  need(saved.tag===pin.tag&&saved.address===dst&&saved.fingerprint===pin.fingerprint,'changed')
 }
 async function fresh(prior){
  await known()
  const g=checkedGrant(await c.grant())
  await known()
  if(prior)need(equalGrant(prior,g),'stale')
  return g
 }
 async function check(g){
  need(textOnly(g),'stale')
  await fresh(g)
  need(textOnly(g),'stale')
 }
 async function purge(g){
  if(g.rev>0){
   await journal.inspect(dst,g)
   await read.purge(dst,g.rev)
   await cache(g)
  }
 }
 async function access(){
  const g=await fresh()
  if(!textOnly(g))await purge(g)
  guard()
  return g
 }
 async function change(prior,seconds,save){
  const g=await fresh(prior)
  const next=checkedGrant(seconds===0?await c.cutRevision(g,ready,save):await c.allowText(g,seconds,ready))
  guard()
  if(!next.mask)await purge(next)
  return next
 }
 async function load(grant){
  await known()
  need(textOnly(grant),'stale')
  // The signed, revision-bound inbox checks the grant before AND after collection.
  let incoming
  try{incoming=await c.inboxWithTags(grant)}
  catch(e){if(e.kind==='denied')need(false,'stale');throw e}
  const ids=new Set()
  const inbox=incoming.map(({message:m,tag})=>{
   need(!ids.has(m.id)&&hex(tag,64)&&m.type==='text'&&m.parent===''&&m.src===dst&&m.dst===src,'untrusted')
   ids.add(m.id)
   return {id:m.id,tag,at:m.at,text:validMessage(m.value)}
  })
  const outgoing=await cache(grant)
  const pending=await journal.inspect(dst,grant)
  const reads=await read.list(dst,grant)
  await known()
  need(textOnly(grant),'stale')
  return {inbox,outgoing,pending,reads}
 }
 const expected=r=>({src,dst,id:r.id,tag:r.tag,now:time()})
 const verify=(snap,want)=>verifyDelivery({query:snap.q,receipt:snap.receipt},{pins,expected:want})
 async function finish(grant,r,result,text=null){
  await check(grant)
  const {record,value}=result
  need(value.id===r.id&&value.tag===r.tag&&!value.executionConfirmed,'untrusted')
  await cache(grant,{id:r.id,tag:r.tag,at:r.at,text,value})
  if(r.token)await journal.release(r)
  guard()
  return {value,file:encodeDelivery(record)}
 }
 async function send(grant,text){
  validMessage(text)
  await check(grant)
  let q
  try{q=c.seal('text',text)}catch{need(false,'message')}
  const reservation={op:'send',id:q.p.id,tag:await messageTag(q),at:q.p.at}
  const held=await journal.reserve(dst,grant,reservation,ready)
  need(held.held,'pending')
  const r=held.item
  try{await known();need(textOnly(grant),'stale')}
  catch(e){if(ready())await journal.release(r);throw e}
  // No hidden retry. A dropped send or a lost status is resolved by ID.
  let snap
  try{snap=await c.send(q,grant)}
  catch(e){
   // A pre-insert refusal is distinct from a failed follow-up status.
   if(e.kind==='refusedSend'&&ready())await journal.release(r)
   throw e
  }
  const value=await verify(snap,expected(r))
  return finish(grant,r,{value,record:{query:snap.q,receipt:snap.receipt}},text)
 }
 async function recover(grant,r){
  await check(grant)
  const result=await reconcile({item:r,src,dst,lookup:journal.inspect,grant:()=>fresh(grant),
   status:c.status,verify,valid:ready})
  return finish(grant,r,result)
 }
 async function status(grant,row){
  await check(grant)
  const r=(await cache(grant)).find(r=>r.id===row.id&&r.tag===row.tag)
  need(r,'stale')
  const snap=await c.status(r.id)
  const value=await verify(snap,expected(r))
  return finish(grant,r,{value,record:{query:snap.q,receipt:snap.receipt}})
 }
 async function cancel(grant,row){
  const before=await status(grant,row)
  need(cancellable(before.value,time()),'stale')
  const reservation={op:'cancel',id:row.id,tag:row.tag,at:time()}
  const held=await journal.reserve(dst,grant,reservation,ready)
  need(held.held,'pending')
  await check(grant)
  try{await c.cancel(row.id)}catch{ /* Only the next verified status decides. */ }
  return recover(grant,held.item)
 }
 const reader=g=>receiving({journal:read,channel:c,src,dst,grant:g,pins,nacl:globalThis.nacl,ready})
 async function acknowledge(grant,message,prior){
  await check(grant)
  const batch=await c.inboxWithTags(grant)
  need(batch.some(x=>x.tag===message.tag&&x.message.id===message.id&&x.message.value===message.text),'stale')
  await known()
  const ack=await reader(grant).acknowledge(message,prior)
  need(ack.sent,'busy')
  return reader(grant).inspect(ack.row)
 }
 async function inspect(grant,row,repair=false){
  await check(grant)
  return repair?reader(grant).repair(row):reader(grant).inspect(row)
 }
 async function forget(){
  const g=await fresh()
  need(!g.mask||g.until<=time(),'active')
  await purge(g)
  return book.forget(pin.label,pin.fingerprint,()=>fresh(g),ready)
 }
 return Object.freeze({access,change,load,send,recover,status,cancel,acknowledge,inspect,forget})
}
