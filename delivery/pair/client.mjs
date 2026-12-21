// Browser client. No exported function signs arbitrary statements. Only a
// verified local selection and an authenticated viewer can enter this flow.
import {commitment,json,compact,bounds,need,shape,protocol,selection,combined,role,now,hash,
        verifyView,format,verifyArchive} from './check.mjs'
import {deliveryAccount,messageTag,fingerprint} from '../proof.mjs'

const enc=s=>new TextEncoder().encode(s)
const decode=v=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(v)
const random=n=>crypto.getRandomValues(new Uint8Array(n))
const id=()=>Array.from(random(16),n=>n.toString(16).padStart(2,'0')).join('')
const b64=v=>{
 let s=''
 for(let i=0;i<v.length;i+=4096)s+=String.fromCharCode(...v.subarray(i,i+4096))
 return btoa(s).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
}
function raw(text,n){
 need(typeof text==='string'&&text.length===Math.ceil(n*4/3))
 const bytes=Uint8Array.from(atob(text.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
 need(bytes.length===n&&b64(bytes)===text)
 return bytes
}
export const pairSlot=owner=>hash('state',owner)
export async function pairKey(material,salt){
 need(salt instanceof Uint8Array&&salt.length===16)
 return crypto.subtle.deriveKey({name:'PBKDF2',iterations:600000,hash:'SHA-256',
  salt:new Uint8Array([...enc(protocol+'/local\n'),...salt])},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
const maxState=350000
async function wrap(data,key,additionalData){
 const iv=random(12),bytes=enc(json(data))
 need(bytes.length<=maxState)
 try{
  const box=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData},key,bytes))
  return {v:1,iv,box}
 }finally{bytes.fill(0)}
}
async function unwrap(row,key,additionalData){
 if(row===undefined)return null
 const {v,iv,box}=shape(row,'v iv box')
 need(v===1&&iv instanceof Uint8Array&&iv.length===12&&box instanceof Uint8Array&&box.length<=maxState+16)
 const bytes=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData},key,box))
 try{return compact(decode(bytes),maxState)}finally{bytes.fill(0)}
}
// Same published, fixed length Proof Relay container. A separate inner
// version and context prevent confusing it with a closed CLI service.
const envelope='agentlink.proof-share.1'
const inner='agentlink.folio-selection.1'
function seal(a,pins,box){
 const ephemeral=box.keyPair(),nonce=random(24),padded=new Uint8Array(90112)
 const msg=enc(json({format:inner,src:a.src,dst:a.dst,slot:a.slot,files:a.files}))
 try{
  need(msg.length<=90108)
  new DataView(padded.buffer).setUint32(0,msg.length)
  padded.set(msg,4)
  const body=box(padded,nonce,raw(deliveryAccount(a.dst,pins).box,32),ephemeral.secretKey)
  const text=json({format:envelope,ephemeral:b64(ephemeral.publicKey),nonce:b64(nonce),body:b64(body)})
  need(text.length===bounds.packet)
  return text
 }finally{msg.fill(0);ephemeral.secretKey.fill(0);padded.fill(0)}
}
async function openParcel(text,me,a,pins,box){
 const e=shape(compact(text,bounds.packet),'format ephemeral nonce body')
 need(e.format===envelope)
 const secret=raw(me.box,32)
 let body
 try{
  body=box.open(raw(e.body,90128),raw(e.nonce,24),raw(e.ephemeral,32),secret)
  need(body&&body.length===90112)
  const n=new DataView(body.buffer,body.byteOffset,body.byteLength).getUint32(0)
  need(n>0&&n<=90108&&body.subarray(n+4).every(b=>b===0))
  const p=shape(compact(decode(body.subarray(4,n+4))),'format src dst slot files')
  need(p.format===inner&&p.src===a.dst&&p.dst===a.src&&p.slot===a.slot)
  return await selection(p.files,pins,a.dst,a.src)
 }finally{secret.fill(0);if(body)body.fill(0)}
}
async function dispatch(request,packet,signal){
 const body=json(packet)
 need(body.length<=bounds.wire&&!/[^\x20-\x7e]/.test(body))
 const abort=new AbortController(),cancel=()=>abort.abort()
 let stream
 const timer=setTimeout(cancel,35000)
 try{
  signal?.addEventListener('abort',cancel,{once:true})
  need(!signal?.aborted,'closed')
  const res=await request('/v1/web-parcel',{method:'POST',headers:{
   'Content-Type':'application/json','X-Agent-Link-Receipt':'folio-pair-1'},
   credentials:'omit',redirect:'error',mode:'same-origin',referrerPolicy:'no-referrer',
   cache:'no-store',body,signal:abort.signal})
  if(res.status!==200){
   await res.body?.cancel().catch(()=>{})
   need(false,({403:'refused',409:'conflict',410:'expired',429:'quota',400:'refused'})[res.status]||'transport')
  }
  need(!res.redirected&&res.headers.get('content-type')?.split(';')[0]==='application/json','untrusted')
  stream=res.body.getReader()
  const out=new Uint8Array(bounds.wire)
  let n=0
  for(;;){
   const {value,done}=await stream.read()
   if(done)break
   need(n+value.byteLength<=bounds.wire,'untrusted')
   out.set(value,n);n+=value.byteLength
  }
  return compact(decode(out.subarray(0,n)))
 }catch(err){
  if(err?.kind)throw err
  need(false,signal?.aborted?'closed':'transport')
 }finally{
  signal?.removeEventListener('abort',cancel)
  clearTimeout(timer)
  if(stream)await stream.cancel().catch(()=>{})
 }
}
const live=(grant,a)=>grant?.rev===a.revision+1&&grant.mask===0&&grant.until===0
const reportFor=a=>({approval:a.preview,slot:a.slot,files:a.files.length,local:a.home,peer:a.peer,
 fingerprint:a.report.accounts.find(x=>x.home===a.peer).fingerprint,
 revision:a.revision,cutAt:a.cut.receipt.p.at,signatures:a.report.signatures,
 messages:a.report.transfers.map(t=>({id:t.id,from:t.from,expires:t.expires})),digest:a.report.digest})
