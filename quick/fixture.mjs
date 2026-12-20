import {DatabaseSync} from 'node:sqlite'
import {Relay} from '../messenger/worker.mjs'
import {json} from '../mesh/worker.mjs'
import {identity} from '../mesh/agent.mjs'
import {keypair} from '../mesh/wire.mjs'
import {PublicCheck} from './worker.mjs'
import {visitor} from './client.mjs'
export function world(t,intercept){
 t.mock.timers.enable({apis:['Date'],now:1797230000000})
 const advance=s=>t.mock.timers.tick(s*1000)
 const profile={},nodes={},dbs={},env={},sent=[]
 for(const n of ['link','summit']){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  env[n]={SELF:n,PEERS:{}}
  let alarm
  dbs[n]={sql:{exec:(sql,...a)=>({toArray:()=>db.prepare(sql).all(...a)})},
   transactionSync:fn=>{db.exec('BEGIN');try{const z=fn();db.exec('COMMIT');return z}catch(e){db.exec('ROLLBACK');throw e}},
   getAlarm:async()=>alarm??null,setAlarm:async x=>{alarm=x}}
 }
 let official
 const transport=async(url,init)=>{
  const n=new URL(url).hostname.split('.')[0]
  const msg=JSON.parse(init.body);sent.push(msg)
  const exec=async()=>{
   if(n==='summit'&&url.endsWith('/v1/public-check')){
    try{return json(await official.command(msg))}
    catch(e){if(!e.status)throw e;return json({},e.status)}
   }
   return nodes[n].fetch(new Request(url,init))
  }
  return intercept?intercept(msg,exec):exec()
 }
 const start=()=>{
  for(const n of ['link','summit']){
   nodes[n]=new Relay({storage:dbs[n]},env[n])
   profile[n]={url:'https://'+n+'.controlled.workers.dev',key:nodes[n].key.key}
  }
  for(const n of ['link','summit']){
   const other=n==='link'?'summit':'link'
   nodes[n].peers[other]={...profile[other],binding:other}
   nodes[n].env[other]={fetch:transport}
  }
  official=new PublicCheck(nodes.summit,profile)
  nodes.summit.beforePut=input=>official.beforePut(input.msg.p)
 }
 start()
 const me={...identity('link'),homeKey:profile.link.key},owner=keypair(),state={}
 const visit=()=>visitor({me,owner,profile,state,transport,persist:()=>{}})
 const run=async()=>{
  const log=[]
  for(let i=0;i<7;i++){
   const p=await visit().step()
   log.push(p)
   if(p.phase==='complete')return log
   advance(3);start()
  }
  throw Error('blocked')
 }
 return {profile,nodes,sent,advance,start,visit,run,me,owner,state,transport,official:()=>official}
}
