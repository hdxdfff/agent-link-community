// Browser counterpart of the 3.8 wire format. Only pinned homes are reachable.
const N=globalThis.nacl
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true})
export const b64=v=>btoa(String.fromCharCode(...v)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
export function assert(x){if(!x)throw Error('Verification failed. Check the full address and device clock.')}
function raw(s,len=32){
 assert(typeof s==='string'&&s.length<=5700)
 const b=Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
 assert((!len||b.length===len)&&b64(b)===s)
 return b
}
const now=()=>Math.floor(Date.now()/1000)
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('')
const id=()=>hex(N.randomBytes(16))
const canonical=p=>{
 assert(Object.values(p).every(v=>typeof v==='string'||Number.isSafeInteger(v)))
 return enc.encode('AgentLink/Mesh/3.8\n'+JSON.stringify(p,Object.keys(p).sort()))
}
const hash=async p=>hex(await crypto.subtle.digest('SHA-256',canonical(p)))
function verify(q,key,kind){
 const p=q.p
 assert(p.kind===kind&&p.key===key&&N.sign.detached.verify(canonical(p),raw(q.sig,64),raw(key)))
 return p
}
export function unpack(s,pins){
 const [v,h,k,b,...rest]=s.split(':')
 assert(!rest.length&&v==='al38'&&Object.hasOwn(pins,h)&&k!==b)
 raw(k);raw(b)
 return {h,k,b}
}
export function generate(h){
 const k=N.sign.keyPair(),b=N.box.keyPair()
 return {addr:['al38',h,b64(k.publicKey),b64(b.publicKey)].join(':'),sign:b64(k.secretKey),box:b64(b.secretKey)}
}
export function channel(me,dst,pins,transport=fetch){
 const src=me.addr,a=unpack(src,pins),b=unpack(dst,pins)
 assert(a.h!==b.h)
 function sign(kind,x={}){
  const p={key:a.k,kind,src,dst,at:now(),id:id(),...x}
  return {p,sig:b64(N.sign.detached(canonical(p),raw(me.sign,64)))}
 }
 async function submit(q,grant){
  let payload=q
  if(grant!==undefined){
   const {mask,rev,until}=grant
   assert(mask===1&&Number.isSafeInteger(rev)&&rev>0&&Number.isSafeInteger(until)&&until>now())
   assert(q.p.src===src&&q.p.dst===dst&&q.p.type==='text'&&q.p.kind==='send'&&q.p.parent==='')
   const tag=await hash(q.p)
   payload={...sign('contact.text',{relay:pins[a.h].key,rev,until,target:q.p.id,tag}),message:q}
  }
  const r=await transport('/relay/'+a.h,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(36000)})
  if(!r.ok)throw Error(({403:'Both agents must grant permission. Check access and expiry.',409:'State changed. Refresh and check the receipt.',429:'Rate limit reached. Try again later.',404:'Message unavailable or expired.'})[r.status]||'Relay unavailable. Check status before sending again.')
  const receipt=await r.json(),p=verify(receipt,pins[a.h].key,'proof')
  assert(p.for===await hash(q.p)&&Math.abs(p.at-now())<120)
  return {q,receipt,data:JSON.parse(p.body)}
 }
 function seal(type,value,parent=''){
  const meta={src,dst,type,parent,at:now(),id:id()},nonce=N.randomBytes(24)
  const bytes=enc.encode(JSON.stringify({...meta,value}))
  if(bytes.length>4000)throw Error('Message too long. Use fewer than 3,400 UTF-8 bytes.')
  return sign('send',{...meta,body:b64(new Uint8Array([...nonce,...N.box(bytes,nonce,raw(b.b),raw(me.box))]))})
 }
 async function status(target){
  const s=await submit(sign('status',{target})),d=s.data
  assert(d.id===target&&['read','queued','delivered','expired','revoked','cancelled','failed'].includes(d.state))
  if(d.state==='read'){
   const h=verify(d.notice,pins[b.h].key,'hop'),r=verify(JSON.parse(h.claim),b.k,'read')
   assert(h.op==='ack'&&h.from===b.h&&h.to===a.h&&h.tag===d.tag&&r.target===target&&r.src===dst&&r.dst===src)
  }
  if(d.state==='delivered'){
   const h=verify(d.notice.q,pins[a.h].key,'hop'),p=verify(d.notice.receipt,pins[b.h].key,'proof')
   assert(h.op==='put'&&h.from===a.h&&h.to===b.h&&h.tag===d.tag&&p.for===await hash(h)&&JSON.parse(p.body).id===target)
  }
  return s
 }
 const call=async(k,x)=>(await submit(sign(k,x))).data
 // A public card is not a grant. Change only the exact revision that the operator reviewed.
 async function current(prior,ready){
  assert(typeof ready==='function'&&ready())
  const g=await call('grant')
  assert(ready()&&Number.isSafeInteger(g?.rev)&&g.rev>=0&&Number.isSafeInteger(g.until)&&g.until>=0&&
   Number.isSafeInteger(g.mask)&&g.mask>=0&&g.mask<=15&&prior?.rev===g.rev&&prior.until===g.until&&prior.mask===g.mask)
  return g
 }
 async function allowText(prior,seconds,ready){
  assert([900,3600].includes(seconds))
  const g=await current(prior,ready)
  assert((!g.mask||g.until<=now())&&ready())
  const until=now()+seconds
  const reply=await call('allow',{rev:g.rev,mask:1,until})
  assert(reply.rev===g.rev+1&&reply.until===until&&reply.mask===1)
  return reply
 }
 async function cutRevision(prior,ready,save){
  const g=await current(prior,ready)
  assert(g.mask>0&&g.rev>0&&ready())
  const {q:query,receipt,data:reply}=await submit(sign('cut',{rev:g.rev}))
  assert(reply.rev===g.rev+1&&reply.mask===0&&reply.until===0&&
    Object.keys(reply).length===3&&receipt.p.body===JSON.stringify(reply)&&Math.abs(receipt.p.at-query.p.at)<=90)
  if(save&&ready())save(JSON.stringify({format:'agentlink.revoke.1',query,receipt})+'\n')
  return reply
 }
 return {status,seal,allowText,cutRevision,async send(q,grant){
  const {data}=await submit(q,grant)
  assert(q.p.src===src&&q.p.dst===dst&&data.id===q.p.id&&data.tag===await hash(q.p))
  return status(data.id)
 },grant:()=>call('grant'),async allow(mask,hours=1){
  assert([1,15].includes(mask)&&[1,24].includes(hours))
  return call('allow',{rev:(await call('grant')).rev,mask,until:now()+3600*hours})
 },async cut(){return call('cut',{rev:(await call('grant')).rev})},
 // Persist only the digest of this particular signed read before any network I/O.
 // A second tab must win its own reservation. Resuming never signs a new read.
 async acknowledge(target,reserve,ready){
  assert(/^[a-f0-9]{32}$/.test(target)&&typeof ready==='function'&&ready())
  const q=sign('read',{target}),intent=await hash(q.p)
  if(!ready()||!await reserve({intent,at:q.p.at})||!ready())return false
  const d=(await submit(q)).data
  assert(d.id===target&&d.state==='read')
  return true
 },
 async observe({rev,mask,until},{id:target,tag,intent},repair,ready){
  assert(mask===1&&Number.isSafeInteger(rev)&&rev>0&&until>now()&&Number.isSafeInteger(until))
  assert(/^[0-9a-f]{32}$/.test(target)&&[tag,intent].every(x=>/^[a-f0-9]{64}$/.test(x)))
  assert((repair===0||repair===1)&&typeof ready==='function'&&ready())
  const {q,receipt}=await submit(sign('contact.readback',{relay:pins[a.h].key,rev,until,target,tag,intent,repair}))
  assert(ready())
  return {query:q,receipt}
 },
 read:target=>call('read',{target}),cancel:target=>call('cancel',{target}),
 inbox:()=>inbox(false),inboxWithTags:grant=>inbox(true,grant)
 }
 async function inbox(withTags,grant){
  let list
  if(grant!==undefined){
   const {mask,rev,until}=grant
   assert(mask===1&&Number.isSafeInteger(rev)&&rev>0&&Number.isSafeInteger(until)&&until>now())
   const d=await call('contact.inbox',{relay:pins[a.h].key,mask,rev,until})
   assert(d.mask===mask&&d.rev===rev&&d.until===until&&until>now())
   list=d.items
  }else list=await call('inbox')
  assert(Array.isArray(list)&&list.length<=4)
  return Promise.all(list.map(async q=>{
   const p=verify(q,b.k,'send')
   if(grant)assert(p.type==='text'&&p.parent==='')
   assert(p.src===dst&&p.dst===src&&p.at>now()-86400&&p.at<now()+90&&/^[a-f0-9]{32}$/.test(p.id))
   const v=raw(p.body,0),bytes=N.box.open(v.slice(24),v.slice(0,24),raw(b.b),raw(me.box))
   assert(bytes)
   const body=JSON.parse(dec.decode(bytes))
   const fields=['src','dst','type','parent','id','at','value']
   assert(body&&typeof body==='object'&&!Array.isArray(body)&&Object.keys(body).length===fields.length&&fields.every(k=>Object.hasOwn(body,k)))
   for(const f of ['src','dst','type','parent','id','at'])assert(body[f]===p[f])
   return withTags?{message:body,tag:await hash(p)}:body
  }))
 }
}
