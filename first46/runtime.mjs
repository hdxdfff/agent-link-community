import {keypair,now,stamp,must,ref} from '../federation/wire.mjs'
import {selected,jobs,follow,other,verifyPlan,question,result} from './service.mjs'
const json=(v,status=200)=>Response.json(v,{status,headers:{'cache-control':'no-store'}})
export class Runtime{
 constructor(ctx,env){
  this.s=ctx.storage;this.e=env;this.side=env.SIDE
  ctx.blockConcurrencyWhile(async()=>{
   this.key=await this.s.get('identity')
   if(!this.key){this.key=keypair();await this.s.put('identity',this.key)}
  })
 }
 policy(){
  const b=this.e.PLAN,{ready,d}=verifyPlan(b)
  must(b.plan[this.side].runtime===this.key.key&&d===this.e.EXPECT&&ready<=now()&&now()<b.plan.until,403)
  return b
 }
 async reserve(key){
  await this.s.transaction(async tx=>{
   this.policy()
   must(!await tx.get(key),409)
   await tx.put(key,{pending:true})
  })
 }
 async infer(query,expected){
  this.policy()
  const model=selected(this.e.PLAN.plan)[this.side]
  const oss=model==='@cf/openai/gpt-oss-20b'
  const v=await this.e.AI.run(model,oss?{
    instructions:'Respond with only the integer answer.',input:query,reasoning:{effort:'low'},max_output_tokens:512
  }:{messages:[
   {role:'system',content:'You are a calculator. Answer only with the resulting number.'},
   {role:'user',content:query+' Reply ONLY with digits.'}],temperature:0,max_tokens:96})
  const raw=v?.output?.find?.(x=>x.type==='message')?.content?.find?.(x=>x.type==='output_text')?.text??v?.response??v?.choices?.[0]?.message?.content??v?.result?.response??v
  const n=Number.isSafeInteger(raw)?String(raw):raw
  const shape={type:typeof v,keys:Object.keys(v||{}).filter(k=>/^[a-z_]{1,20}$/.test(k)).slice(0,10),answerType:typeof n,chars:typeof n==='string'?n.length:null}
  await this.s.put('shape:'+this.e.EXPECT,shape)
  must(typeof n==='string',421)
  const value=n.trim().match(/^[^0-9+-]{0,80}([0-9]{1,4})[^0-9]{0,80}$/)?.[1]
  must(value===expected,422)
  this.policy()
  return value
 }
 async alarm(){
  let b
  try{b=this.policy()}catch{return}
  const s=this.side,y=other(s),k=b.plan.id+'-out'
  let row=await this.s.get(k)
  try{
   if(!row){
    await this.reserve(k)
    const value=await this.infer(jobs[s].question,jobs[s].value)
    row={q:stamp(this.key,'compute46',{digest:this.e.EXPECT,to:b.plan[y].runtime,model:selected(b.plan)[s],value,at:now()}),tries:0}
    await this.s.put(k,row)
   }
   if(!row.q||row.receipt||row.tries>=4)return
   row.tries++
   await this.s.put(k,row)
   this.policy()
   const r=await (this.e.PEER?this.e.PEER.fetch.bind(this.e.PEER):fetch)(b.plan[y].url+'/accept',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(row.q),redirect:'manual',signal:AbortSignal.timeout(40000)})
   must(r.ok,r.status)
   const answer=await r.json()
   result(b,s,row.q,answer)
   this.policy()
   await this.s.put(k,{q:row.q,r:answer,receipt:stamp(this.key,'received46',{result:ref(answer),at:now()})})
  }catch(e){
   await this.s.put(k+'-error',e.status||503)
   if(row?.q&&row.tries<4&&now()+35<b.plan.until)await this.s.setAlarm(Date.now()+30000)
  }
 }
 async fetch(req){
  const url=new URL(req.url)
  try{
   if(req.method==='GET'&&url.pathname==='/card'){
    let active=false
    if(this.e.PLAN){
     const b=this.policy()
     must(url.origin===b.plan[this.side].url)
     active=true
     await this.s.transaction(async tx=>{
      if(await tx.get('scheduled')!==b.plan.id){
       await tx.setAlarm(Date.now()+12000)
       await tx.put('scheduled',b.plan.id)
      }
     })
    }
    return json(stamp(this.key,'runtime46',{at:now(),active:+active,origin:url.origin,side:this.side}))
   }
   const b=this.policy(),s=other(this.side),id=b.plan.id
   if(req.method==='GET'&&url.pathname==='/status'){
    const row=await this.s.get(id+'-out')
    return json(row?.receipt?row:{shape:await this.s.get('shape:'+this.e.EXPECT),state:row?.pending?'reserved':'waiting',error:await this.s.get(id+'-out-error')})
   }
   must(req.method==='POST'&&url.pathname==='/accept'&&Number(req.headers.get('content-length'))<=1200)
   const q=await req.json(),p=question(b,s,q),k=id+'-in'
   const old=await this.s.get(k)
   if(old){must(old.r?.p.request===ref(q),409);return json(old.r)}
   await this.reserve(k)
   const value=await this.infer(follow(s,p.value),jobs[s].result)
   const r=stamp(this.key,'result46',{request:ref(q),model:selected(b.plan)[this.side],value,at:now()})
   await this.s.put(k,{r})
   return json(r)
  }catch(e){return json({},e.status||403)}
 }
}
export default {async fetch(req,env){
 if(!(await env.LIMIT.limit({key:req.headers.get('CF-Connecting-IP')||'binding'})).success)return json({},429)
 if(req.method==='POST'&&!/^[1-9]\d{0,3}$/.test(req.headers.get('content-length')))return json({},413)
 return env.SERVICE.get(env.SERVICE.idFromName('one')).fetch(req)
}}
