import {stamp,check,must,raw,exact,keypair,hash,now,id,hex,ref,model,cases,request,ask,forwarded,ack,answered,acknowledged,closed,verifyProof} from './wire.mjs'
import {meters} from './meters.mjs'
const json=(v,status=200)=>Response.json(v,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}})
export class Hub{
 constructor(ctx,env){
  this.env=env;this.s=ctx.storage;this.busy=new Set()
  ctx.blockConcurrencyWhile(async()=>{
   this.keys=await this.s.get('keys')
   if(!this.keys){
    this.keys={relay:keypair(),agent:keypair()}
    await this.s.put('keys',this.keys)
   }
   this.a=this.keys.relay.key;this.node=this.keys.agent.key
   this.b=env.RELAY;this.link=env.LINK
  })
 }
 policy(){
  const e=this.env
  must(['checksum','incident'].includes(e.MODE)&&hex(this.link)&&Number(e.UNTIL)>now(),403)
  raw(this.b);raw(e.NODE)
  must(new Set([this.a,this.node,this.b,e.NODE]).size===4,403)
  must(/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(e.ORIGIN),403)
 }
 allowed(p,inbound){
  this.policy()
  must(p.at>=now()-900&&p.at<=now()+60,408)
  const home=inbound?this.env.NODE:this.node
  if(p.key===home)must(p.service==='checksum'||this.env.MODE==='incident'&&now()<Number(this.env.AUTO_UNTIL),403)
  else must(this.env.PUBLIC==='yes'&&p.service==='checksum'&&![this.node,this.env.NODE,this.a,this.b].includes(p.key),403)
 }
 async once(key,fn){
  must(!this.busy.has(key),409)
  this.busy.add(key)
  try{return await fn()}finally{this.busy.delete(key)}
 }
 async post(path,body){
  this.policy()
  const url=this.env.ORIGIN+path
  const init={method:'POST',body:JSON.stringify(body),headers:{'content-type':'application/json'},redirect:'manual',signal:AbortSignal.timeout(30000)}
  const r=await (this.env.PEER?this.env.PEER.fetch(url,init):fetch(url,init))
  must(r.ok,r.status)
  const text=await r.text();must(text.length<6000)
  return JSON.parse(text)
 }
 async accept(t,finish){
  exact(t,finish?'q f r w ack pass':'q f')
  const p=finish?acknowledged(t,this.b,this.a,this.node,this.link):forwarded(t,this.b,this.a,this.link)
  this.allowed(p,true)
  const key='in:'+p.id
  return this.once(key,async()=>{
   let row=await this.s.get(key)
   if(row)must(row.digest===ref(t.q),409)
   if(finish){
    must(row?.w&&ref(t.w)===ref(row.w),409)
    if(row.done){must(row.done.p.pass===ref(t.pass),409);return row.done}
    this.allowed(p,true)
    row.done=stamp(this.keys.relay,'complete',{pass:ref(t.pass),at:now()})
    await this.s.put(key,row)
    return row.done
   }
   if(row){must(row.w,422);return {r:row.r,w:row.w}}
   await this.reserve(p)
   row={at:now(),digest:ref(t.q),ai:p.service==='incident'}
   await this.s.put(key,row)
   let output=hash(p.input)
   if(row.ai){
    this.allowed(p,true)
    output=await this.classify(p.input)
    must(output===cases[p.input][1],422)
   }
   this.allowed(p,true)
   row.r=stamp(this.keys.agent,'answer',{route:ref(t.f),output,challenge:id(),model:row.ai?model:'none'})
   row.w=stamp(this.keys.relay,'witness',{answer:ref(row.r)})
   await this.s.put(key,row)
   return {r:row.r,w:row.w}
  })
 }
 async reserve(p){
  const type=p.service==='incident'?'ai':p.key===this.env.NODE?'partner':'guest'
  const k='budget:'+type
  await this.s.transaction(async tx=>{
   const queue=((await tx.get(k))||[]).filter(x=>x>now()-86400)
   must(queue.length<({ai:4,guest:160,partner:12})[type],429)
   await tx.put(k,[...queue,now()])
  })
 }
 async classify(input){
  let timer
  try{
   const v=await Promise.race([this.env.AI.run(model,{messages:[
    {role:'system',content:'Classify an incident. Return exactly one label without punctuation. RECEIPT_REUSED means a stored receipt returned after a timed-out acknowledgement with one write. REPLAY_SUPPRESSED means the receiver has fewer stored messages than deliveries because a repeated ID was discarded. DUPLICATE_WRITE means an extra write was committed. UNKNOWN means insufficient evidence.'},
    {role:'user',content:cases[input][0]}],temperature:0,max_tokens:22}),
    new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),24000)})])
   return v.response.trim().replace(/[.]$/,'').toUpperCase()
  }finally{clearTimeout(timer)}
 }
 async route(q,acknowledgment,internal=false){
  const p=ask(q,this.a,this.b,this.link)
  this.allowed(p,false)
  must(internal||p.key!==this.node,403)
  const key='out:'+p.id
  return this.once(key,async()=>{
   let row=await this.s.get(key)
   if(row)must(row.digest===ref(q),409)
   if(!acknowledgment){
    if(row?.t)return row.t
    const f=stamp(this.keys.relay,'route',{request:ref(q)})
    const value=await this.post('/v1/forward',{q,f})
    exact(value,'r w')
    const t={q,f,...value}
    answered(t,this.a,this.b,this.env.NODE,this.link)
    this.allowed(p,false)
    row={at:now(),digest:ref(q),t}
    await this.s.put(key,row)
    return t
   }
   must(row?.t,409)
   const pass=stamp(this.keys.relay,'pass',{ack:ref(acknowledgment)})
   const t={...row.t,ack:acknowledgment,pass}
   acknowledged(t,this.a,this.b,this.env.NODE,this.link)
   if(row.proof){must(ref(row.proof.pass)===ref(pass),409);return row.proof}
   t.done=await this.post('/v1/finish',t)
   closed(t,this.a,this.b,this.env.NODE,this.link)
   this.allowed(p,false)
   t.receipt=stamp(this.keys.relay,'receipt',{complete:ref(t.done)})
   row.proof=t
   await this.s.put(key,row)
   return t
  })
 }
 async alarm(){
  const s=this.s
  await s.setAlarm(Date.now()+300000)
  const old=await s.list({limit:950})
  const stale=[...old].filter(([k,r])=>/^(in|out):/.test(k)&&r.at<now()-86400).map(([k])=>k)
  while(stale.length)await s.delete(stale.splice(0,80))
  try{this.policy()}catch{if([...old.keys()].some(k=>/^(in|out):/.test(k)))await s.setAlarm(Date.now()+3600000);else await s.deleteAlarm();return}
  if(!(now()<Number(this.env.AUTO_UNTIL))){await s.setAlarm(Date.now()+3600000);return}
  const slot='job'
  let job=await s.get(slot)
  if(!job||job.link!==this.link||job.next<=now()&&job.closed){
   const input=this.env.MODE==='incident'?this.env.EXAMPLE:id()
   const q=request(this.keys.agent,this.a,this.b,this.link,input)
   job={link:this.link,q,attempts:0,next:now()+43200}
   await s.put(slot,job)
  }
  if(!job.closed){
   job.attempts++
   await s.put(slot,job)
   try{
    const t=await this.route(job.q,null,true)
    const proof=await this.route(job.q,ack(this.keys.agent,t),true)
    verifyProof(proof,this.a,this.b,this.env.NODE,this.link)
    await s.put('latest',proof)
    job.closed=true;job.error=0
   }catch(err){
    job.error=err.status||503
    job.closed=job.attempts>=5||[408,422].includes(job.error)
   }
   await s.put(slot,job)
  }
  await s.setAlarm(Date.now()+(job.closed?900000:60000))
 }
 async fetch(req){
  try{
   const path=new URL(req.url).pathname
   if(req.method==='GET'){
    const s=this.s
    if(path==='/v1/card'){
     let active=false
     try{this.policy();active=true}catch{}
     if(active&&!await s.getAlarm())await s.setAlarm(Date.now()+6000)
     return json(stamp(this.keys.relay,'card',{node:this.node,at:now(),peer:this.b||'',link:this.link||'',active:Number(active),until:Number(this.env.UNTIL||0)}))
    }
    if(path==='/v1/stats'){
     const values=await s.list({limit:1000})
     const stats=meters(values,this.env,this.node)
     const job=values.get('job')
     const last=values.get('latest')
     const proof=last&&last.q.p.link===this.link&&this.env.PUBLISH==='yes'?last:null
     return json(stamp(this.keys.relay,'stats',{at:now(),data:JSON.stringify({stats,lastError:job?.error??null,proof})}))
    }
    return json({},404)
   }
   const text=await req.text()
   must(text.length<6000)
   const t=JSON.parse(text)
   if(path==='/v1/forward'||path==='/v1/finish')return json(await this.accept(t,path==='/v1/finish'))
   if(path==='/v1/open'){exact(t,'q');return json(await this.route(t.q))}
   if(path==='/v1/confirm'){exact(t,'q ack');must(t.ack);return json(await this.route(t.q,t.ack))}
   return json({},404)
  }catch(e){return json({error:'rejected'},e.status>=400&&e.status<600?e.status:400)}
 }
}
export default {async fetch(req,env){
 if(!await env.LIMIT.limit({key:req.headers.get('CF-Connecting-IP')||'service'}).then(r=>r.success))return json({},429)
 if(req.method!=='GET'&&(req.method!=='POST'||req.headers.get('content-type')!=='application/json'||!/^\d{1,4}$/.test(req.headers.get('content-length')||'')||Number(req.headers.get('content-length'))>6000))return json({},400)
 return env.HUB.get(env.HUB.idFromName('primary')).fetch(req)
}}
