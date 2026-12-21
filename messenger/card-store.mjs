// Private pins are separate from relay-issued grants and the public alias directory.
import {introductionSession,introductionShelf} from './introductions.mjs'
import {cardFingerprint,checkPair,confirmCard} from './card.mjs'
const domain='AgentLink/LocalContacts/1'
const time=()=>Math.floor(Date.now()/1000)
const enc=s=>new TextEncoder().encode(s)
const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc(value))),
 x=>x.toString(16).padStart(2,'0')).join('')
const need=(ok,kind='invalid')=>{if(!ok)throw Object.assign(Error('Could not verify local contacts'),{kind})}
const hex=s=>typeof s==='string'&&s.length===64&&/^[a-f0-9]+$/.test(s)
const pos=n=>Number.isSafeInteger(n)&&n>0
const keys=(obj,s)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===s.split(' ').length&&Object.keys(obj).sort().join(' ')===s
const limit=256
const reserved=new Set(['admin','beacon','support','system','official','constructor','prototype','link','summit','agentlink','agent-link','me','自己','官方','管理员'])
const checkLabel=value=>need(typeof value==='string'&&value.length<=24&&
 /^[a-z\u4e00-\u9fff]/.test(value)&&!(/[^a-z0-9_\u4e00-\u9fff-]/.test(value))&&!reserved.has(value),'label')
