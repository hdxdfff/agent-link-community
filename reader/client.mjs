import {schema,context,profile,must,shape,tag,targets,code,compare,input} from './schema.mjs'
import {b64,raw,utc,hash,utf,wire,ref,proof,principal,proposal,decision,issued,checkedPage,fresh,signed} from './validation.mjs'
const sub=globalThis.crypto.subtle
const publicRaw=async k=>b64(await sub.exportKey('raw',k.publicKey))
const boxPair=()=>sub.generateKey('X25519',false,['deriveBits'])
async function key(own,peer,p,usage){
 const pub=await sub.importKey('raw',raw(peer),'X25519',false,[])
 const shared=new Uint8Array(await sub.deriveBits({name:'X25519',public:pub},own,256))
 try{
  const material=await sub.importKey('raw',shared,'HKDF',false,['deriveKey'])
  const params={name:'HKDF',salt:utf(p.offer),hash:'SHA-256',info:context(p)}
  return await sub.deriveKey(params,material,{name:'AES-GCM',length:256},false,[usage])
 }finally{shared.fill(0)}
}
async function seal(priv,peer,p,selected){
 const k=await key(priv,peer,p,'encrypt')
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const text=utf(JSON.stringify(selected.map(({id,value})=>({id,value}))))
 must(text.length<=35000)
 try{
  const body=await sub.encrypt({name:'AES-GCM',iv,additionalData:context(p)},k,text)
  return b64(new Uint8Array([...iv,...new Uint8Array(body)]))
 }finally{text.fill(0)}
}
async function open(priv,p,body,items){
 const k=await key(priv,p.box,p,'decrypt'),data=raw(body,0)
 const clear=new Uint8Array(await sub.decrypt({name:'AES-GCM',iv:data.slice(0,12),additionalData:context(p)},k,data.slice(12)))
 try{
  const rows=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(clear))
  must(Array.isArray(rows)&&rows.length===items.length)
  return items.map((item,i)=>{
   const row=rows[i]
   shape(row,'id value')
   must(item.id===row.id&&typeof row.value==='string'&&utf(row.value).length<=4000)
   return Object.freeze({...item,value:row.value,readOnly:true})
  })
 }finally{clear.fill(0)}
}
function request(transport,homeKey){
 raw(homeKey)
 return async(q,body)=>{
  schema(q.p)
  const parts=body===undefined?{q}:{q,body}
  const r=await transport('/v1/reader',{method:'POST',headers:{'content-type':'application/json'},cache:'no-store',credentials:'omit',redirect:'error',body:JSON.stringify(parts),signal:AbortSignal.timeout(14000)})
  must(r.ok,r.status)
  const text=await r.text()
  must(text.length<210000,502)
  return proof(JSON.parse(text),homeKey,q)
 }
}
const scope=s=>{
 must(s.enabled===1&&s.through>utc()&&s.other>0,403)
 return {rev:s.rev,marker:s.marker}
}
// Full identity on the original device. A new lookup and a deliberate selection
// are required for each grant. Content is fetched via verified 4.4 history only.
export function controller({address,peer,pins,history,sign,transport}){
 const a=principal(address,pins),b=principal(peer,pins)
 must(a.h!==b.h)
 const send=request(transport,a.node)
 const cmd=(kind,data)=>sign(kind,{src:address,dst:peer,id:fresh(),at:utc(),...data})
 const reviewed=new WeakMap()
 async function lookup(s,label){
  const pair=input(label)
  const q=cmd('reader.lookup',{...scope(s),code:pair}),d=await send(q)
  shape(d,'invitation')
  const invitation=d.invitation
  const offer=await proposal(invitation,a.h,pair)
  const page=await history.page(s)
  must(page.marker===s.marker&&page.until>utc()&&invitation.p.until>utc(),410)
  const result=Object.freeze({code:pair,until:invitation.p.until,limit:Math.min(page.until,s.through),items:Object.freeze([...page.items])})
  reviewed.set(result,{offer,invitation,state:{...s},used:false})
  return result
 }
 async function share(review,selection,seconds=profile.seconds){
  const v=reviewed.get(review)
  must(v&&!v.used,409)
  const {offer,state,invitation}=v
  must(Array.isArray(selection)&&selection.length>0&&selection.length<=profile.maxItems&&new Set(selection).size===selection.length)
  must(Number.isSafeInteger(seconds)&&seconds>0&&seconds<=profile.seconds)
  const selected=review.items.filter(x=>selection.includes(x.id))
  must(selected.length===selection.length&&selected.every(x=>x.archived&&x.acked&&typeof x.value==='string'),403)
  const ids=targets(selected.map(x=>x.id).join(','))
  must(invitation.p.until>utc(),410)
  v.used=true
  const keys=await boxPair(),box=await publicRaw(keys)
  const at=utc(),until=Math.min(review.limit,at+seconds)
  must(until>at&&at<invitation.p.until,410)
  const fields={src:address,dst:peer,id:fresh(),at,until,...scope(state),other:state.other,offer,box,targets:ids.join(',')}
  const body=await seal(keys.privateKey,invitation.p.box,fields,selected)
  const q=await cmd('reader.give',{...fields,digest:await hash(utf(body))})
  await decision(q,invitation,pins)
  const d=await send(q,body)
  const binding=await issued(d,q,pins)
  return Object.freeze({code:review.code,offer,binding,match:compare(binding),until,count:ids.length})
 }
 async function list(s){
  const rows=await send(cmd('reader.list',scope(s)))
  must(Array.isArray(rows)&&rows.length<=profile.maxScreens)
  for(const row of rows){
   shape(row,'code offer binding opened until count')
   must(code(row.offer)===row.code&&tag(row.binding)&&[0,1].includes(row.opened))
   must(Number.isSafeInteger(row.count)&&row.count>0&&row.count<=profile.maxItems)
   must(Number.isSafeInteger(row.until)&&row.until<=s.through&&row.until>utc())
   row.match=compare(row.binding)
   Object.freeze(row)
  }
  return rows
 }
 async function close({offer,binding}){
  const d=await send(cmd('reader.close',{offer,grant:binding}))
  shape(d,'offer closed')
  must(d.offer===offer&&d.closed===1)
  return true
 }
 return {lookup,share,list,close}
}
// A screen keeps only two temporary, non-extractable Web Crypto private keys.
// No generic signer is exposed, no credential is persisted and no HTML is parsed.
export async function screen({home,pins,transport}){
 must(Object.hasOwn(pins,home))
 const node=pins[home].key,send=request(transport,node)
 const [signer,box]=await Promise.all([sub.generateKey('Ed25519',false,['sign','verify']),boxPair()])
 const key=await publicRaw(signer)
 async function stamp(kind,data){
  const p=schema({kind,key,...data})
  return {p,sig:b64(await sub.sign('Ed25519',signer.privateKey,wire(p)))}
 }
 const at=utc(),expires=at+profile.offerSeconds
 const invitation=await stamp('reader.offer',{home,id:fresh(),at,until:expires,box:await publicRaw(box)})
 const offer=await ref(invitation),label=code(offer)
 const result=await send(invitation)
 shape(result,'offer until')
 must(result.offer===offer&&result.until===expires&&expires>utc())
 let grant,binding='',closed=false,consent=false,version=0
 const cmd=kind=>stamp(kind,{home,id:fresh(),at:utc(),offer,...(['reader.view','reader.renew'].includes(kind)?{grant:binding}:{})})
 const active=()=>must(!closed&&(!grant||grant.p.until>utc()),410)
 async function wait(){
  active()
  const data=await send(await cmd('reader.wait'))
  shape(data,'grant')
  if(data.grant===null){must(!grant&&expires>utc(),410);return null}
  const {p}=await decision(data.grant,invitation,pins)
  const check=await ref(data.grant)
  active()
  must(!binding||binding===check,409)
  grant=data.grant;binding=check
  return Object.freeze({match:compare(binding),count:targets(p.targets).length,until:p.until,src:p.src,dst:p.dst})
 }
 async function view(match){
  active()
  must(grant&&typeof match==='string'&&match===compare(binding),403)
  const n=++version
  const q=await cmd('reader.view'),d=await send(q)
  const items=await checkedPage(d,q,grant,pins)
  const rows=await open(box.privateKey,grant.p,d.body,items)
  active()
  must(n===version&&d.until>utc(),410)
  consent=true
  return {items:rows,until:d.until,expires:grant.p.until}
 }
 async function renew(){
  active()
  must(consent,403)
  const n=++version
  const q=await cmd('reader.renew'),d=await send(q)
  await checkedPage(d,q,grant,pins)
  active()
  must(n===version&&d.until>utc(),410)
  return d.until
 }
 async function subscribe(challenge){
  active()
  const p=await signed(challenge,node,'challenge','challenge at')
  must(Math.abs(p.at-utc())<50,403)
  return stamp('reader.subscribe',{at:utc(),challenge:p.challenge,offer})
 }
 function discard(){closed=true;consent=false;version++}
 async function close(){
  discard()
  const d=await send(await cmd('reader.stop'))
  shape(d,'offer closed')
  must(d.offer===offer&&d.closed===1)
  return true
 }
 return Object.freeze({code:label,expires,wait,view,renew,subscribe,close,discard})
}
