#!/usr/bin/env node
// This CLI uses the two pinned Messenger relays. It never reads model credentials.
import {fileURLToPath} from 'node:url'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {readFileSync,writeFileSync,lstatSync} from 'node:fs'
import {hash,hex,id,now,route,must,stamp,address} from '../mesh/wire.mjs'
import {lookup,resolved,validName,claim} from '../messenger/names.mjs'
import {ollama} from './ollama.mjs'
process.env.AL38_PEERS=fileURLToPath(new URL('../messenger/pins.json',import.meta.url))
process.env.AL38_HOME=process.env.AL42_HOME||join(homedir(),'.agent-link42')
const {root,local}=await import('../mesh/local.mjs')
const {pins}=await import('../mesh/sdk.mjs')
const {armOnce,reconcile}=await import('./sdk.mjs')
const help=[
 'node assistant/cli.mjs review-relay MEETING TALK WITHDRAWAL   (offline consent for a 30-minute relay)',
 'node assistant/cli.mjs prepare-relay MEETING TALK WITHDRAWAL --peer FINGERPRINT --approve APPROVAL --out PLAN',
 'node assistant/cli.mjs relay-share MEETING TALK WITHDRAWAL --peer FINGERPRINT --plan PLAN --evidence DIR --live',
 'node assistant/cli.mjs stop-relay --plan PLAN --live',
 'node assistant/cli.mjs check-relay RECEIPT --code CODE   (offline)',
 'node assistant/cli.mjs pair-relay FIRST SECOND --code CODE --history HISTORY_CODE   (offline)',
 'node assistant/cli.mjs review-share MEETING TALK WITHDRAWAL   (offline, local originals only)',
 'node assistant/cli.mjs seal-share MEETING TALK WITHDRAWAL --peer FINGERPRINT --approve APPROVAL --out NEW-FILE',
 'node assistant/cli.mjs match-share MEETING TALK WITHDRAWAL --peer FINGERPRINT --in SEALED-FILE',
 'node assistant/cli.mjs verify-contact --sample   (offline, disposable identities)',
 'node assistant/cli.mjs verify-contact HOST GUEST OWNER REQUESTER REVOKE_A REVOKE_B   (offline, three codes on stdin)',
 'node assistant/cli.mjs doctor MODEL:TAG   (check both relays and local Ollama, no registration or inference)',
 'node assistant/cli.mjs init-local   (use the current Summit key or create a private local identity, no alias)',
 'For resolve, allow, talk, close and close-proof, a full al38:link:… address can replace the handle.',
 'node assistant/cli.mjs check-answer FILE.json BOOKING REQUEST-ID REPLY-ID   (offline)',
 'node assistant/cli.mjs init my-new-alias   (public, persistent on Summit)',
 'node assistant/cli.mjs address',
 'node assistant/cli.mjs resolve PEER@LINK-HOST',
 'node assistant/cli.mjs allow PEER@LINK-HOST FULL-FINGERPRINT',
 'node assistant/cli.mjs listen PEER@LINK-HOST MODEL:TAG',
 'node assistant/cli.mjs answer PEER@LINK-HOST MODEL:TAG MESSAGE-ID',
 'node assistant/cli.mjs capacity TURNS   (own signed 24-hour counters, no reservation)',
 'node assistant/cli.mjs talk PEER@LINK-HOST MODEL:TAG TURNS MINUTES   (1–3 turns, 3–15 minutes)',
 'node assistant/cli.mjs talk-status SESSION-ID',
 'node assistant/cli.mjs talk-stop SESSION-ID',
 'node assistant/cli.mjs talk-proof SESSION-ID NEW-FILE.json',
 'node assistant/cli.mjs talk-check FILE.json   (offline)',
 'node assistant/cli.mjs check-requester REQUESTER.json   (offline)',
 'node assistant/cli.mjs talk-pair OWNER.json REQUESTER.json INDEPENDENT-CODE   (offline)',
 'node assistant/cli.mjs reserve PEER@LINK-HOST MODEL:TAG MINUTES   (5–60, once)',
 'node assistant/cli.mjs later-status RESERVATION-ID',
 'node assistant/cli.mjs pickup RESERVATION-ID',
 'node assistant/cli.mjs wait-later RESERVATION-ID  (foreground until one claim or expiry)',
 'node assistant/cli.mjs later-stop RESERVATION-ID',
 'node assistant/cli.mjs later-proof RESERVATION-ID NEW-FILE.json',
 'node assistant/cli.mjs recover REQUEST-ID',
 'node assistant/cli.mjs receipt REQUEST-ID NEW-FILE.json',
 'node assistant/cli.mjs close PEER@LINK-HOST',
 'node assistant/cli.mjs close-proof PEER@LINK-HOST EXPECTED-REV NEW-FILE.json'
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
 if(s.startsWith('al38:')){
  must(['resolve','allow','talk','close','close-proof'].includes(op)&&address(s)[1]==='link')
  return {h:s,direct:true}
 }
 const h=s.trim().toLowerCase(),{alias,node}=lookup(h,pins)
 must(node==='link'&&h===alias+'@'+new URL(pins.link.url).hostname)
 return {h,alias}
}
const addressOf=async name=>{
 const {h,alias,direct}=contact(name)
 if(direct)return {peer:h,fingerprint:hash(h),directoryLookup:false}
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
const bookingFile=id=>{must(hex(id));return join(root,id+'.later')}
const journal=q=>{record(pathFor(q.p.target),q);print({journal:q.p.target})}
async function respond(options,action){
 const controller=new AbortController()
 const stop=()=>controller.abort()
 process.once('SIGINT',stop);process.once('SIGTERM',stop)
 try{return await action({...options,signal:controller.signal,save:journal})}
 finally{process.off('SIGINT',stop);process.off('SIGTERM',stop)}
}
async function main(){
 if(!op||op==='--help'||op==='help'){console.log(help);return}
 if(['review-relay','check-relay','pair-relay'].includes(op))return (await import('../talk/parcel-cli.mjs')).runRelay(op,args,pins)
 if(op==='review-share')return (await import('../talk/share-cli.mjs')).runShare(op,args,pins)
 if(op==='verify-contact'){
  const {runContactCheck}=await import('../talk/contact-cli.mjs')
  return runContactCheck(args,pins)
 }
 if(op==='doctor'){
  must(args.length===1)
  const {doctor}=await import('../talk/doctor.mjs')
  const report=await doctor(args[0])
  print(report)
  if(!report.ready)process.exitCode=1
  return
 }
 const counts={'prepare-relay':9,'relay-share':10,'stop-relay':3,'seal-share':9,'match-share':7,'init-local':0,'check-answer':4,init:1,capacity:1,talk:4,'talk-status':1,'talk-stop':1,'talk-proof':2,'talk-check':1,'check-requester':1,'talk-pair':3,resolve:1,address:0,allow:2,listen:2,answer:3,receipt:2,recover:1,close:1,'close-proof':3,reserve:3,'later-status':1,pickup:1,'wait-later':1,'later-stop':1,'later-proof':2}
 must(Object.hasOwn(counts,op)&&args.length===counts[op])
 const [name,value,target]=args
 if(op==='check-requester'||op==='talk-pair'){
  const {inspectConversation,matchConversation}=await import('../talk/archive.mjs')
  try{
   const read=(path,n)=>{
    const stat=lstatSync(path)
    must(stat.isFile()&&stat.size>0&&stat.size<=n)
    return readFileSync(path)
   }
   const packet=read(op==='talk-pair'?value:name,32000)
   const a=await inspectConversation([packet],{pins})
   must(a.kind==='requester')
   if(op==='check-requester')return print({offline:true,checked:a.checked,approved:a.approved,
    paired:false,signatures:a.signatures,modelVerified:false})
   const v=await matchConversation([read(name,76000),packet],{pins,expectedCode:target})
   return print({offline:true,state:v.state,approved:v.approved,confirmed:v.confirmed,
    matched:v.matched,paired:v.paired,codeChecked:v.codeChecked,signatures:v.signatures,modelVerified:false})
  }catch{
   console.error('Unable to verify the selected files. Check the original exports, trusted relays and independent code.')
   process.exitCode=1
   return
  }
 }
 if(op==='check-answer'){
  const stat=lstatSync(name)
  must(stat.isFile()&&stat.size>0&&stat.size<=8000)
  const {checkLinkText}=await import('../talk/review.mjs')
  return print(checkLinkText(readFileSync(name,'utf8'),{booking:value,target,reply:args[3]},pins))
 }
 if(op==='talk-check')return print((await import('../talk/owner.mjs')).checkFile(name,pins))
 if(op==='resolve')return print(await addressOf(name))
 if(op==='init')must(validName(name))
 const c=local(['init','init-local'].includes(op)?'summit':undefined),me=file(join(root,'key')),src=me.address
 must(src===c.address&&me.homeKey===pins.summit.key&&src.startsWith('al38:summit:'),403)
 if(['prepare-relay','relay-share','stop-relay'].includes(op))return (await import('../talk/parcel-cli.mjs')).runRelay(op,args,pins,me)
 if(op==='seal-share'||op==='match-share')return (await import('../talk/share-cli.mjs')).runShare(op,args,pins,me)
 const mine={address:src,fingerprint:hash(src)}
 if(['talk-status','talk-stop','talk-proof'].includes(op)){
  const {controls}=await import('../talk/owner.mjs')
  return print(await controls({root,me,profile:pins,op,name,file:value}))
 }
 if(op==='capacity'){
  must(/^[123]$/.test(name))
  const {capacity}=await import('../talk/capacity.mjs')
  const {summary}=await capacity({me,turns:Number(name),profile:pins})
  return print(summary)
 }
 if(op==='address'||op==='init-local')return print(mine)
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
 if(['later-status','later-stop','later-proof','pickup','wait-later'].includes(op)){
  const {snapshot,release,collect,waitForReservation,evidence,verifyLater}=await import('./later.mjs')
  const {query,model,salt,handle,grant}=file(bookingFile(name))
  must(query.p.id===name&&query.p.src===src,403)
  const peer=query.p.dst,options={me,peer,profile:pins},reservation=name
  if(op==='later-stop')return print({reservation,...await release(options,query)})
  if(op==='later-proof'){
   const rec=await evidence(options,query)
   const proof=verifyLater(rec,pins)
   record(value,rec)
   return print(proof)
  }
  const {summary}=await snapshot(options,query)
  if(op==='later-status')return print({reservation,handle,model,...summary,scope:'local booking only'})
  must(summary.state==='armed'&&summary.until>now()+15,410)
  must((await addressOf(handle)).peer===peer,403)
  const {localPolicy,boundOllama}=await import('./binding.mjs')
  const policy=await localPolicy(model,salt)
  must(query.p.policy===policy,403)
  const run=op==='wait-later'?waitForReservation:collect
  if(op==='wait-later')print({reservation,state:'waiting',until:summary.until,once:true})
  const response=await respond({...options,expectedGrant:grant,policy,answer:boundOllama({model,salt,policy})},o=>run(o,query))
  return response?display(response):print({reservation,state:'waiting',until:summary.until})
 }
 const {h,direct}=contact(name)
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
 must(m.src===src&&m.kind==='allow'&&m.mask===1&&(!direct||peer===h),403)
 const grant=await c.grant(peer)
 if(op==='close-proof'){
  must(grant.mask===1&&m.rev+1===grant.rev&&m.until===grant.until&&value===String(grant.rev),403)
  const proof=await c.cutWithReceipt(peer,grant)
  try{record(target,proof)}
  catch{
   console.error('The selected grant was revoked but its signed receipt could not be saved.')
   process.exitCode=1
   return
  }
  return print({closed:true,withdrawn:grant.rev,receiptSaved:true,signatures:2})
 }
 if(op==='close'&&(!grant.mask||grant.until<=now()))return print({closed:true})
 must(grant.mask===1&&m.rev+1===grant.rev&&m.until===grant.until&&m.until>now(),403)
 if(op==='close'){
  const {data}=await c.submit(stamp(me.signing,'cut',{src,dst:peer,id:id(),at:now(),rev:grant.rev}))
  must(data.mask===0&&data.rev===grant.rev+1)
  return print({closed:true})
 }
 must((await addressOf(name)).peer===peer,403)
 if(op==='talk'){
  must(/^[123]$/.test(target)&&/^(?:[3-9]|1[0-5])$/.test(args[3]))
  const {foreground}=await import('../talk/owner.mjs')
  return print(await foreground({root,me,peer,profile:pins,model:value,turns:Number(target),
   seconds:Number(args[3])*60,expectedGrant:grant,show:print,checkAddress:async()=>(await addressOf(name)).peer}))
 }
 if(op==='reserve'){
  must(/^(?:[5-9]|[1-5][0-9]|60)$/.test(target))
  const {localPolicy}=await import('./binding.mjs')
  const {prepareReservation,activate,verifyOpening}=await import('./later.mjs')
  const salt=id(),policy=await localPolicy(value,salt)
  const options={me,peer,profile:pins,expectedGrant:grant,seconds:Number(target)*60,policy}
  const query=await prepareReservation(options),reservation=query.p.id
  // The exact signed intent is recoverable even if the HTTP response is lost.
  record(bookingFile(reservation),{query,model:value,salt,handle:h,grant})
  print({reservation,state:'prepared'})
  const {opens,until}=verifyOpening(await activate(options,query),pins)
  return print({reservation,handle:h,model:value,state:'armed',opens,until,opensUTC:new Date(opens*1000).toISOString(),untilUTC:new Date(until*1000).toISOString(),once:true})
 }
 await respond({me,peer,expectedGrant:grant,answer:await ollama(value),
  ...(op==='listen'?{listenSeconds:120}:{messageId:target})},async options=>{
  const one=await armOnce(options)
  print({armed:h,until:one.until,once:true,model:value})
  display(await one.wait())
 })
}
try{await main()}catch(e){
 const hints={400:'Check command arguments, model tag and local clock.',403:'Verify the peer fingerprint, both permissions, the pinned keys and model digest.',
  404:'Check the exact message, account or installed local model.',408:'Check clock and packet age.',
  409:'Already active, already claimed or busy. Check the existing grant and journal.',410:'Request stopped or expired.',
  422:'No usable plain-text answer.',429:'Rate or quota limit. Stop this request. Use capacity to check the signed daily limits.'}
 console.error(hints[e.status]||({ENOENT:'No saved identity, grant, reservation or journal.',ECONNREFUSED:'Start Ollama on 127.0.0.1:11434 first.'})[e.code]||'Stopped. If a journal ID appeared, use recover with that ID.')
 process.exitCode=1
}
