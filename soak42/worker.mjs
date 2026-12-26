import {end,hour,tolerance,base,marker,nonce,validate} from './protocol.mjs'
import {id,must} from '../federation/wire.mjs'
import pins from '../federation/pins.json' with {type:'json'}
const json=v=>Response.json(v,{headers:{'cache-control':'no-store'}})
async function read(service,url,init={}){
 const r=await service.fetch(url,{...init,redirect:'manual',signal:AbortSignal.timeout(10000)})
 if(!r.ok)throw Object.assign(Error('transport'),{code:r.status})
 const s=await r.text()
 must(s.length<12000)
 return JSON.parse(s)
}
async function guard(site,...args){
 try{return await read(...args)}catch(e){throw Object.assign(e,{site})}
}
async function observe(env,run,i,at){
 const messageId=nonce(run,i),text=marker(run,i)
 const body=JSON.stringify({jsonrpc:'2.0',id:messageId,method:'SendMessage',params:{message:{messageId,role:'ROLE_USER',parts:[{text}]}}})
 const [rpc,east,west]=await Promise.all([
  guard('beacon',env.BEACON,base+'/a2a',{method:'POST',headers:{'content-type':'application/json','a2a-version':'1.0'},body}),
  guard('east',env.EAST,pins.east.url+'/v1/card'),guard('west',env.WEST,pins.west.url+'/v1/card')])
 must(rpc.jsonrpc==='2.0'&&rpc.id===messageId&&!rpc.error&&rpc.result.message.role==='ROLE_AGENT')
 const receipt=JSON.parse(rpc.result.message.parts[0].text)
 const row={i,at,receipt,east,west,state:'ok',elapsed:Date.now()-at}
 validate(row,run,pins)
 must(row.elapsed<=30000)
 return row
}
const slot=i=>'r'+String(i).padStart(3,'0')
export class Week{
 constructor(ctx,env){this.s=ctx.storage;this.env=env}
 async fetch(){
  const s=this.s
  const meta=await s.transaction(async tx=>{
   const old=await tx.get('meta')
   if(old)return old
   const fresh={run:id(),start:Date.now()+3000,cursor:0}
   await tx.put('meta',fresh)
   await tx.setAlarm(fresh.start)
   return fresh
  })
  const rows=Array.from((await s.list({prefix:'r'})).values())
  return json({...meta,rows,next:await s.getAlarm()})
 }
 async alarm(){
  const s=this.s
  const work=await s.transaction(async tx=>{
   const meta=await tx.get('meta')
   const {start,run}=meta,at=Date.now()
   if(run==='f3588e449d60421f7a27d7a4d94e4b53'||run==='6e4bd6ce95112433d73cae02d016f16a'||run==='a6cb8ab2ee228aa218ad93266eee5b22')return
   let job
   while(meta.cursor<=end&&start+meta.cursor*hour<=at){
    const i=meta.cursor++,late=at-start-i*hour>tolerance
    await tx.put(slot(i),{i,at,state:late?'missed':'interrupted'})
    if(!late)job={run,i,at}
   }
   await tx.put('meta',meta)
   if(meta.cursor<=end)await tx.setAlarm(start+meta.cursor*hour)
   return job
  })
  if(!work)return
  const {i,at,run}=work
  let row
  try{row=await observe(this.env,run,i,at)}
  catch(e){
   row={i,at,state:'failed',site:e.site||'validation',code:e.status||e.name}
  }
  await s.put(slot(i),row)
 }
}
export default {fetch(req,env){
 if(req.method!=='GET'||new URL(req.url).pathname!=='/v1/study')return new Response(null,{status:404})
 return env.WEEK.get(env.WEEK.idFromName('compat-42-20261226-d')).fetch(req)
}}
