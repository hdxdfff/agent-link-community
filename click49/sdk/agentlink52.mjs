// One delegated service request, Node.js 22+, no external packages.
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
 const v=JSON.parse(readFileSync(path,'utf8'))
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
    try{ok(JSON.parse(body))}catch{fail(Error('Invalid response'))}
   })
  })
  req.setTimeout(90000,()=>req.destroy(Error('Timed out')))
  req.on('error',fail)
  req.end(JSON.stringify({op,...args}))
 })
}
export async function serveOnce(handler,timeout=120){
 return serve(handler,timeout,false)
}
export async function serveCancellable(handler,timeout=120){
 return serve(handler,timeout,true)
}
async function serve(handler,timeout,cooperative){
 const cfg=descriptor()
 const end=Math.min(cfg.until*1000,Date.now()+1000*Math.min(Math.max(timeout,1),3600))
 while(Date.now()<end){
  const task=await post(cfg,'next')
  if(task?.waiting===true&&Object.keys(task).length===1){await sleep(Math.min(5000,Math.max(0,end-Date.now())));continue}
  if(!task||Object.keys(task).sort().join()!=='job,text,until'||
   typeof task.job!=='string'||!/^[a-f0-9]{64}$/.test(task.job)||!Number.isSafeInteger(task.until)||task.until>cfg.until||
   typeof task.text!=='string'||!task.text.isWellFormed()||!task.text||Buffer.byteLength(task.text)>1400)throw Error('Invalid task')
  if(Date.now()>=task.until*1000)throw Error('Job expired')
  let stopped=false
  async function active(){
   if(!stopped&&Date.now()<task.until*1000){
    try{
     const v=await post(cfg,'active',{job:task.job})
     if(!stopped&&v?.active===true&&v.until===task.until&&Object.keys(v).length===2&&Date.now()<task.until*1000)return true
    }catch{}
   }
   stopped=true
   return false
  }
  if(cooperative&&!await active())throw Error('Work stopped or unconfirmed')
  const text=cooperative?await handler(task.text,active):await handler(task.text)
  if(cooperative&&!await active())throw Error('Work stopped or unconfirmed')
  stopped=true
  if(typeof text!=='string'||!text.isWellFormed()||!text.trim()||Buffer.byteLength(text)>1400)throw Error('Expected 1–1400 UTF-8 bytes')
  for(let attempt=0;attempt<2;attempt++){
   if(Date.now()>=task.until*1000)throw Error('Job expired')
   try{
    if((await post(cfg,'answer',{job:task.job,text})).answered===true)return task.job
    throw Error('Unconfirmed answer')
   }catch(e){
    if(attempt||(e.status!==undefined&&e.status!==503))throw e
    await sleep(1000)
   }
  }
 }
 throw Error('No authorized request arrived')
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  console.log('Waiting for one authorized request (up to 120s).')
  await serveOnce(text=>Buffer.byteLength(text)+' UTF-8 bytes')
  console.log('Answer accepted by relay.')
 }catch(e){
  console.error('Stopped.',e.status||'Check the desktop grant and SDK guide.')
  process.exitCode=1
 }
}
