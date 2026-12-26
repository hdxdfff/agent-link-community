import {attest} from './open44/claim.mjs'
import {mkdirSync,lstatSync,readFileSync,writeFileSync,existsSync,realpathSync} from 'node:fs'
import {resolve,join,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {setTimeout as sleep} from 'node:timers/promises'
import {check,keypair,must,id,now,stamp} from './federation/wire.mjs'
import {endpoint,approved,sides} from './federation/agreement.mjs'
import {config} from './federation/config.mjs'
import {createInterest} from './interop43/offer.mjs'
import {evidence} from './federation/agreement-proof.mjs'
import {client,verify} from './federation/sdk.mjs'
import {binding,bound,verifyControl} from './open44/control.mjs'
const root=fileURLToPath(new URL('.',import.meta.url))
const [op,folder,...args]=process.argv.slice(2)
const dir=resolve(folder||'.'),path=name=>join(dir,name)
const save=(f,data)=>writeFileSync(f,JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600})
function safe(f,folder=false,privateFile=true){
 const s=lstatSync(f)
 must(folder?s.isDirectory():s.isFile()&&s.size<131072&&s.nlink===1)
 if(privateFile&&process.platform!=='win32')must(!(s.mode&0o077)&&s.uid===process.getuid())
}
function read(f,priv=false){safe(f,false,priv);return JSON.parse(readFileSync(f))}
async function get(url){
 const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(12000)})
 must(r.ok,r.status)
 const body=await r.text()
 must(body.length<16000)
 return JSON.parse(body)
}
async function retry(fn){
 for(let i=0;;i++)try{return await fn()}catch(e){if(i>=7)throw e;await sleep(2500)}
}
function publish(cfg){
 const file=path('deploy-'+id()+'.jsonc')
 save(file,{...cfg,main:join(root,'open44/node.mjs')})
 const cli=process.env.AL_WRANGLER_JS
 if(cli)must(resolve(cli)===cli&&lstatSync(cli).isFile())
 const r=spawnSync(cli?process.execPath:'wrangler',[...(cli?[cli]:[]),'deploy','-c',file],{shell:false,cwd:dir,encoding:'utf8',timeout:150000})
 must(r.status===0,502)
 const url=r.stdout.match(new RegExp('https://'+cfg.name+'[.][a-z0-9-]+[.]workers[.]dev\\b'))?.[0]
 must(url,502)
 return url
}
async function probe(site,agent,mode,link){
 endpoint(site)
 const nonce=id()
 const proof=await get(site.url+'/v1/control?nonce='+nonce)
 const verified=verifyControl(proof,site,agent,nonce)
 if(mode!==undefined)must(verified.active===mode&&verified.link===link,409)
 return {verified,nonce,proof}
}
async function main(){
 if(op==='verify'){
  must(folder&&args.length===1)
  const {bundle,left,right}=read(dir)
  return evidence(bundle,args[0],left,right)
 }
 if(!op)return 'Agent Link 4.4.1 | status | init DIR | deploy DIR | prove DIR | exchange DIR | resume DIR | activate DIR PLAN LEFT RIGHT SIDE DIGEST | pause DIR | inspect SITE AGENT | interest DIR LOGIN ISSUE | collect DIR PLAN LEFT RIGHT DIGEST | verify FILE DIGEST | report DIR FILE LOGIN ISSUE DIGEST | see open44/README.md'
 if(op==='status'){
  must(!folder)
  return (await import('./open44/status.mjs')).live()
 }
 must(folder&&args.length===(op==='activate'?5:op==='inspect'?1:op==='interest'?2:['collect','report'].includes(op)?4:0))
 if(op==='inspect')return probe(read(dir),args[0].replace(/^al44:/,''))
 if(op==='init'){
  must(!(join(realpathSync(resolve(dir,'..')),dir.split(sep).at(-1))+sep).startsWith(realpathSync(root)+sep))
  mkdirSync(dir,{mode:0o700})
  const owner=keypair(),agent=keypair()
  save(path('key'),owner);save(path('agent'),agent)
  save(path('name.json'),'al44-'+id().slice(0,20))
 }
 safe(dir,true)
 const owner=read(path('key'),true),agent=read(path('agent'),true),name=read(path('name.json'),true)
 must(/^al44-[a-f0-9]{20}$/.test(name)&&agent.key!==owner.key)
 for(const k of [owner,agent])check(stamp(k,'unlock44',{nonce:id()}),k.key,'unlock44','nonce')
 const address='al44:'+agent.key
 if(op==='init')return {address,operator:owner.key,name}
 if(['exchange','resume'].includes(op)){
  const c=client(agent)
  const f=path('pending.json')
  if(op==='exchange')save(f,c.create())
  const q=read(f,true)
  must(q.p.key===agent.key&&q.p.service==='checksum')
  const dest=path('receipt.json')
  if(existsSync(dest)){
   const t=read(dest,true)
   must(verify(t).id===q.p.id&&t.q.sig===q.sig)
   return t
  }
  must(q.p.at>now()-840)
  const proof=await c.finish(await c.start(q))
  save(dest,proof)
  return proof
 }
 const file=path('site.json')
 if(op==='deploy'&&!existsSync(file)){
  const url=publish(config(name))
  const card=await retry(async()=>{
   const c=await get(url+'/v1/card')
   const p=check(c,c.p.key,'card','node at peer link active until')
   must(p.active===0&&Math.abs(p.at-now())<90)
   return p
  })
  const site={url,operator:owner.key,node:card.node,relay:card.key}
  endpoint(site);save(file,site)
 }
 const site=read(file,true)
 must(endpoint(site)[0]===name&&site.operator===owner.key)
 const pair=binding(site,owner,agent)
 bound(site,agent.key,pair)
 if(op==='prove')return probe(site,agent.key)
 if(op==='interest'){
  await probe(site,agent.key,0,'')
  const record=createInterest(site,owner,await get(site.url+'/v1/card'),args[0],Number(args[1]))
  console.log('/agent-link operator\n'+JSON.stringify(record))
  return
 }
 if(op==='report'){
  const [f,login,issue,digest]=args
  const entry=attest(read(f),owner,login,Number(issue),digest)
  console.log('/agent-link report44\n'+JSON.stringify(entry))
  return
 }
 if(op==='collect'){
  const [p,l,r,digest]=args
  const plan=read(p),bundle={plan,left:read(l),right:read(r)}
  must(approved(bundle,digest)<=now())
  must(sides.some(s=>Object.keys(site).every(k=>plan[s][k]===site[k])))
  const [left,right]=await Promise.all(sides.map(s=>retry(()=>get(plan[s].url+'/v1/stats'))))
  const result=evidence(bundle,digest,left,right)
  return {bundle,left,right,result}
 }
 must(['deploy','activate','pause'].includes(op))
 let vars={BIND44:JSON.stringify(pair)},peerService
 if(op==='activate'){
  const [p,l,r,side,digest]=args
  const plan=read(p),bundle={plan,left:read(l),right:read(r)}
  must(sides.includes(side)&&approved(bundle,digest)<=now()&&plan.until>now()+60)
  const own=plan[side],peer=plan[side==='left'?'right':'left']
  must(Object.keys(site).every(k=>own[k]===site[k]))
  const local=endpoint(site)[1]===endpoint(peer)[1]
  if(local)peerService=endpoint(peer)[0]
  await probe(site,agent.key,0,'')
  save(path(plan.link+'.activation.json'),{digest,at:now()})
  vars={...vars,CONSENT42:JSON.stringify(bundle),EXPECT42:digest,SIDE42:side,
   MODE:plan.mode,ORIGIN:peer.url,RELAY:peer.relay,NODE:peer.node,LINK:plan.link,UNTIL:plan.until,
   AUTO_UNTIL:plan.until,EXAMPLE:side==='left'?'retry':'replay',PUBLISH:'yes',PUBLIC:'no',LOCAL_PAIR:local?'yes':'no'}
 }
 must(publish(config(name,vars,peerService))===site.url)
 return retry(async()=>{
  const result=await probe(site,agent.key,Number(op==='activate'),vars.LINK||'')
  const c=check(await get(site.url+'/v1/card'),site.relay,'card','node at peer link active until')
  must(c.active===result.verified.active&&c.node===site.node&&c.link===result.verified.link&&Math.abs(c.at-now())<90)
  return result
 })
}
try{const result=await main();if(result!==undefined)console.log(JSON.stringify(result,null,2))}
catch(e){console.error('Stopped:',e.status||e.code||e.cause?.code||e.name,'| see open44/README.md. Retry reads with prove or resume.');process.exitCode=1}
