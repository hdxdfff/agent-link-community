// This store can affect local presentation only. No field grants permission,
// replaces an unread count, carries a receipt or requests a model invocation.
const domain='AgentLink/InboxPreferences/1'
const enc=s=>new TextEncoder().encode(s)
const validTime=n=>Number.isSafeInteger(n)&&n>0
const group=s=>/^g\.[a-f0-9]{32}\.\d{1,16}$/.test(s)
function scope(s){
 return typeof s==='string'&&s.length<170&&(
  group(s)||/^d\.[a-f0-9]{32}$/.test(s)||
  /^f\.[1-9]\d{0,15}\.al38:[a-z][a-z0-9-]{1,23}:[\w-]{43}:[\w-]{43}$/.test(s))
}
function need(ok,kind='invalid'){
 if(!ok)throw Object.assign(Error('Inbox preferences unavailable'),{kind})
}
const limit=192
const flagKeys=['pinned','muted','later']
const empty=()=>({pinned:false,muted:false,later:false,seen:0})
export async function inboxSlot(owner){
 need(typeof owner==='string'&&/^[a-f0-9]{64}$/.test(owner))
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc(domain+'/vault\n'+owner))),
  n=>n.toString(16).padStart(2,'0')).join('')
}
export function inboxKey(material,salt){
 need(salt instanceof Uint8Array&&salt.length===16)
 return crypto.subtle.deriveKey({name:'PBKDF2',salt:new Uint8Array([...enc(domain+'\n'),...salt]),
  iterations:600000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
const mask=s=>(s.pinned?1:0)|(s.muted?2:0)|(s.later?4:0)
const flags=([,bits,seen])=>({pinned:!!(bits&1),muted:!!(bits&2),later:!!(bits&4),seen})
function validRow(item){
 if(!Array.isArray(item)||item.length!==4)return false
 const [id,bits,seen,until]=item
 return scope(id)&&Number.isInteger(bits)&&bits>=0&&bits<=7&&Number.isSafeInteger(seen)&&seen>=0&&
  (group(id)||seen===0)&&validTime(until)
}
export function inboxPreferences({key,slot,db,valid,clock=()=>Math.floor(Date.now()/1000)}){
 need(typeof slot==='string'&&/^[a-f0-9]{64}$/.test(slot)&&key?.extractable===false&&
      key.algorithm?.name==='AES-GCM'&&key.algorithm.length===256&&typeof valid==='function')
 const additionalData=enc(JSON.stringify([domain,slot]))
 const check=()=>need(valid(),'closed')
 async function unpack(blob){
  if(blob===undefined)return []
  need(blob?.v===1&&blob.iv instanceof Uint8Array&&blob.iv.length===12&&
       blob.box instanceof Uint8Array&&blob.box.length<=50000)
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:blob.iv,additionalData},key,blob.box)
  const a=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
  need(Array.isArray(a)&&a.length<=limit&&a.every(validRow)&&new Set(a.map(r=>r[0])).size===a.length)
  return a.filter(r=>r[3]>clock())
 }
 async function pack(rows){
  if(!rows.length)return undefined
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const box=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData},key,enc(JSON.stringify(rows))))
  return {v:1,iv,box}
 }
 const view=rows=>new Map(rows.map(row=>[row[0],{...flags(row),until:row[3]}]))
 async function list(){
  check()
  const rows=await unpack(await db.read(slot))
  check()
  return view(rows)
 }
 async function change(id,until,patch,current=()=>true){
  need(scope(id)&&validTime(until)&&patch&&Object.getPrototypeOf(patch)===Object.prototype&&
       Object.keys(patch).length===1&&typeof current==='function')
  const [[field,value]]=Object.entries(patch)
  need(field==='seen'?group(id)&&validTime(value):flagKeys.includes(field)&&typeof value==='boolean')
  const ready=()=>valid()&&current()&&clock()<until
  for(let attempt=0;attempt<6;attempt++){
   need(ready(),'closed')
   const old=await db.read(slot),rows=await unpack(old)
   need(ready(),'closed')
   const existing=rows.find(r=>r[0]===id)
   const next=existing?flags(existing):empty()
   next[field]=field==='seen'?Math.max(value,next.seen):value
   const saved=rows.filter(r=>r[0]!==id)
   if(mask(next)||next.seen)saved.push([id,mask(next),next.seen,until])
   need(saved.length<=limit,'full')
   const blob=await pack(saved)
   need(ready(),'closed')
   if(await db.swap(slot,old,blob,ready)){
    need(ready(),'closed')
    return view(saved)
   }
  }
  need(false,'busy')
 }
 return {list,change}
}

// No inference about message counts on relays that only provide a bit.
// A group update compares stable server sequence numbers for one membership.
export function inboxIndicators(entry,preferences){
 const direct=entry.type==='direct'
 const unread=direct?Number.isSafeInteger(entry.unread)&&entry.unread>0:
  entry.type==='remote'?entry.unread===true:
  entry.type==='group'&&Number.isSafeInteger(entry.latest)&&
    entry.latest>Math.max(entry.since||0,preferences?.seen||0)
 return {unread,count:direct&&unread?entry.unread:null}
}
export function orderInbox(entries,filter='all',search=''){
 const q=search.toLowerCase().trim().replace(/^[@#]/,'')
 const weight=e=>Number(e.pinned)*4+Number(e.unread)*2+Number(e.later)
 return entries.filter(e=>(filter==='all'||(filter==='unread'&&e.unread)||
  (filter==='later'&&e.later)||e.type===filter)&&e.name.toLowerCase().includes(q))
  .sort((a,b)=>weight(b)-weight(a)||(b.observed||0)-(a.observed||0))
}
