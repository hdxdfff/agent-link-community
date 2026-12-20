import {randomBytes,verify} from 'node:crypto'
import {join} from 'node:path'
import {lstatSync,openSync,fsyncSync,writeFileSync,closeSync} from 'node:fs'
import {control} from './service.mjs'
import {publicKey,expect,sha256,signingPin,validate,within,check,inspectPair} from './codec.mjs'
const now=()=>Math.floor(Date.now()/1000)
const mark=()=>randomBytes(16).toString('hex')
export function code(c){
 validate(c)
 expect(typeof c.active==='boolean'&&c.owner!==c.AL.pin&&c.owner!==c.AF.pin)
 publicKey(c.owner)
 for(const s of [c.origin,c.peer]){
  const u=new URL(s)
  expect(u.protocol==='https:'&&u.port===''&&!u.username&&!u.password&&!u.search&&!u.hash&&u.hostname.includes('.')&&
   /^[a-z0-9.]+[a-z0-9.-]*[a-z0-9]$/.test(u.hostname)&&!/\.[0-9]+$|\.local$|\.localhost$/.test(u.hostname))
 }
 expect(c.origin===new URL(c.origin).origin&&c.peer===new URL(c.peer).href&&new URL(c.peer).origin!==c.origin)
 return sha256(JSON.stringify(c))
}
function writeOnce(dir,name,data){
 const fd=openSync(join(dir,name),'wx',0o600)
 try{writeFileSync(fd,data);fsyncSync(fd)}finally{closeSync(fd)}
}
async function response(r,limit=1024){
 expect(r.status===200&&!r.redirected&&r.body&&Number(r.headers.get('content-length')||0)<=limit,502)
 let n=0
 const a=[]
 for await(const chunk of r.body){
  n+=chunk.length
  expect(n<=limit,413)
  a.push(chunk)
 }
 return Buffer.concat(a)
}
export function operator(config,privateKey,dir,http=fetch,clock=now){
 // No endpoint is taken from a peer response. The controller must explicitly pin both URLs.
 const c=structuredClone(config),digest=code(c)
 expect(signingPin(privateKey)===c.owner,403)
 const info=lstatSync(dir)
 expect(info.isDirectory()&&(process.platform==='win32'||(info.mode&0o077)===0))
 async function request(url,body){
  const r=await http(url,{method:'POST',redirect:'error',headers:{'content-type':'text/plain'},
    signal:AbortSignal.timeout(20000),body})
  return response(r)
 }
 async function local(op){
  const nonce=mark()
  const raw=await request(c.origin+'/owner',control(c,privateKey,op,clock(),nonce))
  if(op==='status'){
   const {report,sig}=JSON.parse(raw.toString('utf8'))
   expect(report.nonce===nonce&&report.trial===digest&&Math.abs(report.at-clock())<=60&&
    /^[a-f0-9]{128}$/.test(sig)&&verify(null,Buffer.from('AL-Trial-Log-1\n'+JSON.stringify(report)),
      publicKey(c.AL.pin),Buffer.from(sig,'hex')),403)
   writeOnce(dir,'status-'+nonce+'.json',raw)
   return report
  }
  if(op==='stop')return {stopped:raw.toString()==='Stopped\n'}
  check(raw,c.AL.pin,'AL',c.AL.id)
  return raw
 }
 const confirm=approval=>{
  expect(c.active&&digest===approval,403)
  within(c,clock())
 }
 return {
  status:()=>local('status'),
  stop:()=>local('stop'),
  async exchange(approval){
   confirm(approval)
   // A process crash leaves a durable reservation. Never guess whether a POST took effect.
   writeOnce(dir,'reserved.json',JSON.stringify({at:clock(),digest}))
   const query=await local('out')
   writeOnce(dir,'query.txt',query)
   const replies=[]
   for(let i=1;i<=2;i++){
    confirm(approval)
    writeOnce(dir,'before-'+i+'.json',JSON.stringify({at:clock(),id:c.AL.id}))
    const answer=await request(c.peer,Buffer.from(query))
    check(answer,c.AF.pin,'AL',c.AL.id,true)
    writeOnce(dir,'answer-'+i+'.txt',answer)
    replies.push(answer)
   }
   const result=inspectPair(c,'AL',query,...replies)
   writeOnce(dir,'outcome.json',JSON.stringify(result))
   return result
  }
 }
}
