import {now,keypair,check,stamp,must,hash,ref} from '../federation/wire.mjs'
const send=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}})
const model='@cf/openai/gpt-oss-20b'
export class Solver {
 constructor(ctx,env){
  this.db=ctx.storage;this.e=env
  ctx.blockConcurrencyWhile(async()=>{
   this.signer=await this.db.get('signer')
   if(!this.signer){this.signer=keypair();await this.db.put('signer',this.signer)}
  })
 }
 async fetch(req){
  const path=new URL(req.url).pathname,e=this.e
  const live=()=>!!e.AI&&now()<+e.END&&now()>=+e.START
  if(path==='/card'){
   const used=!!await this.db.get('used')
   return send(stamp(this.signer,'card52',{aud:e.AUD,at:now(),run:e.RUN,enabled:live()?1:0,used:used?1:0}))
  }
  try{
   must(live(),403)
   const m=await req.json(),p=check(m,e.CALLER,'solve52','aud at run text')
   must(p.run===e.RUN&&p.aud===e.AUD&&Number.isSafeInteger(p.at)&&Math.abs(p.at-now())<=60&&
    typeof p.text==='string'&&p.text.length<=360&&hash(p.text)===e.DIGEST,403)
   const held=await this.db.transaction(async tx=>{
    must(live(),403)
    const used=await tx.get('used')
    if(used){
     must(used===ref(m),409)
     const cached=await tx.get('result')
     must(cached,409)
     return cached
    }
    await tx.put('used',ref(m))
    return null
   })
   if(held)return send(held)
   const v=await e.AI.run(model,{instructions:'Solve the arithmetic question. Reply only with the total as digits.',input:p.text,reasoning:{effort:'low'},max_output_tokens:512})
   const result=v?.output?.find(x=>x.type==='message')?.content?.find(x=>x.type==='output_text')?.text??v?.response
   must(typeof result==='string'&&/^[0-9]{1,4}$/.test(result.trim()),422)
   const answer=stamp(this.signer,'solved52',{request:ref(m),model,result:result.trim(),run:e.RUN,at:now()})
   await this.db.put('result',answer)
   return send(answer)
  }catch(e){return send({},e.status||400)}
 }
}
export default {async fetch(r,e){
 const u=new URL(r.url)
 if(u.origin!==e.AUD||u.search||r.headers.has('Origin'))return send({},403)
 if(!(r.method==='GET'&&u.pathname==='/card'||r.method==='POST'&&u.pathname==='/solve'&&+r.headers.get('content-length')>0&&+r.headers.get('content-length')<=1700))return send({},404)
 return e.ONE.get(e.ONE.idFromName(e.RUN)).fetch(r)
}}
