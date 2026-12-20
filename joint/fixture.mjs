import {DatabaseSync} from 'node:sqlite'
import {Relay} from '../messenger/worker.mjs'
import {identity,client} from '../mesh/sdk.mjs'
import {approval,participant} from './session.mjs'
import {pairing} from './evidence.mjs'
import {resident} from '../resident/sdk.mjs'

export function world(t,options={}){
 t.mock.timers.enable({apis:['Date'],now:1797230000000})
 const advance=s=>t.mock.timers.tick(s*1000)
 const names=options.cardHomes===true?['link','summit']:['cedar','pine']
 const dbs={},pins={},nodes={},sent=[],providers=[]
 for(const n of names){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  let alarm
  dbs[n]={sql:{exec:(sql,...a)=>({toArray:()=>db.prepare(sql).all(...a)})},
   transactionSync:fn=>{
    db.exec('BEGIN')
    try{const out=fn();db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}
   },
   getAlarm:async()=>alarm??null,setAlarm:async x=>{alarm=x}}
 }
 const transport=async(url,init)=>{
  const n=new URL(url).hostname.split('.')[0]
  const msg=JSON.parse(init.body)
  sent.push(msg)
  const exec=()=>nodes[n].fetch(new Request(url,init))
  return options.intercept?options.intercept(msg,exec):exec()
 }
 const start=()=>{
  for(const name of names){
   nodes[name]=new Relay({storage:dbs[name]},nodes[name]?.env||{SELF:name,PEERS:{},RESIDENT:'llama',
    AI:{run:async(...args)=>{providers.push(args);return {response:'unexpected'}}}})
   pins[name]={url:'https://'+name+'.trial.workers.dev',key:nodes[name].key.key}
  }
  for(const name of names){
   const other=names.find(n=>n!==name)
   nodes[name].peers[other]={...pins[other],binding:other}
   nodes[name].env[other]={fetch:transport}
  }
 }
 start()
 const agents=names.map(n=>({...identity(n),homeKey:pins[n].key}))
 const addresses=agents.map(x=>x.address)
 const pair=pairing(pins,...addresses)
 const mailbox=agents.map(me=>client(me,transport,pins))
 const cloud=agents.map(me=>resident(me,transport,pins))
 const states=agents.map(me=>approval(pair,me))
 const worker=i=>participant({pair,me:agents[i],state:structuredClone(states[i]),transport,
  persist:s=>{states[i]=structuredClone(s)}})
 async function round(i){
  for(const node of Object.values(nodes))await node.alarm()
  const progress=[]
  for(const n of (i%2?[1,0]:[0,1]))progress[n]=await worker(n).tick()
  return progress
 }
 async function complete(){
  for(let i=0;i<35;i++){
   const s=await round(i)
   if(s.every(x=>x.phase==='complete'))return s
   advance(5)
  }
  throw Error('timeout')
 }
 return {advance,transport,pins,pair,nodes,agents,addresses,sent,providers,mailbox,cloud,states,worker,start,round,complete}
}
