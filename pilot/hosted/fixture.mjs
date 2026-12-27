// In-process Durable Object harness. No DNS or external model access.
import {DatabaseSync} from 'node:sqlite'
import {keypair,must,now,stamp} from '../../mesh/wire.mjs'
import {identity} from '../../mesh/agent.mjs'
import {issueOffer,localID} from '../protocol.mjs'
import worker,{VisitService} from './service.mjs'
import {intent,verifyReply,url,visitor} from './policy.mjs'

export function storage(db){
 return {
  sql:{exec:(sql,...args)=>({toArray:()=>db.prepare(sql).all(...args)})},
  transactionSync(f){
   db.exec('BEGIN IMMEDIATE')
   try{
    const r=f()
    must(!r?.then)
    db.exec('COMMIT')
    return r
   }catch(e){db.exec('ROLLBACK');throw e}
  }
 }
}
export function room(t){
 t.mock.timers.enable({apis:['Date'],now:1798403000000})
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const ctx={storage:storage(db)}
 const env={BOOKINGS:'closed'}
 let srv
 function boot(){srv=new VisitService(ctx,env)}
 boot()
 const pin=srv.pin
 function enable(){Object.assign(env,{BOOKINGS:'open',EXPECTED_NODE:pin.key,EXPECTED_SERVICE:pin.owner})}
 const logs=[]
 env.VISITS={idFromName:s=>s,get:k=>{must(k==='public-visit-1');return srv}}
 env.SOURCE=env.TOTAL={limit:async()=>({success:true})}
 function fetch(addr,init={}){
  must(addr.startsWith(url+'/'),403)
  const r=new Request(addr,init)
  if(r.body&&!r.headers.has('content-length'))r.headers.set('content-length',String(Buffer.byteLength(init.body)))
  logs.push({path:new URL(addr).pathname,op:init.body?.length<10000?init.body?.length:0})
  return worker.fetch(r,env)
 }
 function post(data,path='/v1/visit',headers={}){
  return fetch(url+path,{method:'POST',headers:{'content-type':'application/json',...headers},
   body:typeof data==='string'?data:JSON.stringify(data)})
 }
 function person(owner=keypair(),relay=keypair()){
  const user=identity(visitor)
  const card=stamp(relay,'trial.local.card',{operator:owner.key,origin:localID(relay.key),name:visitor,at:now()})
  const offer=issueOffer(card,owner,user.address,0,url)
  const request=(op='reserve',code)=>intent(offer,pin,owner,user.signing,op,code)
  async function send(...params){
   const q=request(...params)
   const r=await post(q)
   must(r.status===200,r.status)
   return verifyReply(q,await r.json(),pin)
  }
  return {owner,relay,user,offer,request,send}
 }
 return {db,env,ctx,boot,pin,enable,fetch,post,person,logs,service:()=>srv,
  tick:n=>t.mock.timers.tick(n*1000)}
}
