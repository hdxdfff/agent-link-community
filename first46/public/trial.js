// The non-extractable browser key never leaves this origin.
const enc=new TextEncoder(),now=()=>Math.floor(Date.now()/1000)
const id=()=>hex(crypto.getRandomValues(new Uint8Array(16)))
const hex=b=>Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join('')
const encode=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
const decode=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
const hash=async s=>hex(await crypto.subtle.digest('SHA-256',s))
const bytes=p=>enc.encode('AgentLink/Federation/3.7\n'+JSON.stringify(p,Object.keys(p).sort()))
const ref=m=>hash(bytes(m.p))
const guard=x=>{if(!x)throw Error('proof')}
async function sign(keys,kind,fields){
 const p={...fields,key:keys.key,kind}
 return {p,sig:encode(await crypto.subtle.sign('Ed25519',keys.privateKey,bytes(p)))}
}
async function check(m,key,kind,fields){
 guard(Object.keys(m).sort().join(' ')==='p sig'&&typeof m.sig==='string'&&/^[A-Za-z0-9_-]{86}$/.test(m.sig)&&encode(decode(m.sig))===m.sig)
 guard(typeof key==='string'&&/^[A-Za-z0-9_-]{43}$/.test(key)&&encode(decode(key))===key)
 guard(Object.values(m.p).every(v=>typeof v==='string'||Number.isSafeInteger(v)))
 guard(m.p.kind===kind&&m.p.key===key&&Object.keys(m.p).sort().join(' ')===[...fields.split(' '),'key','kind'].sort().join(' '))
 const pub=await crypto.subtle.importKey('raw',decode(key),'Ed25519',false,['verify'])
 guard(await crypto.subtle.verify('Ed25519',pub,decode(m.sig),bytes(m.p)))
 return m.p
}
const pins={
  "link": "1e69dded773d5b16318d43dbd1a34463",
  "east": {
    "url": "https://agent-link-37-east.agentlink-lab.workers.dev",
    "relay": "dr060K2KJnl_bKyI0o6PgmKZp8kZs5-TxJF_L8kCdtA",
    "node": "KAqHr1owQD8_ZKtCwX3MCiP9BP_HXIghkzZOhcOpWuo"
  },
  "west": {
    "url": "https://agent-link-37-west.agentlink-lab.workers.dev",
    "relay": "9-WX-xjmIzf8TP0XJXbbZct9xQu-2i-WrxmfNM1fs6A",
    "node": "JTYvG8wlfM2dHDVBrLFc_dRZNYbhG0EERq7brnMPsG8"
  }
}
// The two public examples need no roster or review response.
export function projectServices(){
 return ['east','west'].map(name=>({name,key:pins[name].node,relay:pins[name].relay,url:pins[name].url}))
}
async function validate(t,q,complete){
 if(complete)guard(Object.keys(t).sort().join(' ')==='ack done f pass q r receipt w')
 const {east:a,west:b,link}=pins
 guard(t.q.sig===q.sig&&await ref(t.q)===await ref(q))
 const p=await check(t.q,q.p.key,'ask','a b link input at id service')
 guard(Number.isSafeInteger(p.at)&&p.a===a.relay&&p.b===b.relay&&p.link===link&&p.service==='checksum'&&[p.input,p.id].every(s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s)))
 guard((await check(t.f,a.relay,'route','request')).request===await ref(q))
 const r=await check(t.r,b.node,'answer','route output challenge model')
 guard(r.route===await ref(t.f)&&r.model==='none'&&r.output===await hash(enc.encode(p.input))&&/^[a-f0-9]{32}$/.test(r.challenge))
 guard((await check(t.w,b.relay,'witness','answer')).answer===await ref(t.r))
 if(!complete)return
 const ack=await check(t.ack,p.key,'ack','answer reverse')
 guard(ack.answer===await ref(t.w)&&ack.reverse===await hash(enc.encode(r.challenge)))
 guard((await check(t.pass,a.relay,'pass','ack')).ack===await ref(t.ack))
 const done=await check(t.done,b.relay,'complete','pass at')
 guard(done.pass===await ref(t.pass)&&Number.isSafeInteger(done.at)&&done.at>=p.at-60&&done.at<=p.at+900)
 guard((await check(t.receipt,a.relay,'receipt','complete')).complete===await ref(t.done))
}
// Keep the optional public application separate from the non-extractable identity.
async function store(op,value,slot='trial'){
 guard(['trial','listing'].includes(slot)&&['get','add','put','forget'].includes(op))
 guard(slot==='trial'?op!=='forget':op!=='put')
 const db=await new Promise((resolve,reject)=>{
  const r=indexedDB.open('agent-link-45',1)
  r.onupgradeneeded=()=>r.result.createObjectStore('vault')
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)
 })
 try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction('vault',op==='get'?'readonly':'readwrite'),s=tx.objectStore('vault')
  const r=op==='get'||op==='forget'?s.get(slot):s[op](value,slot)
  if(op==='forget')r.onsuccess=()=>{
   // A stale browser tab must never remove a newer application.
   if(r.result?.claim?.sig!==value)tx.abort()
   else s.delete(slot)
  }
  tx.oncomplete=()=>resolve(r.result);tx.onabort=()=>reject(tx.error)
 })}finally{db.close()}
}
async function post(path,v){
 const r=await fetch('/trial/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(v),redirect:'error',signal:AbortSignal.timeout(35000)})
 if(!r.ok)throw Error(String(r.status))
 return r.json()
}
async function exchange(progress=()=>{}){
 let row=await store('get')
 if(!row){
  const {privateKey,publicKey}=await crypto.subtle.generateKey('Ed25519',false,['sign','verify'])
  row={privateKey,key:encode(await crypto.subtle.exportKey('raw',publicKey))}
  row.q=await sign(row,'ask',{a:pins.east.relay,b:pins.west.relay,link:pins.link,input:id(),at:now(),id:id(),service:'checksum'})
  await store('add',row)
 }
 if(row.proof)await validate(row.proof,row.q,true)
 if(row.proof?row.proof.done.p.at<=now()-86340:row.q.p.at<now()-840){
  row.q=await sign(row,'ask',{a:pins.east.relay,b:pins.west.relay,link:pins.link,input:id(),at:now(),id:id(),service:'checksum'})
  if(row.proof)row.previous=row.proof
  delete row.proof
  await store('put',row)
 }
 const {q}=row
 if(!row.proof){
  const t=await post('open',{q})
  await validate(t,q,false)
  progress(4)
  const ack=await sign(row,'ack',{answer:await ref(t.w),reverse:await hash(enc.encode(t.r.p.challenge))})
  row.proof=await post('confirm',{q,ack})
  guard(row.proof.ack.sig===ack.sig)
  await validate(row.proof,q,true)
  delete row.previous
  await store('put',row)
 }else await validate(row.proof,q,true)
 return row.proof
}
export {check,id,enc,hash,sign,ref,now,exchange,validate,store}
