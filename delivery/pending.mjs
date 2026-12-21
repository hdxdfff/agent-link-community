// Recovery can answer "which ID should I ask about?" It cannot reproduce a send.
const domain='AgentLink/Pending/1'
const write=s=>new TextEncoder().encode(s)
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('')
const hash=async data=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',write(data))))
const rnd=()=>hex(crypto.getRandomValues(new Uint8Array(16)))
const time=()=>Math.floor(Date.now()/1000)
const isId=s=>typeof s==='string'&&/^[0-9a-f]{32}$/.test(s)
const digest=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)
const positive=n=>Number.isSafeInteger(n)&&n>0
const exact=(v,names)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===names.length&&names.every(k=>Object.hasOwn(v,k))
const need=(ok,kind='invalid')=>{if(!ok)throw Object.assign(Error('Cannot verify local delivery state'),{kind})}
const limit=16
const fields=['scope','token','op','id','tag','at','saved','rev','until']
function validate(r){
 need(exact(r,fields)&&digest(r.scope)&&isId(r.token)&&isId(r.id)&&digest(r.tag))
 need(['send','cancel'].includes(r.op)&&positive(r.rev)&&positive(r.until)&&positive(r.saved)&&positive(r.at))
 need(r.at<=r.saved+90&&r.saved<r.until&&r.at<=r.until+90)
 return r
}
export function expires(r){
 return Math.min(r.saved+3600,r.until)
}
const allowed=(r,g,t)=>r.rev===g?.rev&&r.until===g.until&&(g.mask&1)===1&&r.saved<=t+90&&expires(r)>t
export async function pendingKey(passwordKey,salt){
 need(salt instanceof Uint8Array&&salt.length===16)
 // Separate KDF domain from the encrypted identity, even for the same passphrase.
 return crypto.subtle.deriveKey({name:'PBKDF2',salt:new Uint8Array([...write(domain+'\n'),...salt]),
  iterations:600000,hash:'SHA-256'},passwordKey,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
export const ownerSlot=file=>hash(domain+'/vault\n'+file)
export const conversation=(src,dst)=>hash(JSON.stringify([domain,src,dst]))
export function pendingJournal({key,owner,src,db,clock=time,valid=()=>true}){
 need(key&&key.extractable===false&&key.algorithm?.name==='AES-GCM'&&key.algorithm.length===256&&digest(owner)&&typeof src==='string'&&src)
 const aad=write(JSON.stringify([domain,owner,src]))
 async function unwrap(row){
  if(row===undefined)return []
  need(exact(row,['v','iv','box'])&&row.v===1&&row.iv instanceof Uint8Array&&row.iv.length===12&&
   row.box instanceof Uint8Array&&row.box.length>=16&&row.box.length<=8192)
  const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:row.iv,additionalData:aad},key,row.box)
  const data=new TextDecoder('utf-8',{fatal:true}).decode(raw)
  const entries=JSON.parse(data)
  need(JSON.stringify(entries)===data&&Array.isArray(entries)&&entries.length<=limit)
  entries.forEach(validate)
  need(new Set(entries.map(r=>r.scope)).size===entries.length&&new Set(entries.map(r=>r.token)).size===entries.length)
  return entries
 }
 async function wrap(items){
  if(!items.length)return undefined
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const bytes=write(JSON.stringify(items))
  need(bytes.length<=8176)
  const box=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},key,bytes))
  return {v:1,iv,box}
 }
 // The IndexedDB transaction only compares and replaces ciphertext. Never await WebCrypto inside it.
 async function edit(fn,ready=valid){
  for(let n=0;n<6;n++){
   need(valid()&&ready(),'closed')
   const current=await db.read(owner)
   const items=await unwrap(current)
   const t=clock()
   need(positive(t)&&valid()&&ready(),'closed')
   const live=items.filter(x=>expires(x)>t)
   const result=fn(live,t)
   if(!result.update&&live.length===items.length)return result.value
   const next=await wrap(live)
   const gate=()=>valid()&&ready()&&(!result.until||clock()<result.until)
   need(gate(),'closed')
   if(await db.swap(owner,current,next,gate))return result.value
  }
  need(false,'busy')
 }
 const scopeOf=dst=>{
  need(typeof dst==='string'&&dst&&dst!==src)
  return conversation(src,dst)
 }
 return {
  // Only use this to show the generic local indicator after the signed book is refreshed.
  active:()=>edit(xs=>({value:xs.map(({scope,rev,until})=>({scope,rev,until}))})),
  async inspect(dst,grant){
   const scope=await scopeOf(dst)
   return edit((xs,t)=>{
    const i=xs.findIndex(r=>r.scope===scope)
    if(i<0)return {}
    const r=xs[i]
    if(positive(grant?.rev)&&r.rev<grant.rev){xs.splice(i,1);return {update:true}}
    need(allowed(r,grant,t),'stale')
    return {value:r}
   })
  },
  async reserve(dst,grant,{op,id,tag,at},ready=valid){
   const scope=await scopeOf(dst)
   return edit((xs,t)=>{
    const i=xs.findIndex(r=>r.scope===scope)
    const r=validate({scope,token:rnd(),op,id,tag,at,saved:t,rev:grant.rev,until:grant.until})
    need(allowed(r,grant,t),'stale')
    if(i>=0){
     need(xs[i].rev<=r.rev,'stale')
     if(xs[i].rev===r.rev){
      need(allowed(xs[i],grant,t),'stale')
      return {value:{held:false,item:xs[i]}}
     }
     xs.splice(i,1)
    }
    need(xs.length<limit,'full')
    xs.push(r)
    return {value:{held:true,item:r},update:true,until:expires(r)}
   },ready)
  },
  // Confirming a repair in one tab must never delete a new delivery from another.
  // Read failures (permissions, timeouts) are not proof of damaged ciphertext.
  async planRepair(){
   need(valid(),'closed')
   const snapshot=await db.read(owner)
   need(valid(),'closed')
   try{await unwrap(snapshot);return null}
   catch(e){
    if(e.kind!=='invalid'&&e.name!=='OperationError'&&e.name!=='SyntaxError')throw e
   }
   return async (current=valid)=>{
    const check=()=>valid()&&current()
    need(check(),'closed')
    return db.swap(owner,snapshot,undefined,check)
   }
  },
  async release(r){
   validate(r)
   return edit(xs=>{
    const i=xs.findIndex(o=>o.scope===r.scope&&o.token===r.token&&o.rev===r.rev&&o.id===r.id&&o.tag===r.tag)
    if(i<0)return {value:false}
    xs.splice(i,1)
    return {update:true,value:true}
   })
  }
 }
}