const checkKey=(k,algorithm,usage)=>need(k?.algorithm?.name===algorithm&&k.extractable===false&&k.usages.includes(usage))

export async function exchange({me,signer,pins,dst,key,owner,db,grant,valid,request=fetch,signal}){
 const src=me.addr,location=await pairSlot(owner)
 const additionalData=enc(json([protocol,location,src]))
 const {key:pub,name}=deliveryAccount(src,pins)
 const {box}=globalThis.nacl
 checkKey(signer,'Ed25519','sign')
 checkKey(key,'AES-GCM','encrypt')
 need(key.algorithm.length===256&&deliveryAccount(dst,pins).name!==name)
 const ready=()=>valid()&&!signal?.aborted
 const active=()=>need(ready(),'closed')
 const sign=async(kind,fields)=>{
  active()
  const p={...fields,src,id:id(),kind:'parcel.'+kind,key:pub}
  const bytes=enc('AgentLink/Mesh/3.8\n'+json(p,Object.keys(p).sort()))
  const sig=new Uint8Array(await crypto.subtle.sign('Ed25519',signer,bytes))
  active()
  return {p,sig:b64(sig)}
 }
 const assertClosed=async a=>{
  active()
  let g
  try{g=await grant()}catch{need(false,'transport')}
  active()
  need(live(g,a),'grant')
 }
 const load=async()=>{
  active()
  const row=await db.read(location)
  const data=await unwrap(row,key,additionalData)
  active()
  if(data)need(data.src===src&&data.v===1&&data.offer.p.src===src&&data.offer.p.dst===data.dst)
  return {row,data}
 }
 const save=async(s,data=s.data)=>{
  active()
  const next=data?await wrap(data,key,additionalData):undefined
  active()
  need(await db.swap(location,s.row,next,ready),'raced')
  active()
  s.row=next;s.data=data
 }
 async function preview(files){
  active()
  const a=await selection(files,pins,src,dst)
  active()
  return Object.freeze(reportFor(a))
 }
 async function prepare(files,consent){
  const s=await load()
  need(!s.data,'busy')
  const a=await selection(files,pins,src,dst)
  need(a.preview===consent,'consent')
  await assertClosed(a)
  const at=now()
  need(at>=a.observed,'clock')
  const parcel=seal(a,pins,box),file=await fingerprint(parcel)
  const offer=await sign('intent',{at,dst,slot:a.slot,role:role(a.home),revision:a.revision,file,
    until:at+bounds.seconds,binding:await commitment(a,file),cut:a.who})
  await save(s,{v:1,src,dst,offer,files:a.files,parcel,queryCount:0,phase:'prepared',
   until:offer.p.until,stopping:false,uploaded:false,peer:null,evidence:null})
  return view(s.data)
 }
 async function view(d){
  if(!d)return null
  if(d.dst!==dst)return {phase:'other',fingerprint:await fingerprint(d.dst),until:d.until,
   approval:await hash('discard',d.offer.p.id,d.src,d.dst),expired:now()>=d.until}
  const a=await selection(d.files,pins,src,dst)
  const details=reportFor(a)
  const base={...details,until:d.until,used:d.queryCount,uploaded:d.uploaded,canCheck:!!d.peer}
  if(d.evidence){
   const archive=json({format,[a.home]:d.files,[a.peer]:d.peer,...d.evidence})
   const result=await verifyArchive(archive,pins)
   need(result.scope===a.slot&&result.observer===a.home)
   return {...base,phase:'complete',archive,result}
  }
  return {...base,phase:d.until<=now()?'expired':d.stopping?'stopping':d.phase}
 }
 const status=async()=>view((await load()).data)
 async function remove(approval){
  const s=await load(),d=s.data
  need(d&&approval&&approval===(await view(d)).approval,'consent')
  await save(s,null)
 }
 async function advance(approval,stop=false,inspect=false){
  const s=await load(),d=s.data
  need(d&&d.dst===dst&&!d.evidence,'changed')
  const a=await selection(d.files,pins,src,dst)
  const {offer}=d
  need(approval===a.preview&&offer.p.slot===a.slot&&offer.p.file===await fingerprint(d.parcel)&&
    offer.p.binding===await commitment(a,offer.p.file),'consent')
  need(now()<d.until,'expired')
  if(stop&&!d.stopping){d.stopping=true;await save(s)}
  if(inspect)need(!stop&&d.stopping&&d.peer&&d.remote,'stopping')
  else need(stop===d.stopping,'stopping')
  let b=d.peer?await selection(d.peer,pins,dst,src):null
  let merged=b?await combined(a,b,pins):null
  let theirs=null
  async function act(action){
   const cancel=action==='stop'
   if(!cancel){
    need(d.queryCount<47,'quota')
    await assertClosed(a)
   }
   // Commit local budget before exposing any request, including a retry.
   d.queryCount++
   await save(s)
   const at=now()
   need(at<d.until,'expired')
   const refs={at,slot:a.slot,offer:await messageTag(offer),other:theirs?await messageTag(theirs):''}
   const match=action==='confirm'?await sign('accepted',{...refs,code:merged.code}):null
   const q=await sign('exchange',{...refs,action,receipt:match?await messageTag(match):''})
   const cmd={q,offer,parcel:action==='put'?d.parcel:null,match,cut:action==='join'||cancel?a.cut:null}
   const receipt=await dispatch(request,cmd,signal)
   active()
   const evidence={query:q,receipt}
   const result=await verifyView(evidence,pins,a,offer,b,merged?.code,now())
   if(cancel){
    need(result.phase==='stopped')
    await save(s,null)
    return result
   }
   if(theirs)need(json(result.theirs)===json(theirs),'changed')
   theirs=result.theirs
   if(d.remote)need(theirs&&d.remote===await messageTag(theirs),'changed')
   if(theirs)d.remote=await messageTag(theirs)
   d.until=Math.min(d.until,result.until)
   d.phase=result.phase
   if(['uploaded','available','accepted','complete'].includes(result.phase))d.uploaded=true
   if(action==='get'){
    const peer=await openParcel(result.body,me,a,pins,box)
    need(theirs.p.binding===await commitment(peer,theirs.p.file)&&theirs.p.cut===peer.who&&
     theirs.p.revision===peer.revision&&theirs.p.at>=peer.observed,'commitment')
    b=peer
    merged=await combined(a,b,pins)
    d.peer=b.files
    d.phase='checked'
   }
   if(d.phase==='complete'){
    need(merged&&b&&theirs.p.binding===await commitment(b,theirs.p.file))
    d.evidence=evidence
   }
   // Encrypted local write precedes acknowledgement. If the response to a
   // confirmation is lost, the next join can reconcile it without re-upload.
   await save(s)
   return result
  }
  if(stop)return act('stop')
  let result=await act('join')
  // Reconcile an already signed completion racing with stop. No automatic
  // resumption of put, get or confirm is permitted in this state.
  if(inspect)return view(d)
  if(result.phase==='ready')result=await act('put')
  if(result.phase==='available'){
   if(!merged)await act('get')
   await act('confirm')
  }
  active()
  return view(d)
 }
 return Object.freeze({preview,prepare,status,advance:(approval,stop=false)=>advance(approval,stop),
  reconcile:approval=>advance(approval,false,true),remove})
}
