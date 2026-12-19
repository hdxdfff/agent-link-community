import {prepare} from './proof.mjs'
import {homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {mkdirSync,lstatSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {identity,now,nonce,need,signed,ownerOps} from './wire.mjs'
import {site,origin,endpoint,collect,processInbox,verifyRecord} from './client.mjs'
const [op,arg,opt]=process.argv.slice(2)
const dir=resolve(process.env.AGENT_LINK_HOME||join(homedir(),'.agent-link36'))
const ownerDir=resolve(process.env.AGENT_LINK_OWNER||join(dir,'approval'))
const file=(base)=>join(base,'identity.json')
function safe(path){
 const s=lstatSync(path)
 need(!s.isSymbolicLink()&&(process.platform==='win32'||!(s.mode&0o077)))
}
function create(base){
 mkdirSync(base,{mode:0o700,recursive:true})
 safe(base)
 if(!existsSync(file(base)))writeFileSync(file(base),JSON.stringify(identity()),{mode:0o600,flag:'wx'})
}
function load(base){
 safe(base);safe(file(base))
 return JSON.parse(readFileSync(file(base)))
}
const say=v=>console.log(JSON.stringify(v,null,2))
if(op==='init'){
 need(dir!==ownerDir);create(dir);create(ownerDir)
 say({node:load(dir).pub,owner:load(ownerDir).pub})
}else if(op==='directory'){
 const r=await fetch(origin+'/v1/directory',{redirect:'error',signal:AbortSignal.timeout(12000)})
 const p=signed(await r.json(),site)
 need(p.op==='directory'&&p.site===site&&Math.abs(p.time-now())<120)
 say(JSON.parse(p.data))
}else if(op==='proof'){
 const read=path=>JSON.parse(readFileSync(path,'utf8'))
 const proof=prepare(load(dir),arg,Number(opt),read(process.argv[5]),read(process.argv[6]))
 console.log('/agent-link network\n'+JSON.stringify(proof))
}else if(op==='verify'){
 say({exchange:verifyRecord(JSON.parse(readFileSync(arg)))})
}else if(['restore','join','cut','allow','check','send','cancel','leave','receive','results','run','renew'].includes(op)){
 const k=load(dir),owner=ownerOps.includes(op)?load(ownerDir):null
 const call=endpoint(k,owner)
 const peer=arg?.replace(/^al36:/,'')
 const submit=async (action,data)=>say((await call(action,data)).data)
 const save=results=>{
  for(const t of results){
   const id=verifyRecord(t)
   need(t.request.p.node===k.pub)
   const path=join(dir,id+'.json')
   if(existsSync(path)){
    safe(path);need(JSON.stringify(JSON.parse(readFileSync(path)))===JSON.stringify(t))
   }else writeFileSync(path,JSON.stringify(t),{flag:'wx',mode:0o600})
   say({id,value:t.response.p.value,service:t.request.p.service})
  }
 }
 const settle=async()=>save(await collect(k,call))
 if(op==='restore'){
  const record=(await call('restore',{id:arg})).data
  need(verifyRecord(record)===arg)
  save([record])
 }
 if(op==='join')await submit(op,{owner:owner.pub,listed:arg==='--public'?1:0,expires:now()+30*86400})
 if(op==='renew')await submit(op,{expires:now()+30*86400})
 if(op==='leave'){need(arg==='--confirm');await submit(op,{})}
 if(op==='check')await submit(op,{peer})
 if(op==='cancel')await submit(op,{id:arg})
 if(op==='send')await submit(op,opt?{peer,service:'incident',input:opt}:{peer,service:'checksum',input:nonce()})
 if(op==='cut'||op==='allow'){
  const revision=(await call('check',{peer})).data.revision
  await submit(op,op==='cut'?{peer,revision}:{peer,revision,service:opt==='--incidents'?'incident':'checksum',quota:24,expires:now()+7*86400})
 }
 if(op==='results')await settle()
 if(op==='run'||op==='receive'){
  need(peer&&peer.length===43)
  let delay=1
  do{
   try{
    say({returned:await processInbox(k,call,new Map([[peer,'checksum']]))});await settle();delay=1
   }catch(e){
    if(op!=='run'||e.status===403)throw e
    delay=Math.min(16,2*delay);console.error('Offline or unavailable. Retrying in',delay*15,'seconds')
   }
   if(op==='run')await new Promise(resolve=>setTimeout(resolve,15000*delay))
  }while(op==='run')
 }
}else console.log('See README.md. No network request sent.')
