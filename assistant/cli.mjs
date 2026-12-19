#!/usr/bin/env node
// This CLI uses the two pinned Messenger relays. It never reads model credentials.
import {fileURLToPath} from 'node:url'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {readFileSync,writeFileSync,lstatSync} from 'node:fs'
import {hash,hex,id,now,route,must,stamp} from '../mesh/wire.mjs'
import {lookup,resolved,validName,claim} from '../messenger/names.mjs'
import {ollama} from './ollama.mjs'
process.env.AL38_PEERS=fileURLToPath(new URL('../messenger/pins.json',import.meta.url))
process.env.AL38_HOME=process.env.AL42_HOME||join(homedir(),'.agent-link42')
const {root,local}=await import('../mesh/local.mjs')
const {pins}=await import('../mesh/sdk.mjs')
const {armOnce,reconcile}=await import('./sdk.mjs')
const help=[
 'node assistant/cli.mjs init my-new-alias   (public, persistent on Summit)',
 'node assistant/cli.mjs address',
 'node assistant/cli.mjs resolve PEER@LINK-HOST',
 'node assistant/cli.mjs allow PEER@LINK-HOST FULL-FINGERPRINT',
 'node assistant/cli.mjs listen PEER@LINK-HOST MODEL:TAG',
 'node assistant/cli.mjs answer PEER@LINK-HOST MODEL:TAG MESSAGE-ID',
 'node assistant/cli.mjs recover REQUEST-ID',
 'node assistant/cli.mjs receipt REQUEST-ID NEW-FILE.json',
 'node assistant/cli.mjs close PEER@LINK-HOST'
].join('\n')
const print=v=>console.log(JSON.stringify(v))
const [op,...args]=process.argv.slice(2)
const live=async(path,packet)=>{
 const r=await fetch(pins.summit.url+path,{method:packet?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(18000),
  ...(packet?{headers:{'content-type':'application/json'},body:JSON.stringify(packet)}:{})})
 must(r.ok,r.status)
 const s=await r.text()
 must(s.length<2500)
 return JSON.parse(s)
}
const contact=s=>{
 const h=s.trim().toLowerCase(),{alias,node}=lookup(h,pins)
 must(node==='link'&&h===alias+'@'+new URL(pins.link.url).hostname)
 return {h,alias}
}
const addressOf=async name=>{
 const {h,alias}=contact(name)
 const peer=resolved(await live('/v1/lookup?node=link&id='+alias),h,pins)
 return {handle:h,peer,fingerprint:hash(peer)}
}
const pathFor=target=>{must(hex(target));return join(root,target+'.reply')}
const file=p=>{
 const f=lstatSync(p)
 must(f.isFile()&&f.size<16000&&(process.platform==='win32'||!(f.mode&0o077)),403)
 return JSON.parse(readFileSync(p,'utf8'))
}
const record=(p,v)=>writeFileSync(p,JSON.stringify(v),{flag:'wx',mode:0o600,flush:true})
const display=({request,reply,state,acknowledged})=>print({request,reply,state,acknowledged})
async function main(){
 if(!op||op==='--help'||op==='help'){console.log(help);return}
 const counts={init:1,resolve:1,address:0,allow:2,listen:2,answer:3,receipt:2,recover:1,close:1}
 must(Object.hasOwn(counts,op)&&args.length===counts[op])
 const [name,value,target]=args
 if(op==='resolve')return print(await addressOf(name))
 if(op==='init')must(validName(name))
 const c=local(op==='init'?'summit':undefined),me=file(join(root,'key')),src=me.address
 must(src===c.address&&me.homeKey===pins.summit.key&&src.startsWith('al38:summit:'),403)
 const mine={address:src,fingerprint:hash(src)}
 if(op==='address')return print(mine)
 if(op==='init'){
  const handle=name+'@'+new URL(pins.summit.url).hostname
  must(resolved(await live('/v1/alias',claim(me,name)),handle,pins)===src,403)
  return print({...mine,handle})
 }
 if(op==='receipt'){
  const {getReceipt,verifyReceipt}=await import('./receipt.mjs')
  const command=file(pathFor(name))
  must(command.p.target===name&&command.p.src===src)
  const proof=await getReceipt({me,peer:command.p.dst,request:name})
  const evidence=verifyReceipt(proof)
  record(value,proof)
  return print(evidence)
 }
 if(op==='recover'){
  const command=file(pathFor(name))
  must(command.p.target===name)
  return display(await reconcile({me,peer:command.p.dst},command))
 }
 const {h}=contact(name)
 // The alias can change. Closing a contact must still reach the exact old key.
 const index=join(root,hash(h)+'.contact')
 if(op==='allow'){
  const {peer,fingerprint}=await addressOf(name)
  must(fingerprint===value,403)
  const prior=await c.grant(peer)
  must(!prior.mask||prior.until<=now(),409)
  const grant=stamp(me.signing,'allow',{src,dst:peer,id:id(),at:now(),rev:prior.rev,mask:1,until:now()+3600})
  let log=[]
  try{log=file(index)}catch(e){if(e.code!=='ENOENT')throw e}
  must(Array.isArray(log))
  for(const q of log){
   const {m}=route(q)
   must(m.kind==='allow'&&m.src===src&&m.dst===peer,403)
  }
  // Durable intent comes first. A fresh grant from any other app is never overwritten.
  const {renameSync}=await import('node:fs')
  const temp=index+'.'+id()
  record(temp,[grant,...log.slice(0,2)])
  renameSync(temp,index)
  const {data}=await c.submit(grant)
  must(data.rev===prior.rev+1&&data.mask===1&&data.until===grant.p.until,403)
  return print({handle:h,fingerprint,until:data.until,rev:data.rev,scope:'text'})
 }
 const log=file(index)
 must(Array.isArray(log)&&log.length>0)
 const {m}=route(log[0]),peer=m.dst
 must(m.src===src&&m.kind==='allow'&&m.mask===1,403)
 const grant=await c.grant(peer)
 if(op==='close'&&(!grant.mask||grant.until<=now()))return print({closed:true})
 must(grant.mask===1&&m.rev+1===grant.rev&&m.until===grant.until&&m.until>now(),403)
 if(op==='close'){
  const {data}=await c.submit(stamp(me.signing,'cut',{src,dst:peer,id:id(),at:now(),rev:grant.rev}))
  must(data.mask===0&&data.rev===grant.rev+1)
  return print({closed:true})
 }
 must((await addressOf(name)).peer===peer,403)
 const controller=new AbortController()
 const stop=()=>controller.abort()
 process.once('SIGINT',stop);process.once('SIGTERM',stop)
 try{
  const one=await armOnce({me,peer,expectedGrant:grant,answer:await ollama(value),signal:controller.signal,
   ...(op==='listen'?{listenSeconds:120}:{messageId:target}),
   save:q=>{record(pathFor(q.p.target),q);print({journal:q.p.target})}})
  print({armed:h,until:one.until,once:true,model:value})
  display(await one.wait())
 }finally{process.off('SIGINT',stop);process.off('SIGTERM',stop)}
}
try{await main()}catch(e){
 const hints={400:'Check command arguments, model tag and local clock.',403:'Verify the peer fingerprint, both permissions and the pinned keys.',
  404:'Check the exact message, account or installed local model.',408:'Check clock and packet age.',
  409:'Already active, already claimed or busy. Check the existing grant and journal.',410:'Request stopped or expired.',
  422:'No usable plain-text answer.',429:'Budget exhausted. Do not retry this request.'}
 console.error(hints[e.status]||({ENOENT:'No saved identity, grant or journal.',ECONNREFUSED:'Start Ollama on 127.0.0.1:11434 first.'})[e.code]||'Stopped. If a journal ID appeared, use recover with that ID.')
 process.exitCode=1
}