// This interface deliberately lacks send, cancel, approve, read and inference operations.
export async function reconcile({item,src,dst,lookup,grant,status,verify,valid,clock=time}){
 validate(item)
 need(typeof valid==='function'&&valid()&&item.scope===await conversation(src,dst),'closed')
 const ensure=()=>need(valid()&&expires(item)>clock(),'closed')
 async function fresh(){
  ensure()
  const g=await grant()
  ensure()
  need(allowed(item,g,clock()),'stale')
  const current=await lookup(dst,g)
  ensure()
  need(current?.token===item.token&&current.id===item.id&&current.tag===item.tag,'changed')
 }
 await fresh()
 ensure()
 const snap=await status(item.id)
 ensure()
 const evidence=await verify(snap,{src,dst,id:item.id,tag:item.tag,now:clock()})
 ensure()
 need(evidence?.id===item.id&&evidence.tag===item.tag&&evidence.executionConfirmed===false)
 await fresh()
 ensure()
 return {record:{query:snap.q,receipt:snap.receipt},value:evidence}
}

export function browserStore(indexedDB){
 const table='envelopes'
 const same=(a,b)=>{
  if(Object.is(a,b))return true
  if(!a||!b||Object.getPrototypeOf(a)!==Object.prototype||Object.getPrototypeOf(b)!==Object.prototype)return false
  const keys=Object.keys(a)
  if(keys.length!==Object.keys(b).length)return false
  return keys.every(k=>Object.hasOwn(b,k)&&(Object.is(a[k],b[k])||(
   a[k] instanceof Uint8Array&&b[k] instanceof Uint8Array&&a[k].length===b[k].length&&
   a[k].every((x,i)=>x===b[k][i]))))
 }
 function transact(mode,fn){
  return new Promise((resolve,reject)=>{
   let conn,tx,result,finished=false
   const stop=err=>{
    if(finished)return
    finished=true
    clearTimeout(timer)
    try{tx?.abort()}catch{}
    conn?.close()
    reject(err||Error('Storage unavailable'))
   }
   const timer=setTimeout(()=>stop(),6000)
   let req
   try{req=indexedDB.open('agent-link.outgoing.v1',1)}catch(err){stop(err);return}
   req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(table))req.result.createObjectStore(table)}
   req.onerror=req.onblocked=()=>stop()
   req.onsuccess=()=>{
    conn=req.result
    if(finished){conn.close();return}
    try{
     conn.onversionchange=()=>stop()
     tx=conn.transaction(table,mode,mode==='readwrite'?{durability:'strict'}:{})
     tx.onabort=tx.onerror=()=>stop()
     tx.oncomplete=()=>{
      if(finished)return
      finished=true
      clearTimeout(timer)
      conn.close()
      resolve(result)
     }
     fn(tx.objectStore(table),value=>{result=value},stop)
    }catch(err){stop(err)}
   }
  })
 }
 return {
  read:owner=>transact('readonly',(table,answer)=>{
   const r=table.get(owner)
   r.onsuccess=()=>answer(r.result)
  }),
  swap:(owner,old,value,ready)=>transact('readwrite',(table,answer,stop)=>{
   const r=table.get(owner)
   r.onsuccess=()=>{
    try{
     if(!same(r.result,old))return answer(false)
     need(ready(),'closed')
     if(value===undefined)table.delete(owner)
     else table.put(value,owner)
     answer(true)
    }catch(err){stop(err)}
   }
  }),
  // Pin and observation occupy distinct encrypted slots. Validate both old
  // ciphertexts before publishing either change in one strict transaction.
  swapPair:(one,two,ready)=>transact('readwrite',(table,answer,stop)=>{
   need(typeof one.slot==='string'&&typeof two.slot==='string'&&one.slot!==two.slot)
   const a=table.get(one.slot),b=table.get(two.slot)
   b.onsuccess=()=>{
    try{
     if(!same(a.result,one.old)||!same(b.result,two.old))return answer(false)
     need(ready(),'closed')
     for(const item of [one,two]){
      if(item.next===undefined)table.delete(item.slot)
      else table.put(item.next,item.slot)
     }
     answer(true)
    }catch(err){stop(err)}
   }
  }),
  erase:owner=>transact('readwrite',(table,answer)=>{table.delete(owner);answer(true)})
 }
}
