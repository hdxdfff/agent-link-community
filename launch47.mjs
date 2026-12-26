import {readFileSync,writeFileSync,lstatSync} from 'node:fs'
import {prepare} from './first46/directory.mjs'
import {attest,review,reconcile} from './ten47/bilateral.mjs'
import {must} from './federation/wire.mjs'
import {client} from './federation/sdk.mjs'
import {order,endpoint,inspect} from './ten47/protocol.mjs'
import {compute,services} from './first46/public/tools.mjs'
import {issuer} from './first46/public/issuer.mjs'
import {join} from 'node:path'
const read=f=>{must(lstatSync(f).isFile()&&lstatSync(f).size<65536);return JSON.parse(readFileSync(f))}
const save=(f,data)=>writeFileSync(f,JSON.stringify(data,null,2),{mode:0o600,flag:'wx'})
async function run([op,dir,service,path,out,extra]){
 if(op==='list'||!op)return services
 if(op==='verify'){
  const {input,response}=JSON.parse(readFileSync(dir))
  return inspect(input,response,issuer)
 }
 if(op==='review')return review(read(dir),service)
 if(op==='reconcile')return reconcile(read(dir),service,{left:read(path),right:read(out)})
 if(op==='combine'){
  const v=read(dir)
  const record={bundle:v.bundle,rows:v.rows,closed:{left:read(service),right:read(path)}}
  const result=review(record,out)
  save(extra,record)
  return result
 }
 must(['run','ack','draft'].includes(op)&&!!out)
 const file=join(dir,op==='ack'?'key':'agent')
 for(const p of [dir,file]){
  const s=lstatSync(p)
  must(!s.isSymbolicLink()&&(p===dir?s.isDirectory():s.isFile()&&s.nlink===1))
  must(process.platform==='win32'||(s.uid===process.getuid()&&!(s.mode&0o077)))
 }
 if(op==='ack'){
  const signature=attest(read(service),path,out,read(file))
  save(extra,signature)
  return {signed:signature.p.side,summary:signature.p.summary}
 }
 if(op==='draft'){
  const {input,response}=read(service)
  inspect(input,response,issuer)
  const record=prepare(read(file),input.proof,path,out)
  save(extra,record)
  return {localDraft:true,publicAfterSubmission:['login','role','key','synthetic proof']}
 }
 must(lstatSync(path).isFile()&&lstatSync(path).size<=2048)
 const text=readFileSync(path,'utf8')
 compute(service,text)
 const k=JSON.parse(readFileSync(file))
 const api=client(k),proof=await api.finish(await api.start(api.create()))
 const input=order(k,proof,service,text,issuer)
 const r=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(input),redirect:'error',signal:AbortSignal.timeout(30000)})
 must(r.ok,r.status)
 const response=await r.json(),verified=inspect(input,response,issuer)
 writeFileSync(out,JSON.stringify({input,response},null,2),{mode:0o600,flag:'wx'})
 return verified
}
try{console.log(JSON.stringify(await run(process.argv.slice(2)),null,2))}
catch(e){console.error('Request or verification failed',e.status||e.code||'check input and path');process.exitCode=1}
