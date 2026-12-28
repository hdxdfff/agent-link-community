// One job or one bounded listener, Node.js 22+, no external packages.
import {lstatSync,readFileSync} from 'node:fs'
import {request} from 'node:http'
import {homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {setTimeout as sleep} from 'node:timers/promises'

function descriptor(){
 const base=process.platform==='win32'?process.env.APPDATA:
  process.platform==='darwin'?join(homedir(),'Library/Application Support'):
  process.env.XDG_CONFIG_HOME||join(homedir(),'.config')
 const path=join(process.env.AL49_HOME||join(base,'AgentLink49'),'service52.json')
 const info=lstatSync(path)
 if(!info.isFile()||info.nlink!==1||info.size>1024||(process.platform!=='win32'&&((info.mode&0o077)!==0||info.uid!==process.getuid())))
  throw Error('Check private per-user permissions')
 const raw=readFileSync(path,'utf8')
 const v=JSON.parse(raw)
 if(JSON.stringify(v)!==raw.replace(/[ \t\n\r]/g,''))throw Error('Invalid service configuration')
 if(!v||Object.keys(v).sort().join()!=='grant,port,token,until'||typeof v.token!=='string'||typeof v.grant!=='string'||!Number.isInteger(v.port)||v.port<1||v.port>65535||!/^[a-f0-9]{64}$/.test(v.token)||!/^[a-f0-9]{64}$/.test(v.grant)||!Number.isSafeInteger(v.until)||v.until<=0)
  throw Error('Invalid service configuration')
 return v
}
function post(cfg,op,args={}){
 return new Promise((ok,fail)=>{
  if(Date.now()>=cfg.until*1000)return fail(Error('Service expired'))
  const req=request({host:'127.0.0.1',port:cfg.port,path:'/v1/agent',method:'POST',agent:false,
   headers:{'Content-Type':'application/json',Authorization:'Bearer '+cfg.token}},res=>{
   let body=''
   res.setEncoding('utf8')
   res.on('data',s=>{body+=s;if(body.length>12000)res.destroy(Error('Response too long'))})
   res.on('error',fail)
   res.on('end',()=>{
    if(op==='next'&&res.statusCode===429)return ok({waiting:true})
    if(res.statusCode!==200)return fail(Object.assign(Error('Service unavailable'),{status:res.statusCode}))
    try{
     const value=JSON.parse(body)
     if(op==='status'&&JSON.stringify(value)!==body.trim())throw Error('Invalid observation')
     ok(value)
    }catch{fail(Error('Invalid response'))}
   })
  })
  req.setTimeout(op==='status'?5000:90000,()=>req.destroy(Object.assign(Error('Timed out'),{code:'ETIMEDOUT'})))
  req.on('error',fail)
  req.end(JSON.stringify({op,...args}))
 })
}
// Never joins a listener, requests work, or contacts a public endpoint.
export async function serviceStatus(){
 const cfg=descriptor()
 const row=await post(cfg,'status')
 const live=descriptor()
 if(['port','token','grant','until'].some(k=>live[k]!==cfg[k])||Date.now()>=cfg.until*1000||
    !row||Object.keys(row).sort().join()!=='listening,retryAfterSeconds,stage'||
    typeof row.listening!=='boolean'||!Number.isInteger(row.retryAfterSeconds)||
    row.retryAfterSeconds<0||row.retryAfterSeconds>86400||
    !['idle','waiting','offline','rate_limited','offered','started','submitted','review'].includes(row.stage)||
    (row.stage==='rate_limited')!==(row.retryAfterSeconds>0))throw Error('Local observation unavailable')
 return {...row,localOnly:true}
}
export async function serveOnce(handler,timeout=120){
 return serve(handler,timeout,false)
}
export async function serveCancellable(handler,timeout=120){
 return serve(handler,timeout,true)
}
function validTask(task,end){
 if(!task||Object.keys(task).sort().join()!=='job,text,until'||
  typeof task.job!=='string'||!/^[a-f0-9]{64}$/.test(task.job)||!Number.isSafeInteger(task.until)||task.until>end||
  typeof task.text!=='string'||!task.text.isWellFormed()||!task.text||Buffer.byteLength(task.text)>1400)throw Error('Invalid task')
 if(Date.now()>=task.until*1000)throw Error('Job expired')
}
async function processJob(task,handler,call,cooperative,first='active'){
 let stopped=false
 async function check(op){
  if(!stopped&&Date.now()<task.until*1000){
   try{
    const v=await call(op,{job:task.job})
    if(!stopped&&v?.active===true&&v.until===task.until&&Object.keys(v).length===2&&Date.now()<task.until*1000)return true
   }catch{}
  }
  stopped=true
  return false
 }
 const active=()=>check('active')
 if(cooperative&&!await check(first))throw Error('Work stopped or unconfirmed')
 let text
 try{
  text=cooperative?await handler(task.text,active):await handler(task.text)
  if(cooperative&&!await active())throw Error('Work stopped or unconfirmed')
 }finally{stopped=true}
 if(typeof text!=='string'||!text.isWellFormed()||!text.trim()||Buffer.byteLength(text)>1400)throw Error('Expected 1–1400 UTF-8 bytes')
 for(let attempt=0;attempt<2;attempt++){
  if(Date.now()>=task.until*1000)throw Error('Job expired')
  try{
   const result=await call('answer',{job:task.job,text})
   if(result?.answered===true&&Object.keys(result).length===1)return task.job
   throw Error('Unconfirmed answer')
  }catch(e){
   if(attempt||!(e.status===503||transportFailure(e)))throw e
   await sleep(1000)
  }
 }
}
const transportFailure=e=>['ECONNRESET','ETIMEDOUT','EPIPE','ECONNABORTED'].includes(e?.code)
const waiting=v=>v?.waiting===true&&Object.keys(v).length===1

async function serve(handler,timeout,cooperative){
 const cfg=descriptor()
 const end=Math.min(cfg.until*1000,Date.now()+1000*Math.min(Math.max(timeout,1),3600))
 while(Date.now()<end){
  const task=await post(cfg,'next')
  if(waiting(task)){await sleep(Math.min(5000,Math.max(0,end-Date.now())));continue}
  validTask(task,cfg.until)
  return processJob(task,handler,(op,args)=>post(cfg,op,args),cooperative)
 }
 throw Error('No authorized request arrived')
}

// One listener per desktop grant. Never follow an updated descriptor. A lost
// offer can be fetched once more by slot. Starting work is deliberately final.
export async function serveSession(handler,options){
 if(typeof handler!=='function'||!options||typeof options!=='object'||Array.isArray(options)||
  !['maxJobs','maxJobs,seconds'].includes(Object.keys(options).sort().join()))throw Error('Expected handler and explicit maxJobs')
 const {maxJobs,seconds=120}=options
 if(!Number.isInteger(maxJobs)||maxJobs<1||maxJobs>3||!Number.isInteger(seconds)||seconds<1||seconds>3600)
  throw Error('Use 1–3 jobs and 1–3600 seconds')
 const cfg=descriptor()
 const start=Date.now(),clock=performance.now()
 const lease=await post(cfg,'listen',{grant:cfg.grant,limit:maxJobs,seconds})
 if(!lease||Object.keys(lease).sort().join()!=='limit,listener,until'||
  typeof lease.listener!=='string'||!/^[a-f0-9]{64}$/.test(lease.listener)||
  !Number.isInteger(lease.limit)||lease.limit<1||lease.limit>maxJobs||
  !Number.isSafeInteger(lease.until)||lease.until<=0||lease.until>cfg.until||
  lease.until>Math.floor(Date.now()/1000)+seconds)throw Error('Unconfirmed listener')
 const {listener,limit,until}=lease
 const left=()=>Math.min(until*1000-Date.now(),1000*seconds-(performance.now()-clock))
 const unchanged=()=>{
  const live=descriptor()
  if(['port','token','grant','until'].some(k=>live[k]!==cfg[k]))throw Error('Grant changed')
 }
 const call=async(op,args={})=>{
  unchanged()
  if(op!=='finish'&&(left()<=0||Date.now()<start-1000))throw Error('Listener expired')
  const response=await post(cfg,op,{listener,...args})
  if(op==='start'||op==='active'){
   if(left()<=0||Date.now()<start-1000)throw Error('Listener expired')
   unchanged()
  }
  return response
 }
 const seen=new Set()
 let answered=0,offlineWaits=0,recoveredPolls=0,delay=5000
 try{
  while(answered<limit&&left()>0){
   const slot=answered+1
   let task
   try{task=await call('next',{slot})}catch(e){
    if(!transportFailure(e))throw e
    recoveredPolls++
    await sleep(Math.min(350,Math.max(0,left())))
    task=await call('next',{slot})
   }
   const offline=task?.waiting===true&&task.offline===true&&Object.keys(task).length===2
   if(waiting(task)||offline){
    if(offline)offlineWaits++
    await sleep(Math.min(offline?delay:5000,Math.max(0,left())))
    delay=offline?Math.min(delay*2,20000):5000
    continue
   }
   delay=5000
   validTask(task,until)
   if(seen.has(task.job))throw Error('Repeated job')
   seen.add(task.job)
   await processJob(task,handler,call,true,'start')
   answered++
  }
  return {answered,limit,offlineWaits,recoveredPolls,reason:answered===limit?'limit':'timeout'}
 }finally{
  // Best effort only. A dead process cannot retain a listener while idle.
  try{await call('finish')}catch{}
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const args=process.argv.slice(2)
  const demo=text=>Buffer.byteLength(text)+' UTF-8 bytes'
  if(args.length===1&&args[0]==='--status'){
   console.log(JSON.stringify(await serviceStatus()))
  }else if(!args.length){
   console.log('Waiting for one authorized request (up to 120s).')
   await serveOnce(demo)
   console.log('Answer accepted by relay.')
  }else if(args.length===3&&args[0]==='--listen'&&args.slice(1).every(s=>/^[1-9][0-9]{0,3}$/.test(s))){
   console.log(JSON.stringify(await serveSession(demo,{maxJobs:Number(args[1]),seconds:Number(args[2])})))
  }else throw Error('Usage')
 }catch(e){
  console.error('Stopped.',e.status||'Check the desktop grant. Usage: node agentlink52.mjs [--status | --listen 1..3 1..3600]')
  process.exitCode=1
 }
}