const binding=(src,what,value)=>digest(JSON.stringify([domain,src,what,value]))
export async function contactKey(material,salt){
 need(salt instanceof Uint8Array&&salt.length===16)
 return crypto.subtle.deriveKey({name:'PBKDF2',salt:new Uint8Array([...enc(domain+'\n'),...salt]),
  iterations:600000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
export const contactSlot=owner=>digest(domain+'/vault\n'+owner)
export function localContacts({src,key,slot,db,valid}){
 need(typeof src==='string'&&src.length<=100&&hex(slot)&&key?.extractable===false&&
  key.algorithm?.name==='AES-GCM'&&key.algorithm.length===256&&db&&typeof valid==='function')
 const aad=enc(JSON.stringify([domain,slot,src]))
 const gate=()=>need(valid(),'closed')
 const bound=async(label,peer)=>({name:await binding(src,'label',label),target:await binding(src,'peer',peer)})
 const summary=v=>Object.freeze({label:v.label,address:v.address,fingerprint:v.fingerprint,saved:v.saved,tag:v.tag})
 async function unpack(blob){
  if(blob===undefined)return {rows:[],uses:[]}
  need(keys(blob,'box iv v')&&blob.v===1&&blob.iv instanceof Uint8Array&&blob.iv.length===12&&
       blob.box instanceof Uint8Array&&blob.box.length>=16&&blob.box.length<=235000)
  const binary=await crypto.subtle.decrypt({name:'AES-GCM',iv:blob.iv,additionalData:aad},key,blob.box)
  const text=new TextDecoder('utf-8',{fatal:true}).decode(binary)
  const parsed=JSON.parse(text)
  need(JSON.stringify(parsed)===text&&keys(parsed,'rows uses'))
  const {rows,uses}=parsed
  need(Array.isArray(rows)&&rows.length<=limit&&Array.isArray(uses)&&uses.length<=2*limit)
  const names=new Set(),targets=new Set(),used=new Set()
  for(const r of rows){
   need(keys(r,'name pin target')&&hex(r.name)&&hex(r.target)&&!names.has(r.name)&&!targets.has(r.target))
   names.add(r.name);targets.add(r.target)
   if(r.pin===null)continue
   const p=r.pin
   need(keys(p,'address fingerprint label saved tag')&&hex(p.tag)&&pos(p.saved))
   checkLabel(p.label)
   checkPair(src,p.address)
   const b=await bound(p.label,p.address)
   need(b.name===r.name&&b.target===r.target&&p.fingerprint===await cardFingerprint(p.address))
  }
  for(const u of uses){
   need(keys(u,'tag until')&&hex(u.tag)&&pos(u.until)&&!used.has(u.tag))
   used.add(u.tag)
  }
  return parsed
 }
 async function pack(data){
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const box=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},key,
   enc(JSON.stringify(data))))
  need(box.length<=235000,'full')
  return {v:1,iv,box}
 }
 async function snapshot(){
  gate()
  const old=await db.read(slot),data=await unpack(old)
  gate()
  return {old,data}
 }
 async function edit(fn,ready,until=Infinity,retire){
  const ok=()=>valid()&&ready()&&time()<until
  for(let i=0;i<5;i++){
   need(ok(),'closed')
   const {old,data}=await snapshot()
   data.uses=data.uses.filter(u=>u.until>time())
   const answer=fn(data)
   const next=await pack(data)
   need(ok(),'closed')
   if(retire&&db.swapPair){
    if(await shelf.retire(retire,{slot,old,next},ok))return answer
   }else if(await db.swap(slot,old,next,ok))return answer
  }
  need(false,'busy')
 }
 async function get(label){
  checkLabel(label)
  const item=(await snapshot()).data.rows.find(r=>r.pin?.label===label)
  need(item?.pin,'missing')
  return summary(item.pin)
 }
 const shelf=introductionShelf({src,key,slot,db,valid})
 // Check availability again against the actual ciphertext at commit. A
 // retired binding can never be revived by an old bilateral transcript.
 async function unbound(label,address,offerId){
  checkLabel(label)
  const {old,data}=await snapshot()
  const name=await binding(src,'label',label)
  let target
  if(address){
   checkPair(src,address)
   target=await binding(src,'peer',address)
  }
  need(!data.rows.some(r=>r.name===name||r.target===target),'bound')
  need(data.rows.length<limit,'full')
  if(offerId===undefined)return
  const tag=await binding(src,'introduction',[address,offerId])
  const pin={label,address,fingerprint:await cardFingerprint(address),saved:time(),tag}
  data.rows.push({name,target,pin})
  return {change:{slot,old,next:await pack(data)},pin:summary(pin)}
 }
 return {
  introductions({pins,signer,transport}){
   return introductionSession({src,pins,signer,transport,shelf,unbound,get,valid})
  },
  get,
  async list(){
   const {rows}= (await snapshot()).data
   return rows.filter(r=>r.pin).map(r=>summary(r.pin)).sort((a,b)=>a.label.localeCompare(b.label))
  },
  async add(label,text,expectedFingerprint,ready=()=>true){
   checkLabel(label)
   const c=await confirmCard(src,text,expectedFingerprint)
   const {name,target}=await bound(label,c.address)
   const tag=await binding(src,'use',[c.address,c.id])
   return edit(({rows,uses})=>{
    need(time()>=c.issued-60&&time()<c.expires,'expired')
    need(!uses.some(u=>u.tag===tag),'used')
    const match=rows.find(r=>r.name===name||r.target===target)
    need(!match||(match.name===name&&match.target===target&&match.pin===null),'bound')
    need((match||rows.length<limit)&&uses.length<2*limit,'full')
    const pin={label,address:c.address,fingerprint:c.fingerprint,saved:time(),tag}
    if(match)match.pin=pin
    else rows.push({name,target,pin})
    uses.push({tag,until:c.expires})
    return summary(pin)
   },ready,c.expires)
  },
  async forget(label,expectedFingerprint,readGrant,ready=()=>true){
   const pin=await get(label)
   need(pin.fingerprint===expectedFingerprint,'fingerprint')
   gate();need(ready(),'closed')
   const g=await readGrant(pin.address)
   need(Number.isSafeInteger(g?.mask)&&g.mask>=0&&g.mask<=15&&Number.isSafeInteger(g.rev)&&g.rev>=0&&
    Number.isSafeInteger(g.until)&&g.until>=0&&(g.mask===0||g.until<=time()),'active')
   return edit(({rows})=>{
    const row=rows.find(r=>r.pin?.label===label)
    need(row?.pin&&row.pin.tag===pin.tag&&row.pin.address===pin.address,'changed')
    row.pin=null
    return true
   },ready,Infinity,pin.tag)
  }
 }
}
