// Dedicated maintainer-owned probes. The public endpoint never accepts a participant or model input.
import {now,identity,issue,model,need,nonce,command} from './wire.mjs'
import {response} from './registry.mjs'
import {site,endpoint,origin,processInbox,collect,verifyRecord,send as deliver} from './client.mjs'
const cohort=['east','north','west'],hour=3600
export class PilotNode{
 constructor(ctx,env){this.env=env;this.s=ctx.storage}
 async initialize(){
  if(this.k)return
  this.k=await this.s.get('keys')
  if(!this.k){this.k={node:identity(),owner:identity()};await this.s.put('keys',this.k)}
 }
 async fetch(req){
  await this.initialize()
  const {node,owner}=this.k,pin=this.env.PIN||site
  const cmd=await req.json()
  const send=(url,opts)=>this.env.REG.get(this.env.REG.idFromName('registry')).fetch(url,opts)
  const call=endpoint(node,owner,send,pin)
  if(cmd.op==='public')return response({node:node.pub,owner:owner.pub})
  if(cmd.op==='provision'){
   if(!await this.s.get('registered')){
    let packet=await this.s.get('join')
    if(!packet){
     packet=command(node,owner,pin,'join',{owner:owner.pub,listed:1,expires:now()+30*86400})
     await this.s.put('join',packet)
    }
    try{await deliver(packet,send,pin)}
    catch(e){
     if(![409,408].includes(e.status))throw e
     await call('check',{peer:node.pub})
    }
    await this.s.put('registered',true)
   }
   for(const peer of cmd.peers){
    const g=(await call('check',{peer})).data
    if(g.revision===0)await call('allow',{peer,revision:0,expires:now()+8*86400-120,service:'incident',quota:36})
    else need(g.expires>now()&&g.scope==='incident',403)
   }
   await this.s.put('peers',cmd.peers)
   return response({ok:true})
  }
  const peers=await this.s.get('peers')
  need(peers&&peers.length===2)
  if(cmd.op==='send'){
   need(peers.includes(cmd.peer))
   const message={peer:cmd.peer,service:cmd.incident?'incident':'checksum',input:cmd.incident||nonce()}
   return response((await call('send',message)).data)
  }
  if(cmd.op==='collect')return response(await collect(node,call,pin))
  need(cmd.op==='answer')
  const infer=async text=>{
   let timer
   try{
    const r=await Promise.race([this.env.AI.run(model,{messages:[
     {role:'system',content:'Classify an incident. Return exactly one label without punctuation. RECEIPT_REUSED means a stored receipt returned after a timed-out acknowledgement with one write. REPLAY_SUPPRESSED means the receiver has fewer stored messages than deliveries because a repeated ID was discarded. DUPLICATE_WRITE means an extra write was committed. UNKNOWN means insufficient evidence.'},
     {role:'user',content:text}],temperature:0,max_tokens:20}),
     new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),27000)})])
    return r.response.trim().replace(/[.]$/,'').toUpperCase()
   }finally{clearTimeout(timer)}
  }
  const cache=async(id,run)=>{
   const key='inference-'+id,old=await this.s.get(key)
   if(old){need(old.done);return old.value}
   await this.s.put(key,{done:false})
   const value=await run()
   await this.s.put(key,{done:true,value})
   return value
  }
  return response(await processInbox(node,call,new Map(peers.map(k=>[k,'incident'])),infer,cache,pin))
 }
}
export class Study{
 constructor(ctx,env){this.s=ctx.storage;this.env=env}
 async call(name,data){
  const ns=this.env.NODE
  const r=await ns.get(ns.idFromName('study36-'+name)).fetch(origin+'/internal',{method:'POST',body:JSON.stringify(data)})
  need(r.ok)
  return r.json()
 }
 async fetch(){
  let state=await this.s.get('meta')
  if(!state){
   state={start:now(),planned:169,periodSeconds:hour,mode:'maintainer-controlled',signer:identity()}
   await this.s.put('meta',state)
  }
  if(!state.end&&!state.repairArmed&&(await this.s.get('sample-000'))?.ok===false){
   state.repairArmed=true
   state.planned=170
   await this.s.put('meta',state)
   await this.s.setAlarm(Date.now()+5000)
  }
  if(!await this.s.getAlarm()&&!state.end)await this.s.setAlarm(Date.now()+5000)
  const {signer,...safe}=state
  const samples=[...(await this.s.list({prefix:'sample-'})).values()]
  const latest=await this.s.get('proof')||[]
  const correction=await this.s.get('correction')||null
  const missed=Math.max(0,Math.min(state.planned,Math.floor((now()-state.start-120)/hour)+1)-samples.length)
  const lastModel=await this.s.get('last-model')||null
  const data={...safe,samples,latest,lastModel,correction,missed,passed:samples.filter(s=>s.ok).length,failed:samples.filter(s=>!s.ok).length}
  return response(issue(signer,{op:'study',node:signer.pub,time:now(),data:JSON.stringify(data)}))
 }
 async alarm(){
  const meta=await this.s.get('meta')
  if(!meta||meta.end)return
  const corrective=meta.repairArmed&&!await this.s.get('correction')
  const index=Math.min(meta.planned-1,Math.floor((now()-meta.start)/hour)),key=corrective?'correction':'sample-'+String(index).padStart(3,'0')
  const start=Date.now()
  await this.s.setAlarm(Math.max(start+60000,(meta.start+(index+1)*hour)*1000))
  if(index===meta.planned-2){
   const first=await this.s.get('sample-001')
   if(first)await this.s.setAlarm(1000*(Math.max(meta.start+hour,first.at)+(meta.planned-2)*hour+2))
  }
  if(await this.s.get(key))return
  const sample={index,at:now(),ok:false,corrective:!!corrective}
  try{
   const all=async fn=>Promise.all(cohort.map((name,i)=>this.call(name,fn(i))))
   const nodes=await all(()=>({op:'public'})),keys=nodes.map(x=>x.node)
   need(new Set(keys).size===3)
   if(!meta.nodes){
    await all(i=>({op:'provision',peers:keys.filter(x=>x!==keys[i])}))
    meta.nodes=nodes
    await this.s.put('meta',meta)
   }
   need(JSON.stringify(nodes)===JSON.stringify(meta.nodes))
   const dir=index%2===0?1:2
   const out=await all(i=>({op:'send',peer:keys[(i+dir)%3],incident:index%12===0?(i%2?'retry':'replay'):null}))
   sample.sent=out.length
   const received=(await all(()=>({op:'answer'}))).flat()
   sample.declined=received.filter(x=>x.declined).length
   const records=(await all(()=>({op:'collect'}))).flat()
   const ids=records.map(t=>verifyRecord(t,this.env.PIN||site))
   sample.confirmed=out.filter(x=>ids.includes(x.id)).length
   need(out.every(x=>ids.includes(x.id)),422)
   const proof=records.filter(t=>out.some(x=>x.id===t.request.p.nonce))
   need(proof.length===3)
   await this.s.put('proof',proof)
   if(index%12===0)await this.s.put('last-model',proof)
   sample.confirmed=proof.length
   sample.model=index%12===0
   sample.ok=true
  }catch(e){sample.error=e.status||'incomplete'}
  sample.elapsedMs=Date.now()-start
  await this.s.put(key,sample)
  if(index===meta.planned-1&&!corrective){meta.end=now();await this.s.put('meta',meta);await this.s.deleteAlarm()}
 }
}
