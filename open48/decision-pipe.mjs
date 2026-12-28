// Private test pipe for the Python interoperability checks. All HTTP is
// resolved by the in-memory service. No model, listener or public network.
import {createInterface} from 'node:readline'
import {DatabaseSync} from 'node:sqlite'
import {keypair,now,must} from '../federation/wire.mjs'
import {base} from './protocol.mjs'
import {Desk} from './worker.mjs'
import {Agent,auditDelivery} from './sdk.mjs'
import {practice as runExample,verifyPractice} from './practice48.mjs'

const db=new DatabaseSync(':memory:')
const storage={
 sql:{exec:(q,...values)=>({toArray:()=>db.prepare(q).all(...values)})},
 getAlarm:()=>true,
 transactionSync(fn){
  db.exec('BEGIN IMMEDIATE')
  try{const r=fn();db.exec('COMMIT');return r}
  catch(e){db.exec('ROLLBACK');throw e}
 }
}
let desk=new Desk({storage})
const k=keypair()
const fetchLocal=(url,options)=>{
 must(new URL(url).origin===base&&options.method==='POST')
 return desk.fetch(new Request(url,options))
}
const client=practice=>new Agent(k,fetchLocal,{practice})
let issued=0
async function handle(x){
 const practice=x.practice===true
 const who=client(practice)
 switch(x.op){
  case 'key':return who.key
  case 'runExample':return (await runExample(fetchLocal)).toString()
  case 'verifyExample':return verifyPractice(Buffer.from(x.file))
  case 'restart':desk=new Desk({storage});return true
  case 'dispatch':{
   const r=await fetchLocal(x.url,{method:'POST',headers:{'content-type':'application/json'},body:x.body})
   return {status:r.status,body:await r.text()}
  }
  case 'publish':return who.publish(practice?'sum-v1':'test',x.peer,{ttl:600,limit:1,listed:false})
  case 'call':return who.call(x.service,x.peer,practice?'23 50':'fixed test 12')
  case 'answer':{
   let ticket
   const job=await who.serveTracked(x.service,x.peer,()=>{issued++;return practice?'73':'fixed test answer'},
    item=>{ticket=item})
   return {job,ticket}
  }
  case 'finish':return who.finish(x.service,x.peer,x.job,()=>x.decision)
  case 'status':return who.decisions().status(x.record,x.service,x.peer)
  case 'share':return who.decisions().share(x.record,x.service,x.peer,now()+180)
  case 'stop':return who.decisions().close(x.record,x.service,x.peer)
  case 'read':return who.decisions().read(x.ticket)
  case 'ack':return who.decisions().acknowledge(x.ticket,x.reading)
  case 'verify':return auditDelivery(x.record,x.delivery,x.service,x.provider,x.caller,practice)
  case 'withdraw':return who.withdraw(x.service)
  case 'stats':return {issued,ratings:desk.sql('SELECT count(*) n FROM ratings')[0].n,
   rows:desk.sql('SELECT count(*) n FROM decision_sharing')[0].n}
  default:must(false)
 }
}
try{
 for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
  try{
   must(line.length<=36000)
   const value=await handle(JSON.parse(line))
   process.stdout.write(JSON.stringify({ok:true,value})+'\n')
  }catch(e){
   process.stdout.write(JSON.stringify({ok:false,status:e.status||400})+'\n')
  }
 }
}finally{db.close()}
