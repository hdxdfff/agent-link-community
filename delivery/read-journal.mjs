// A restart can recover the digest of an ACK but not the command that signed it.
// Only the CAS winner may send. There is no queued writer, automatic resubmit,
// inference request, message plaintext, device grant or second signing key.
const domain='AgentLink/ReadJournal/1'
const enc=s=>new TextEncoder().encode(s)
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc(s))),
 x=>x.toString(16).padStart(2,'0')).join('')
const now=()=>Math.floor(Date.now()/1000)
const pos=n=>Number.isSafeInteger(n)&&n>0&&n<8640000000000
const hex=(s,n=64)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s)
const keys=(obj,s)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).sort().join(' ')===s&&
 Object.keys(obj).length===s.split(' ').length&&s.split(' ').every(k=>Object.hasOwn(obj,k))
const need=(ok,kind='invalid')=>{if(!ok)throw Object.assign(Error('Cannot verify local read journal'),{kind})}
const max=128
export const readSlot=owner=>hash(domain+'/vault\n'+owner)
export async function readKey(material,salt){
 need(salt instanceof Uint8Array&&salt.length===16)
 return crypto.subtle.deriveKey({name:'PBKDF2',salt:new Uint8Array([...enc(domain+'\n'),...salt]),
  iterations:600000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
export const deadline=r=>Math.min(r.saved+3600,r.until)
const address=s=>typeof s==='string'&&s.length<=120&&/^al38:[a-z][a-z0-9-]{1,23}:[A-Za-z0-9_-]{43}:[A-Za-z0-9_-]{43}$/.test(s)
function checkRow(r){
 need(keys(r,'attempts id rev saved scope state tag until')&&hex(r.scope)&&hex(r.id,32)&&hex(r.tag)&&
  pos(r.saved)&&pos(r.rev)&&pos(r.until)&&r.until>r.saved&&['open','accepted','confirmed','other'].includes(r.state))
 need(Array.isArray(r.attempts)&&r.attempts.length>0&&r.attempts.length<=3)
 const digests=new Set()
 for(const a of r.attempts){
  need(keys(a,'at intent')&&hex(a.intent)&&!digests.has(a.intent)&&pos(a.at)&&
   a.at>=r.saved&&a.at<deadline(r))
  digests.add(a.intent)
 }
 return r
}
const same=(a,b)=>a&&b&&a.scope===b.scope&&a.rev===b.rev&&a.until===b.until&&a.id===b.id&&a.tag===b.tag&&
 a.attempts.length===b.attempts.length&&a.attempts.every((v,i)=>b.attempts[i].intent===v.intent)
const active=(r,t)=>r.saved<=t+10&&deadline(r)>t
// A retry replaces nothing. Even after a later attempt the earlier digest may
// win the race on the sending relay, so retain all attempts until expiry.
export function readJournal({src,key,slot,db,valid,clock=now}){
 need(address(src)&&hex(slot)&&key?.extractable===false&&key.algorithm?.name==='AES-GCM'&&
      key.algorithm.length===256&&db&&typeof valid==='function')
 const scope=dst=>{
  need(address(dst)&&dst!==src)
  return hash(JSON.stringify([domain,src,dst]))
 }
 const aad=enc(JSON.stringify([domain,slot,src]))
 async function decode(blob){
  if(blob===undefined)return []
  need(keys(blob,'box iv v')&&blob.v===1&&blob.iv instanceof Uint8Array&&blob.iv.length===12&&
       blob.box instanceof Uint8Array&&blob.box.length>=16&&blob.box.length<=96000)
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:blob.iv,additionalData:aad},key,blob.box)
  const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
  const rows=JSON.parse(text)
  need(JSON.stringify(rows)===text&&Array.isArray(rows)&&rows.length<=max)
  const seen=new Set()
  for(const r of rows){
   checkRow(r)
   need(!seen.has(r.id))
   seen.add(r.id)
  }
  return rows
 }
 async function encode(rows){
  if(!rows.length)return undefined
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const box=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},key,
    enc(JSON.stringify(rows))))
  need(box.length<=96000,'full')
  return {v:1,iv,box}
 }
 async function change(fn,ready,until=Infinity){
  const gate=()=>valid()&&ready()&&clock()<until
  for(let turn=0;turn<6;turn++){
   need(gate(),'closed')
   const prev=await db.read(slot),items=await decode(prev)
   const t=clock()
   need(pos(t)&&items.every(r=>r.saved<=t+10),'clock')
   const rows=items.filter(r=>active(r,t)),answer=fn(rows,t)
   need(gate(),'closed')
   if(JSON.stringify(rows)===JSON.stringify(items)&&rows.length===items.length&&answer.write!==true)
    return answer.value
   if(await db.swap(slot,prev,await encode(rows),gate)){
    need(gate(),'closed')
    return answer.value
   }
  }
  need(false,'busy')
 }
 const allowed=(g,t)=>need(g.mask===1&&pos(g.rev)&&pos(g.until)&&g.until>t,'closed')
 const matches=(r,s,g)=>r.scope===s&&r.rev===g.rev&&r.until===g.until
 async function list(dst,g){
  const s=await scope(dst)
  return change((rows,t)=>{
   allowed(g,t)
   const hit=rows.filter(r=>r.scope===s)
   need(hit.every(r=>r.rev<g.rev||matches(r,s,g)),'stale')
   return {value:hit.filter(r=>matches(r,s,g)).reverse()}
  },valid,g.until)
 }
 async function reserve(dst,g,{id,tag},{intent,at},ready,previous){
  const s=await scope(dst)
  need(typeof ready==='function'&&hex(id,32)&&hex(tag)&&hex(intent)&&pos(at))
  return change((rows,t)=>{
   allowed(g,t)
   need(at<=t&&t-at<10,'clock')
   const old=rows.find(r=>r.id===id)
   need(!rows.some(r=>r.scope===s&&(r.rev>g.rev||(r.rev===g.rev&&r.until!==g.until))),'stale')
   if(old)need(matches(old,s,g)&&old.tag===tag,'conflict')
   if(old&&!previous)return {value:{held:false,row:old}}
   if(previous){
    need(same(old,previous)&&old.state==='open'&&old.attempts.length<3&&
      at>=old.attempts.at(-1).at&&!old.attempts.some(a=>a.intent===intent),'stale')
    old.attempts.push({intent,at})
    return {write:true,value:{held:true,row:checkRow(old)}}
   }
   if(rows.length>=max){
    const first=rows.findIndex(r=>r.state!=='open')
    need(first>=0,'full')
    rows.splice(first,1)
   }
   const row=checkRow({scope:s,id,tag,rev:g.rev,until:g.until,saved:at,state:'open',attempts:[{intent,at}]})
   rows.push(row)
   return {write:true,value:{held:true,row}}
  },ready,Math.min(at+10,g.until))
 }
 async function mark(row,state,ready){
  need(['accepted','confirmed','other'].includes(state)&&typeof ready==='function')
  return change(rows=>{
   const r=rows.find(x=>x.id===row.id)
   need(same(r,row),'stale')
   if(r.state===state||state==='accepted'&&r.state!=='open')return {value:r}
   need(['open','accepted'].includes(r.state),'conflict')
   r.state=state
   return {write:true,value:r}
  },ready,deadline(row))
 }
 async function purge(dst,through){
  const s=await scope(dst)
  need(pos(through))
  return change(rows=>{
   for(let i=rows.length-1;i>=0;i--)if(rows[i].scope===s&&rows[i].rev<=through)rows.splice(i,1)
   return {value:true}
  },valid)
 }
 return {list,reserve,mark,purge}
}
