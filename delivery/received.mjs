// Browser + Node. Authenticate a *new observation* of a pre-existing text
// receipt. This proves neither human attention nor model execution.
const enc=new TextEncoder()
const need=x=>{if(!x)throw Error('Unable to verify the first signed read')}
const time=v=>Number.isSafeInteger(v)&&v>0&&v<8640000000000
const id=v=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v)
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)
function shape(obj,s){
 const fields=s.split(' ')
 need(obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===fields.length&&
      fields.every(k=>Object.hasOwn(obj,k)))
 return obj
}
function body(s,max,fields){
 need(typeof s==='string'&&s.length<=max)
 const d=JSON.parse(s)
 need(JSON.stringify(d)===s)
 return shape(d,fields)
}
function bytes(s,n){
 need(typeof s==='string'&&s.length===Math.ceil(n*8/6))
 const b=atob(s.replaceAll('-','+').replaceAll('_','/'))
 need(b.length===n&&btoa(b).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')===s)
 return Uint8Array.from(b,c=>c.charCodeAt(0))
}
function party(addr,pins){
 need(typeof addr==='string'&&addr.length<=120)
 const [v,h,k,b,...more]=addr.split(':')
 need(v==='al38'&&!more.length&&/^[a-z][a-z0-9-]{1,23}$/.test(h)&&Object.hasOwn(pins,h))
 const relay=pins[h].key
 for(const s of [k,b,relay])bytes(s,32)
 need(k!==b)
 return {h,k,b,relay}
}
async function witness(obj,key,kind,fields,nacl){
 const {p,sig}=shape(obj,'p sig')
 shape(p,'key kind '+fields)
 need(p.key===key&&p.kind===kind&&time(p.at))
 need(Object.values(p).every(x=>typeof x==='string'||Number.isSafeInteger(x)))
 const v=enc.encode('AgentLink/Mesh/3.8\n'+JSON.stringify(p,Object.keys(p).sort()))
 // Offline readers use the platform verifier. Installed clients can keep
 // their existing, explicitly supplied verifier. Never retry a rejected sig.
 if(nacl===undefined){
  const pub=await crypto.subtle.importKey('raw',bytes(key,32),'Ed25519',false,['verify'])
  need(await crypto.subtle.verify('Ed25519',pub,bytes(sig,64),v))
 }else need(nacl.sign.detached.verify(v,bytes(sig,64),bytes(key,32)))
 const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',v))
 return Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('')
}

// expected must originate from the caller's live session and encrypted journal,
// never from the reply. "repair" requires a separate non-mutating confirmation
// before an export is possible. Only authenticated compact bytes leave this API.
export async function verifyReadback(record,{pins,nacl,expected}){
 const file=JSON.stringify(record)+'\n'
 need(enc.encode(file).length<=6400)
 const {query:q,receipt:r}=shape(JSON.parse(file),'query receipt')
 const {src,dst,id:target,tag,intent,rev,until,repair,now}=expected
 const a=party(src,pins),b=party(dst,pins)
 need(a.h!==b.h&&a.k!==b.k&&a.b!==b.b&&a.relay!==b.relay)
 need(time(now)&&time(rev)&&time(until)&&now<until&&id(target)&&digest(tag)&&digest(intent))
 need(repair===0||repair===1)
 const check=(obj,key,k,f)=>witness(obj,key,k,f,nacl)
 const hash=await check(q,a.k,'contact.readback','src dst id at relay rev until target tag intent repair')
 const p=q.p
 need(id(p.id)&&p.id!==target&&p.src===src&&p.dst===dst&&p.relay===a.relay&&p.rev===rev&&
      p.until===until&&p.target===target&&p.tag===tag&&p.intent===intent&&p.repair===repair)
 await check(r,a.relay,'proof','for body at')
 need(r.p.for===hash)
 const {hop,witness:other,recorded}=body(r.p.body,3900,'hop witness recorded')
 const hopHash=await check(hop,a.relay,'hop','op from to at nonce tag version claim')
 const h=hop.p
 need(h.op==='readback'&&h.from===a.h&&h.to===b.h&&h.tag===hash&&h.version===rev&&
      id(h.nonce)&&h.claim===''&&h.at<=r.p.at)
 await check(other,b.relay,'proof','for body at')
 need(other.p.for===hopHash)
 const d=body(other.p.body,420,'target tag match expires')
 need(d.target===target&&d.tag===tag&&time(d.expires)&&d.expires<=until&&now<d.expires)
 need(['confirmed','pending','different'].includes(d.match)&&(recorded===0||recorded===1))
 need(!(recorded&&d.match==='pending')&&!(repair&&!recorded&&d.match==='confirmed'))
 const times=[p.at,h.at,other.p.at,r.p.at,now]
 need(Math.max(...times)<d.expires&&Math.max(...times)-Math.min(...times)<60)
 const confirmed=d.match==='confirmed'&&recorded===1&&repair===0
 return Object.freeze({id:target,tag,intent,match:d.match,recorded:!!recorded,from:b.h,to:a.h,
  checkedAt:r.p.at,expires:d.expires,signatures:4,executionConfirmed:false,file:confirmed?file:null})
}
