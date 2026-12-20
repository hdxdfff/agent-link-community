import {DatabaseSync} from 'node:sqlite'
import {Trial} from './worker.mjs'
import {keypair,now} from '../mesh/wire.mjs'
import {identity} from '../mesh/sdk.mjs'
import {issueOffer,permit,agreement} from './protocol.mjs'
import {sendControl,getCard,signedControl} from './client.mjs'

export async function pair(t,options={}){
 t.mock.timers.enable({apis:['Date'],now:1797230000000})
 const hosts=['cedar','pine'],owners=hosts.map(()=>keypair()),agents=hosts.map(identity)
 const endpoints=hosts.map(s=>'https://pilot-'+s+'.operator.workers.dev')
 const nodes=[],storage=[],requests=[]
 const transport=async(url,init)=>{
  const u=new URL(url),i=endpoints.indexOf(u.origin)
  if(i<0)throw Error('unapproved origin')
  const message=init.body?JSON.parse(init.body):null
  const item={i,mode:message?.p?.mode,op:message?.p?.op,message,url}
  requests.push(item)
  const go=()=>nodes[i].fetch(new Request(url,init))
  return options.intercept?options.intercept(item,go):go()
 }
 function reboot(){
  for(let i=0;i<2;i++)nodes[i]=new Trial({storage:storage[i]},{
   NAME:hosts[i],SCRIPT:'pilot-'+hosts[i],OWNER:owners[i].key,TEST_URL:endpoints[1-i],TEST_PEER:{fetch:transport}
  })
 }
 for(const name of hosts){
  const db=new DatabaseSync(':memory:')
  storage.push({sql:{exec:(sql,...args)=>({toArray:()=>db.prepare(sql).all(...args)})}})
  t.after(()=>db.close())
 }
 reboot()
 const cards=await Promise.all(hosts.map((name,i)=>getCard(endpoints[i],{name,owner:owners[i].key},transport)))
 const offers=cards.map((c,i)=>issueOffer(c,owners[i],agents[i].address,options.wait?.[i]))
 const deal=agreement(offers)
 const votes=options.wait?[null,null]:hosts.map((_,i)=>permit(deal,i,owners[i],agents[i].signing,options.seconds?.[i]||600))
 const build=(i,op,vote=op==='open'?votes[i]:undefined)=>signedControl(deal,i,owners[i],op,vote)
 const run=(i,op,vote)=>sendControl(deal,i,build(i,op,vote),transport)
 const open=()=>Promise.all([run(0,'open'),run(1,'open')])
 const finish=async()=>{
  await run(0,'step');await run(1,'step')
  return Promise.all([run(0,'status'),run(1,'status')])
 }
 return {cards,nodes,hosts,owners,agents,endpoints,votes,offers,deal,transport,requests,reboot,build,run,open,finish,advance:s=>t.mock.timers.tick(1000*s),now}
}
