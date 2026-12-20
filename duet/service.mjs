import {createPrivateKey,sign,verify} from 'node:crypto'
import {Buffer} from 'node:buffer'
import {expect,signingPin,publicKey,sha256,validate,within,check,envelope,accept} from './codec.mjs'
const text=(s,status=200)=>new Response(s,{status,headers:{'content-type':'text/plain;charset=UTF-8','cache-control':'no-store','x-content-type-options':'nosniff'}})
const clock=()=>Math.floor(Date.now()/1000)
function controlLine(config,op,at,nonce){
 expect(['out','status','stop'].includes(op)&&Number.isSafeInteger(at)&&/^[a-f0-9]{32}$/.test(nonce)&&nonce.length===32)
 return ['AL-Trial-Control-1',sha256(JSON.stringify(config)),op,at,nonce,''].join('\n')
}
export function control(config,key,op,at,nonce){
 const s=controlLine(config,op,at,nonce)
 return s+sign(null,Buffer.from(s),key).toString('hex')+'\n'
}
function authorize(config,raw,at){
 const [,,op,time,nonce,sig]=raw.toString('latin1').split('\n')
 const line=controlLine(config,op,Number(time),nonce)
 expect(Math.abs(at-Number(time))<=60&&/^[a-f0-9]{128}$/.test(sig)&&
   raw.equals(Buffer.from(line+sig+'\n'))&&verify(null,Buffer.from(line),publicKey(config.owner),Buffer.from(sig,'hex')),403)
 return {op,nonce}
}
function validateConfig(c){
 validate(c)
 expect(c.owner!==c.AF.pin&&c.owner!==c.AL.pin)
 publicKey(c.owner)
}
function gate(c,path,raw,t){
 validateConfig(c)
 if(path==='/v1/check'){
  expect(c.active===true,403)
  within(c,t)
  check(raw,c.AF.pin,'AF',c.AF.id)
  return {op:'in'}
 }
 expect(path==='/owner',404)
 const command=authorize(c,raw,t)
 if(command.op==='out'){
  expect(c.active===true,403)
  within(c,t)
 }
 return command
}
async function limited(r){
 expect(/^text\/plain(?:\s*;\s*charset=(?:utf-8|us-ascii))?$/i.test(r.headers.get('content-type')||'')&&!r.headers.has('content-encoding'),415)
 expect(r.body&&Number(r.headers.get('content-length')||0)<=512,413)
 const chunks=[]
 let n=0
 for await(const chunk of r.body){
  n+=chunk.length
  expect(n<=512,413)
  chunks.push(chunk)
 }
 return Buffer.concat(chunks)
}
const fail=e=>text('Closed or rejected.\n',Number.isInteger(e.status)&&e.status>=400&&e.status<500?e.status:503)
export function endpoint(c){
 return {async fetch(request,env){
  try{
   const u=new URL(request.url)
   expect(u.origin===c.origin&&!u.search,404)
   if(u.pathname==='/v1/key'&&request.method==='GET'){
    const t=clock(),slot=c.active&&t>=c.start&&t<c.end
    return Response.json({algorithm:'Ed25519',key:c.AL.pin,window:slot?'in window':'closed'},
      {headers:{'cache-control':'no-store'}})
   }
   expect(request.method==='POST'&&['/v1/check','/owner'].includes(u.pathname),404)
   const raw=await limited(request)
   gate(c,u.pathname,raw,clock())
   const stub=env.TRIAL.get(env.TRIAL.idFromName('only'))
   return await stub.fetch('https://trial.invalid'+u.pathname,{method:'POST',headers:{'content-type':'text/plain'},body:raw})
  }catch(e){return fail(e)}
 }}
}
export function vault(c,time=clock){
 return class {
  constructor(ctx){this.ctx=ctx}
  async fetch(request){
   try{
    const raw=await limited(request),path=new URL(request.url).pathname
    return await this.ctx.blockConcurrencyWhile(async()=>{
     try{
      const s=this.ctx.storage
      const {op,nonce}=gate(c,path,raw,time())
      const v=await s.get('trial')
      expect(v&&v.pk===c.AL.pin,410)
      const key=createPrivateKey({key:Buffer.from(v.secret,'hex'),format:'der',type:'pkcs8'})
      expect(signingPin(key)===c.AL.pin,403)
      const state=await s.get('counts')||{}
      if(op==='in'){
       const inbox=accept(c,'AL',key,raw,state.inbox,time())
       await s.put('counts',{...state,inbox})
       return text(inbox.body)
      }
      if(op==='stop'){
       await s.delete('trial')
       return text('Stopped\n')
      }
      if(op==='out'){
       within(c,time())
       expect(!state.out,409)
       const outgoing=envelope(key,'AL',c.AL.id)
       await s.put('counts',{...state,out:sha256(outgoing)})
       return text(outgoing)
      }
      const i=state.inbox
      const report={trial:sha256(JSON.stringify(c)),nonce,at:time(),out:state.out||null,
        id:c.AF.id,resultHash:i?.resultHash||null,calls:i?.calls||0,runs:i?.runs||0}
      return text(JSON.stringify({report,sig:sign(null,Buffer.from('AL-Trial-Log-1\n'+JSON.stringify(report)),key).toString('hex')}))
     }catch(e){return fail(e)}
    })
   }catch(e){return fail(e)}
  }
 }
}
