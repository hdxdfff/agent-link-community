// A single pending introduction per unlocked browser identity. No grants,
// automatic retries, background polling, URL parameters, or file imports.
import {meetWire} from './intro-wire.mjs'
import {cardFingerprint} from './card.mjs'
const domain='AgentLink/LocalMeetings/1'
const utf=s=>new TextEncoder().encode(s)
const hex=bytes=>Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('')
const hash=async v=>hex(await crypto.subtle.digest('SHA-256',utf(v)))
const need=(v,kind='untrusted')=>{if(!v)throw Object.assign(Error('Introduction unavailable'),{kind})}
const now=()=>Math.floor(Date.now()/1000)
const id=()=>hex(crypto.getRandomValues(new Uint8Array(16)))
const json=JSON.stringify
const MAX=174000
export const meetingSlot=contactSlot=>hash(domain+'\n'+contactSlot)

export function introductionShelf({src,key,slot:book,db,valid}){
 const holder=async()=>{
  const slot=await meetingSlot(book)
  return {slot,aad:utf(json([domain,slot,src]))}
 }
 async function snapshot(){
  need(valid(),'closed')
  const {slot,aad}=await holder(),old=await db.read(slot)
  need(valid(),'closed')
  if(old===undefined)return {slot,old,data:{item:null,archive:[]}}
  need(old?.v===1&&old.iv instanceof Uint8Array&&old.iv.length===12&&
   old.box instanceof Uint8Array&&old.box.length>16&&old.box.length<=MAX,'storage')
  let d
  try{
   const decrypt={name:'AES-GCM',iv:old.iv,additionalData:aad}
   const text=new TextDecoder('utf-8',{fatal:true}).decode(await crypto.subtle.decrypt(decrypt,key,old.box))
   d=JSON.parse(text)
   need(json(d)===text&&Object.hasOwn(d,'item')&&Array.isArray(d.archive)&&d.archive.length<=16)
  }catch{need(false,'storage')}
  need(valid(),'closed')
  return {slot,old,data:d}
 }
 async function change(s){
  const {slot,aad}=await holder()
  need(slot===s.slot)
  const data=s.data
  data.archive=data.archive.filter(a=>a.until>now())
  if(!data.item&&!data.archive.length)return {slot,old:s.old,next:undefined}
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const box=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},key,utf(json(data))))
  need(box.length<=MAX,'full')
  return {slot,old:s.old,next:{v:1,iv,box}}
 }
 async function store(s,ok,bookChange){
  const next=await change(s)
  need(ok()&&valid(),'closed')
  const written=bookChange?await db.swapPair(bookChange,next,ok):await db.swap(next.slot,next.old,next.next,ok)
  need(written,'changed')
  s.old=next.next
 }
 async function retire(tag,changeBook,ok){
  const s=await snapshot()
  s.data.archive=s.data.archive.filter(a=>a.tag!==tag)
  return db.swapPair(changeBook,await change(s),ok)
 }
 return {snapshot,store,retire}
}

const peerOf=x=>x.role==='host'?x.join:x.offer
const other=x=>x.role==='host'?'guest':'host'
const until=x=>x.offer.p.until
const yes=()=>true

