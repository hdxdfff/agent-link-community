// Standalone, owner-configured responder for a different Cloudflare account.
import {identity,need,now,nonce,model,raw,command} from './wire.mjs'
import {endpoint,site,send,answerRows,acknowledgeRows,verifyRecord} from './client.mjs'
import {response} from './registry.mjs'
// Each response has passed the pinned site's signature and request binding
// in endpoint(). Only a brand-new link may create its initial grant.
export async function pollLink(call,state,peer,service){
 const page=(await call('poll',{peer})).data
 need(page.peer===peer&&Number.isSafeInteger(page.revision)&&page.revision>=0&&Number.isSafeInteger(page.expires),403)
 for(const k of ['inbox','results'])need(Array.isArray(page[k])&&page[k].length<=12)
 need(page.inbox.every(x=>x.request.p.node===peer)&&page.results.every(x=>x.request.p.peer===peer),403)
 if(!page.revision){
  need(!state.peer&&!state.revision&&!state.expires&&!page.inbox.length&&!page.results.length&&page.expires===0&&page.scope==='none',403)
  const grant=(await call('allow',{peer,revision:0,expires:now()+7*86400,quota:32,service})).data
  need(grant.revision===1&&grant.expires>now(),403)
  state.expires=grant.expires
  state.revision=grant.revision
 }else{
  need(page.expires>now()&&page.scope===service,403)
  need(!state.peer||state.peer===peer&&state.scope===service&&state.expires===page.expires,403)
  need(!state.revision||state.revision===page.revision,403)
  state.expires=page.expires
  state.revision=page.revision
 }
 state.peer=peer;state.scope=service
 return page
}
export class Resident{
 constructor(ctx,env){this.s=ctx.storage;this.env=env}
 async init(){
  let ids=await this.s.get('ids')
  if(!ids){ids={node:identity(),owner:identity()};await this.s.put('ids',ids)}
  return ids
 }
 async fetch(){
  const {node,owner}=await this.init()
  const state=await this.s.get('state')
  const enabled=this.env.ACTION==='start'||this.env.ACTION==='revoke'
  if(enabled&&(!state||state.action!==this.env.ACTION||!await this.s.getAlarm())&&!state?.stopped){
   await this.s.setAlarm(Date.now()+3000)
   if(!state||state.action!==this.env.ACTION)await this.s.put('state',{...state,action:this.env.ACTION})
  }
  const {revision,...visible}=state||{}
  return response({node:node.pub,owner:owner.pub,mode:this.env.ACTION,state:state?visible:null,
   latest:this.env.SHARE==='yes'?await this.s.get('latest'):undefined})
 }
 async alarm(){
  const {node,owner}=await this.init(),s=this.s,env=this.env
  const state=await s.get('state')||{}
  if(state.stopped||!['start','revoke'].includes(env.ACTION))return
  await s.setAlarm(Date.now()+300000)
  state.at=now();state.action=env.ACTION;state.error=null
  try{
   const transport=(url,o)=>env.NETWORK?env.NETWORK.fetch(url,o):fetch(url,o)
   const call=endpoint(node,owner,transport)
   if(env.ACTION==='revoke'){
    if(state.peer)await call('cut',{peer:state.peer,revision:(await call('check',{peer:state.peer})).data.revision})
    state.stopped=true
    await s.deleteAlarm()
    return
   }
   const peer=env.PEER,service=env.SCOPE
   raw(peer,32);need(peer!==node.pub&&['checksum','incident'].includes(service))
   need(!state.peer||state.peer===peer&&state.scope===service,403)
   if(!state.registered){
    const packet=(await s.get('join'))||command(node,owner,site,'join',{owner:owner.pub,listed:env.LISTED==='yes'?1:0,expires:now()+30*86400})
    await s.put('join',packet)
    try{await send(packet,transport)}
    catch(e){
     if(![408,409].includes(e.status))throw e
     await call('check',{peer})
    }
    state.registered=true
    await s.put('state',state)
   }
   const known=Boolean(state.revision)
   const page=await pollLink(call,state,peer,service)
   if(!known)await s.put('state',state)
   const cache=async (id,fn)=>{
    const key='once-'+id
    const old=await s.get(key)
    if(old){need(old.ok);return old.result}
    await s.put(key,{ok:false})
    const result=await fn()
    await s.put(key,{ok:true,result})
    return result
   }
   const infer=async input=>{
    need(service==='incident'&&env.AI)
    let timer
    try{
     const v=await Promise.race([env.AI.run(model,{messages:[
      {role:'system',content:'Classify an incident. Return exactly one label without punctuation. RECEIPT_REUSED means a stored receipt returned after a timed-out acknowledgement with one write. REPLAY_SUPPRESSED means the receiver has fewer stored messages than deliveries because a repeated ID was discarded. DUPLICATE_WRITE means an extra write was committed. UNKNOWN means insufficient evidence.'},
      {role:'user',content:input}],temperature:0,max_tokens:24}),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),27000)})])
     return v.response.trim().replace(/[.]$/,'').toUpperCase()
    }finally{clearTimeout(timer)}
   }
   const answers=await answerRows(node,page.inbox,call,new Map([[peer,service]]),infer,cache)
   const results=await acknowledgeRows(node,page.results,call)
   state.poll='link-v1'
   state.answered=(state.answered||0)+answers.filter(x=>typeof x==='string').length
   state.declined=(state.declined||0)+answers.filter(x=>x.declined).length
   state.verified=(state.verified||0)+results.length
   for(const record of results){
    verifyRecord(record)
    if(env.SHARE==='yes')await s.put('latest',record)
   }
   const window=Math.floor(now()/3600)
   if(env.PROBE==='hourly'&&state.window!==window){
    const sent=await call('send',{peer,service:'checksum',input:nonce()})
    state.window=window;state.lastSent=sent.data.id
   }
   state.done=now()
   await s.setAlarm(Date.now()+60000)
  }catch(e){
   state.error=e.status||'transient'
   if(state.expires&&state.expires<=now()){state.expired=true;state.stopped=true;await s.deleteAlarm()}
   else await s.setAlarm(Date.now()+90000)
  }finally{await s.put('state',state)}
 }
}
export default {async fetch(req,env){
 if(req.method!=='GET'||new URL(req.url).pathname!=='/v1/resident')return response({},404)
 return env.RESIDENT.get(env.RESIDENT.idFromName('operator')).fetch(req)
}}
