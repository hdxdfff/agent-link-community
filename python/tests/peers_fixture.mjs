// Local stdio fixture. No listening ports, files, outbound HTTP or model calls.
import {createInterface} from 'node:readline'
import {DatabaseSync} from 'node:sqlite'
import service,{Relay} from '../../station/worker.mjs'
import {reviewPair} from '../../station/pair-wire.mjs'
import {access} from '../../station/access.mjs'
import {must} from '../../mesh/wire.mjs'
const emit=d=>process.stdout.write(JSON.stringify(d)+'\n')
const nodes={},pins={},dbs=[]
for(const name of ['lake','port']){
 const db=new DatabaseSync(':memory:')
 dbs.push(db)
 const sql={exec:(s,...args)=>({toArray:()=>db.prepare(s).all(...args)})}
 const storage={sql,getAlarm:async()=>null,setAlarm:async()=>{}}
 const env={SELF:name,PEERS:{},PRIVATE_STATION:'1',ACCESS:{},LIMIT:{limit:async()=>({success:true})}}
 const r=nodes[name]=new Relay({storage},env)
 env.MESH={idFromName:n=>n,get:()=>r}
 pins[name]={url:'https://al-'+name+'-c1d5f429514a.'+name+'-sandbox.workers.dev',key:r.key.key}
}
for(const [a,b] of [['lake','port'],['port','lake']]){
 nodes[a].peers[b]={...pins[b],binding:b}
 nodes[a].env[b]={fetch:(url,o)=>nodes[b].fetch(new Request(url,o))}
}
emit({pins,...reviewPair(pins)})
globalThis.fetch=async()=>{throw Error('No network')}
for await(const row of createInterface({input:process.stdin})){
 const q=JSON.parse(row)
 try{
  if(q.action==='clock'){
   const original=Date.now
   Date.now=()=>original()+q.seconds*1000
   emit({ok:true})
  }else if(q.action==='admit'){
   const scope=access(pins,q.request)
   nodes[q.name].env.ACCESS=scope
   emit({code:scope.code})
  }else if(q.action==='stop'){
   nodes[q.name].env.ACCESS.blocked=true
   emit({ok:true})
  }else if(q.action==='resume_fixture'){
   nodes[q.name].env.ACCESS.blocked=false
   emit({ok:true})
  }else if(q.action==='unpin'){
   delete nodes.port.peers.lake
   emit({ok:true})
  }else{
   const name=Object.keys(pins).find(n=>pins[n].url===q.base)
   must(name)
   const opts=q.data===null?{}:{method:'POST',body:q.data,headers:{'content-type':'application/json','content-length':String(Buffer.byteLength(q.data))}}
   const r=await service.fetch(new Request(q.base+q.path,opts),nodes[name].env)
   emit({status:r.status,text:await r.text()})
  }
 }catch{emit({status:400})}
}
for(const db of dbs)db.close()