export function introductionSession({src,pins,signer,transport,shelf,unbound,get,valid}){
 const api=meetWire(pins)
 const home=src.split(':')[1]
 const enabled=(ready=()=>true,x)=>valid()&&ready()&&(!x||(now()>=x.offer.p.at-60&&now()<until(x)))
 const gate=(ready,x)=>{
  need(valid()&&ready(),'closed')
  if(x)need(enabled(ready,x),'expired')
 }
 async function describe(x){
  const peer=peerOf(x)?.p.src
  return Object.freeze({label:x.label,role:x.role,revision:x.revision,until:until(x),
   pending:x.pending,available:x.at>0,reads:x.reads,confirmed:!!x[x.role],otherConfirmed:!!x[other(x)],
   myCode:x.join&&x.at?await api.code(x.role,x.offer,x.join):null,
   address:peer||null,fingerprint:peer?await cardFingerprint(peer):null,
   invitation:x.role==='host'&&x.at&&!peer?await api.locator(x.offer):null})
 }
 async function active(revision,ready){
  gate(ready)
  const s=await shelf.snapshot(),x=s.data.item
  need(x&&x.revision===revision,'changed')
  gate(ready,x)
  return s
 }
 async function prepare(ready){
  gate(ready)
  const s=await shelf.snapshot()
  if(s.data.item)need(until(s.data.item)<=now(),'inProgress')
  gate(ready)
  return s
 }
 async function post(node,q,ready,x){
  gate(ready,x)
  const res=await transport(node,json(q))
  gate(ready,x)
  const v=await api.consume(node,q,res)
  gate(ready,x)
  return v
 }
 async function send(s,q,ready){
  const x=s.data.item,ok=()=>enabled(ready,x)
  x.revision=id()
  x.pending=q.p.kind.slice(5)
  // A lost response is resolved by a fresh view. Never send an unstored
  // approval, repeat a delivery on reconnect, or trust an old response.
  await shelf.store(s,ok)
  const result=await post(x.home,q,ready,x)
  need(result.at>=x.at,'clock')
  if(x.pending==='cancel'){
   need(result.body.cancelled===true)
   s.data.item=null
   await shelf.store(s,ok)
   return Object.freeze({cancelled:true})
  }
  const body=result.body
  need(result.role===x.role&&result.room===x.room)
  for(const part of ['offer','join','host','guest']){
   need(!x[part]||api.same(x[part],body[part]),'changed')
   x[part]=body[part]
  }
  need(!x[x.role]||x.decisions.some(q=>api.same(q,x[x.role])),'foreign')
  x.at=result.at
  x.pending=null
  x.revision=id()
  if(x.host&&x.guest){
   const peer=peerOf(x).p.src
   const planned=await unbound(x.label,peer,x.offer.p.id)
   const {pin,change}=planned
   const entry={tag:pin.tag,until:x.at+86400,record:result.record}
   s.data.archive=[entry,...s.data.archive.filter(a=>a.until>now())].slice(0,16)
   s.data.item=null
   const value=await describe(x)
   await shelf.store(s,ok,change)
   gate(ready)
   return Object.freeze({...value,pin,record:result.record,observed:x.at})
  }
  await shelf.store(s,ok)
  const view=await describe(x)
  gate(ready,x)
  return view
 }
 async function start(label,offer,join,ready){
  const s=await prepare(ready)
  const role=join?'guest':'host',node=offer.p.src.split(':')[1]
  need((join?join.p.src:offer.p.src)===src)
  const room=await api.ref(offer)
  if(join)api.distinct(src,offer.p.src)
  await unbound(label,join?offer.p.src:null)
  const x={label,role,home:node,room,offer,join,host:null,guest:null,at:0,decisions:[],reads:0}
  s.data.item=x
  gate(ready,x)
  return send(s,join||offer,ready)
 }
 async function status(ready=yes){
  gate(ready)
  const s=await shelf.snapshot(),x=s.data.item
  const expired=x&&until(x)<=now(),trim=s.data.archive.some(a=>a.until<=now())
  if(expired)s.data.item=null
  if(expired||trim)await shelf.store(s,()=>valid()&&ready())
  const item=x&&!expired?await describe(x):null
  gate(ready)
  return Object.freeze({item,expired:!!expired})
 }
 async function preview(text,ready=yes){
  const {home:node,room}=api.parse(text)
  need(node!==home,'network')
  await prepare(ready)
  const q=await api.query('meet.preview',null,null,room)
  const {record,body,at}=await post(node,q,ready)
  const address=body.offer.p.src
  api.distinct(src,address)
  const fp=await cardFingerprint(address)
  gate(ready)
  return Object.freeze({address,fingerprint:fp,until:body.offer.p.until,
   async join(label,again=yes){
    gate(again)
    need(now()<body.offer.p.until,'expired')
    need(Math.abs(now()-at)<120,'previewAgain')
    const checked=await api.inspect(record,node,true,true)
    need(checked.room===room&&checked.body.offer.p.src===address)
    const join=await api.query('meet.join',src,signer,room)
    return start(label,checked.body.offer,join,again)
   }})
 }
 async function receipt(pin,ready=yes){
  gate(ready)
  const s=await shelf.snapshot(),a=s.data.archive.find(a=>a.tag===pin.tag&&a.until>now())
  if(!a)return null
  const result=await api.offline(a.record)
  const peer=peerOf({...result.body,role:result.role}).p.src
  const owner=result.role==='host'?result.body.offer:result.body.join
  need(owner.p.src===src&&peer===pin.address&&(await get(pin.label)).tag===a.tag,'changed')
  gate(ready)
  return Object.freeze({record:a.record,observed:result.at,role:result.role,myCode:result.code,until:a.until})
 }
 return Object.freeze({
  status,preview,receipt,
  async invite(label,ready=yes){
   gate(ready)
   return start(label,await api.query('meet.offer',src,signer),null,ready)
  },
  async resume(revision,ready=yes){
   const s=await active(revision,ready),x=s.data.item
   need(x.reads<48,'reads')
   x.reads++
   return send(s,await api.query('meet.view',src,signer,x.room),ready)
  },
  async confirm(revision,peerCode,ready=yes){
   const s=await active(revision,ready),x=s.data.item
   need(!x.pending&&x.at&&x.join&&!x[x.role]&&x.decisions.length<4,'refresh')
   need(typeof peerCode==='string'&&peerCode===await api.code(other(x),x.offer,x.join),'mismatch')
   await unbound(x.label,peerOf(x).p.src)
   gate(ready,x)
   const q=await api.query('meet.confirm',src,signer,x.room,x.join)
   x.decisions.push(q)
   return send(s,q,ready)
  },
  async cancel(revision,ready=yes){
   const s=await active(revision,ready),x=s.data.item
   return send(s,await api.query('meet.cancel',src,signer,x.room),ready)
  },
  // Available only to discard an unresolved attempt. This cannot cancel a
  // remote operation, restore a pin or change any existing authority.
  async discard(revision,ready=yes){
   const s=await active(revision,ready)
   need(s.data.item.pending,'refresh')
   s.data.item=null
   await shelf.store(s,()=>valid()&&ready())
  }
 })
}
