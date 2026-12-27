import {base,callback,card,need,object,apply,tick,events} from './tasks.mjs'
import {measure} from './metrics.mjs'
import {rest} from './routes.mjs'
import {hash,id as randomId} from '../federation/wire.mjs'
import {uri,lifetime} from './task-proof.mjs'
import {enabled,isIssuer,issue,publicIdentity,receipt} from './issuer.mjs'
const headers={'cache-control':'no-store','x-content-type-options':'nosniff'}
const json=(v,status=200,active=false)=>Response.json(v,{headers:active?{...headers,'A2A-Extensions':uri}:headers,status})
const errors={
 '-32600':'Invalid request','-32601':'Unknown method','-32602':'Invalid parameters','-32700':'Parse error',
 '-32001':'Task not found','-32002':'Task not cancelable','-32004':'Unsupported operation',
 '-32005':'Unsupported content type','-32009':'Version not supported'
}
const payload=(rpc,id,result)=>rpc?{jsonrpc:'2.0',id,result}:result
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function decode(req){
 const length=Number(req.headers.get('content-length'))
 need(Number.isSafeInteger(length)&&length>=0&&length<=12288)
 if(!req.body||req.headers.get('content-length')==='0')return {}
 need(length>0&&/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))
 try{
  if(!enabled(req))return await req.json()
  // JSON.parse accepts duplicate keys, including escaped aliases. For an
  // opted-in envelope, each source member must survive parsing exactly once.
  const text=new TextDecoder('utf-8',{fatal:true}).decode(await req.arrayBuffer())
  const tokens=text.match(/"(?:[^"\\]|\\.)*"|:/g)??[]
  let count=tokens.filter(t=>t===':').length
  const v=JSON.parse(text,(_,x)=>{
   if(object(x))count-=Object.keys(x).length
   return x
  })
  need(count===0)
  return v
 }catch{need(false,-32700)}
}
function version(req,url){
 const values=[]
 for(const [k,v] of url.searchParams)if(k.toLowerCase()==='a2a-version')values.push(v)
 const h=req.headers.get('a2a-version')
 need(values.length<=1&&(h===null||h==='1.0')&&values.every(v=>v==='1.0')&&(h!==null||values.length===1),-32009)
}
export class Sink{
 constructor(ctx){this.s=ctx.storage}
 async fetch(req){
  if(req.method==='DELETE'){await this.s.deleteAll();return json({closed:true})}
  if(req.method==='POST'){
   const {until,event}=await req.json()
   if(until<=Date.now())return json({},410)
   await this.s.setAlarm(until)
   await this.s.put(event.task.id,event)
   return json({received:true})
  }
  return json({items:Array.from((await this.s.list()).values())})
 }
 async alarm(){await this.s.deleteAll()}
}
export class Trial{
 constructor(ctx,env){this.ctx=ctx;this.s=ctx.storage;this.env=env}
 sink(db){return this.env.SINK.get(this.env.SINK.idFromName(db.sink))}
 async persist(db){
  const next=Math.min(db.until,...db.rows.flatMap(r=>r.due?[r.due]:r.outbox?[Date.now()+3000]:[]))
  await this.s.transaction(async tx=>{
   await tx.put('db',db)
   await tx.setAlarm(next)
  })
 }
 async flush(db){
  await this.persist(db)
  let sent=false
  for(const row of db.rows){
   if(!row.outbox)continue
   try{
    const r=await this.sink(db).fetch(callback,{method:'POST',body:JSON.stringify({event:row.outbox,until:db.until})})
    if(r.ok){row.outbox=null;sent=true}
   }catch{break}
  }
  if(sent)await this.persist(db)
 }
 async alarm(){
  await this.ctx.blockConcurrencyWhile(async()=>{
   const db=await this.s.get('db')
   if(!db||db.until<=Date.now())return this.s.deleteAll()
   tick(db,Date.now())
   await this.flush(db)
  })
 }
 stream(rpc,id,frames,follow){
  const {readable,writable}=new TransformStream()
  const writer=writable.getWriter(),encoder=new TextEncoder()
  const send=v=>writer.write(encoder.encode('data: '+JSON.stringify(payload(rpc,id,v))+'\n\n'))
  this.ctx.waitUntil((async()=>{
   for(const f of frames)await send(f)
   if(follow){
    for(let i=0;i<26;i++){
     await sleep(1000)
     const db=await this.s.get('db')
     const row=db?.rows.find(r=>r.id===follow)
     if(!row)break
     if(row.due)continue
     for(const f of events(row,null).slice(1))await send(f)
     break
    }
   }
   await writer.close()
  })().catch(()=>writer.abort().catch(()=>{})))
  return new Response(readable,{headers:{...headers,'content-type':'text/event-stream'}})
 }
 async fetch(req){
  if(isIssuer(this.ctx,this.env))return issue(this.ctx,req)
  const url=new URL(req.url),path=url.pathname,rpc=path==='/rpc'
  const active=enabled(req)
  let id=null
  try{
   const body=await decode(req)
   return await this.ctx.blockConcurrencyWhile(async()=>{
    const at=Date.now(),db=await this.s.get('db')
    if(path==='/v1/trial'&&req.method==='POST'){
     if(db)return json({error:'Use a fresh trial identity'},409)
     const until=at+lifetime
     const workspace={until,rows:[],sink:randomId()}
     if(active){
      try{workspace.receipts={...await publicIdentity(this.env),workspace:randomId()}}
      catch{return json({error:'Receipt issuer unavailable'},503)}
     }
     await this.persist(workspace)
     return json({until,limit:16,callback,...(active?{receipts:workspace.receipts}:{})},201,active)
    }
    if(!db||db.until<=at)return json({error:'Trial unavailable'},401)
    if(path==='/v1/trial'&&req.method==='DELETE'){
     await this.sink(db).fetch(callback,{method:'DELETE'})
     await this.s.deleteAll()
     return json({closed:true})
    }
    if(url.origin+path===callback&&req.method==='GET')return this.sink(db).fetch(callback)
    let method,params
    // Keep ordinary protocol rejections inside the input gate so they do not reset the object.
    try{
     if(rpc){
      need(req.method==='POST'&&object(body)&&body.jsonrpc==='2.0'&&typeof body.method==='string'&&
       (typeof body.id==='string'||Number.isSafeInteger(body.id)),-32600)
      id=body.id;method=body.method;params=body.params===undefined?{}:body.params
     }else{
      need(path.startsWith('/rest/'),-32601)
      ;({method,params}=rest(path.slice(5),req.method,url.searchParams,body))
     }
     version(req,url)
     tick(db,at)
     const decision=apply(db,method,params,at,active)
     await this.flush(db)
     if(active&&method==='GetTask'&&db.receipts){
      const row=db.rows.find(r=>r.id===params.id)
      if(row?.evidence&&row.due===null){
       if(!row.terminalProof){
        row.terminalProof=await receipt(this.env,db,row)
        if(Date.now()>=db.until)return json({error:'Trial unavailable'},401)
        await this.persist(db)
       }
       decision.result.metadata={[uri]:row.terminalProof}
      }
     }
     if(decision.frames)return this.stream(rpc,id,decision.frames,decision.follow)
     return json(payload(rpc,id,decision.result),200,active&&!!db.receipts)
    }catch(e){return failure(e,rpc,id)}
   })
  }catch(e){return failure(e,rpc,id)}
 }
}
function failure(e,rpc,id){
 const code=Object.hasOwn(errors,e.code)?e.code:-32603
 const message=errors[code]||'Processing failed'
 if(rpc)return json({jsonrpc:'2.0',id,error:{code,message}})
 const status=code===-32603?500:code===-32001||code===-32601?404:400
 return json({code:status===404?5:status===500?13:3,message},status)
}
export default {async fetch(req,env){
 const path=new URL(req.url).pathname
 if(req.method==='GET'&&path==='/.well-known/agent-card.json')return json(card)
 if(!(await env.LIMIT.limit({key:req.headers.get('CF-Connecting-IP')||'svc'})).success)return json({error:'Rate limited'},429)
 if(req.method==='GET'&&path===new URL(uri).pathname){
  try{return json(await publicIdentity(env))}
  catch{return json({error:'Receipt issuer unavailable'},503)}
 }
 if(req.method==='GET'&&path==='/v1/network'){
  try{return json(await measure(env))}catch{return json({error:'Signed snapshot unavailable'},503)}
 }
 if(!['/rpc','/v1/trial','/v1/trial/notifications'].includes(path)&&!path.startsWith('/rest/'))return json({},404)
 const auth=req.headers.get('authorization')
 if(!/^Bearer [a-f0-9]{64}$/.test(auth||''))return json({error:'A fresh 32-byte trial bearer is required'},401)
 const dest=env.TRIAL.get(env.TRIAL.idFromName(hash(auth)))
 const copy=new Request(req)
 copy.headers.delete('authorization')
 return dest.fetch(copy)
}}
