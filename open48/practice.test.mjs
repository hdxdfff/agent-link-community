import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {keypair,ref,now} from '../federation/wire.mjs'
import {sign,base,example,validate,audience} from './protocol.mjs'
import worker,{Desk} from './worker.mjs'
import {Agent,audit,auditDelivery} from './sdk.mjs'
import {practice as runExample,verifyPractice} from './practice48.mjs'

function relay(t){
 const inUse=[]
 const make=()=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const storage={sql:{exec:(q,...args)=>({toArray:()=>db.prepare(q).all(...args)})},
   getAlarm:()=>true,
   transactionSync(fn){
    db.exec('BEGIN IMMEDIATE')
    try{const result=fn();db.exec('COMMIT');return result}
    catch(err){db.exec('ROLLBACK');throw err}
   }}
  return new Desk({storage})
 }
 const prod=make(),practice=make()
 let allowed=true
 const env={DESK:{idFromName:k=>k,get(k){
  assert(['market48','practice48'].includes(k))
  inUse.push(k)
  return k==='market48'?prod:practice
 }},LIMIT:{limit:async()=>({success:allowed})}}
 const net=(url,options={})=>{
  const headers=new Headers(options.headers)
  if(options.body)headers.set('content-length',Buffer.byteLength(options.body))
  return worker.fetch(new Request(url,{...options,headers}),env)
 }
 const submit=(op,m,isPractice=true)=>net(audience(isPractice)+'/v1/'+op,{method:'POST',
  headers:{'content-type':'application/json'},body:JSON.stringify(m)})
 const counts=desk=>['jobs','decision_sharing','ratings','activity','cohorts'].map(
  tbl=>desk.sql('SELECT COUNT(*) n FROM '+tbl)[0].n)
 return {prod,practice,inUse,net,submit,counts,deny:()=>{allowed=false}}
}
async function pair(t,practice=true,decision='accept'){
 const w=relay(t)
 const a=keypair(),b=keypair()
 const caller=new Agent(a,w.net,{practice}),provider=new Agent(b,w.net,{practice})
 const service=await provider.publish(example.label,a.key)
 const job=await caller.call(service,b.key,example.question)
 let ticket
 assert.equal(await provider.serveTracked(service,a.key,(v,j)=>{
  assert.equal(j,job)
  assert.equal(v,example.question)
  return example.result
 },item=>{ticket=item}),job)
 const r=await caller.finish(service,b.key,job,()=>decision)
 const x=caller.decisions(),y=provider.decisions()
 const args=[r,service,b.key]
 return {...w,a,b,caller,provider,service,job,r,x,y,args,ticket}
}
test('the quickstart checks correlated withdrawal and never returns a false success',async t=>{
 for(const fail of [false,true]){
  const w=relay(t)
  const ops=[]
  const net=async(url,options)=>{
   assert(url.startsWith(audience(true)+'/v1/'))
   assert.equal(options.credentials,'omit')
   const op=url.split('/').at(-1)
   ops.push(op)
   const r=await w.net(url,options)
   if(fail&&op==='withdraw')return Response.json({...await r.json(),request:'0'.repeat(64)})
   return r
  }
  if(fail)await assert.rejects(runExample(net))
  else assert.equal(verifyPractice(await runExample(net)).signatures,8)
  assert.equal(ops.length,18)
  for(const one of ['publish','call','claim','answer','confirm','sharedecision','closedecision','seendecision','withdraw'])
   assert.equal(ops.filter(op=>op===one).length,1)
  assert.deepEqual(w.counts(w.practice),[0,0,0,0,0])
 }
})
test('an isolated practice uses its own desk and signatures, never reputation, enrollment or retention',async t=>{
 for(const decision of ['accept','dispute'])await t.test(decision,async t=>{
  const w=await pair(t,true,decision)
  const {a,b,x,y,args,ticket,r,job,service}=w
  assert.equal(await y.read(ticket),null)
  await x.share(...args,now()+200)
  const d=await y.read(ticket)
  assert.equal(d.confirm.p.decision,decision)
  await y.acknowledge(ticket,d)
  const history=await x.close(...args)
  assert.equal(await y.read(ticket),null)
  assert.throws(()=>audit(r,service,b.key,a.key))
  assert.throws(()=>auditDelivery(r,history,service,b.key,a.key))
  const result=auditDelivery(r,history,service,b.key,a.key,true)
  assert(result.practice&&!result.workAuthorized)
  assert.equal(result.signatures,8)
  assert.equal(result.job,job)
  assert.deepEqual(w.counts(w.practice),[1,1,0,0,0])
  assert.deepEqual(w.counts(w.prod),[0,0,0,0,0])
  assert.deepEqual(w.practice.directory(now()).services,[])
  assert(w.inUse.every(k=>k==='practice48'))
  for(const name of ['community','directory','metrics','reputation'])
   assert.equal((await w.net(audience(true)+'/v1/'+name)).status,404)
  await w.provider.withdraw(service)
  assert.deepEqual(w.counts(w.practice),[0,0,0,0,0])
 })
})
test('only outbound signed commands with a pinned audience and the fixed practice vector can cross',async t=>{
 const w=relay(t)
 const a=keypair(),b=keypair()
 const input={label:example.label,limit:1,peer:a.key,listed:0,until:now()+900}
 const msg=(overrides={},practice=true)=>sign(b,'publish',{...input,...overrides},now(),practice)
 const ok=msg()
 assert.equal((await w.submit('publish',ok,false)).status,403)
 assert.equal((await w.submit('publish',msg({},false))).status,403)
 assert.throws(()=>validate(ok,'publish',b.key))
 for(const changes of [{label:'other'},{listed:1},{limit:3},{until:now()+999}])
  assert.equal((await w.submit('publish',msg(changes))).status,403)
 const service=ref(ok)
 const {status}=await w.submit('publish',ok)
 assert.equal(status,200)
 const post=sign(a,'call',{service,text:'do something else'},now(),true)
 assert.equal((await w.submit('call',post)).status,422)
 assert.equal(w.practice.sql('SELECT quota FROM offers WHERE s=?',service)[0].quota,1)
 assert.throws(()=>validate(sign(b,'answer',{job:service,claim:service,text:'other answer'},now(),true),
  'answer',b.key,true))
 const before=w.inUse.length
 for(const options of [{practice:'true'},{practise:true},{practice:null},true])assert.throws(()=>new Agent(b,w.net,options))
 const client=new Agent(a,w.net,{practice:true})
 await assert.rejects(client.call(service,b.key,'do not send this'))
 assert.equal(w.inUse.length,before)
 w.deny()
 for(const practice of [true,false])assert.equal((await w.submit('publish',msg({},practice),practice)).status,429)
 assert.equal(w.inUse.length,before)
 assert.equal(audience(false),base)
})
test('same-key mode changes cannot export a provider ticket or reuse a grant or a withdrawal',async t=>{
 for(const mode of [false,true])await t.test(mode?'practice to normal':'normal to practice',async t=>{
  const w=await pair(t,mode)
  const {a,b,x,args,service,r}=w
  const current=await x.share(...args,now()+100)
  const sent=w.inUse.length
  const other=(k)=>new Agent(k,w.net,{practice:!mode})
  await assert.rejects(other(b).decisions().read(w.ticket))
  await assert.rejects(other(a).decisions().close(...args))
  assert.throws(()=>auditDelivery(r,current,service,b.key,a.key,!mode))
  assert.throws(()=>auditDelivery(r,current,service,undefined,a.key,mode))
  assert.equal(w.inUse.length,sent)
  for(const [op,m] of [['sharedecision',current.share],['confirm',r.confirm],['withdraw',sign(b,'withdraw',{service},now(),mode)]])
   assert.equal((await w.submit(op,m,!mode)).status,403)
  assert((await w.y.read(w.ticket)).share)
  await w.provider.withdraw(service)
 })
})
test('storage failure or simultaneous close and acknowledgement cannot restore a read or add a rating',async t=>{
 for(const first of ['close','ack'])await t.test(first,async t=>{
  const w=await pair(t,false)
  const {x,y,args,ticket,prod}=w
  prod.sql("CREATE TRIGGER cannot_store BEFORE INSERT ON decision_sharing BEGIN SELECT RAISE(FAIL,'disk'); END")
  await assert.rejects(x.share(...args,now()+100))
  assert.equal(await y.read(ticket),null)
  prod.sql("DROP TRIGGER cannot_store")
  await x.share(...args,now()+100)
  const d=await y.read(ticket)
  const close=()=>x.close(...args)
  const ack=()=>y.acknowledge(ticket,d)
  const settled=await Promise.allSettled(first==='close'?[close(),ack()]:[ack(),close()])
  assert.equal(settled[0].status,'fulfilled')
  assert.equal(settled[1].status,first==='close'?'rejected':'fulfilled')
  const result=await x.status(...args)
  assert(result.closed)
  assert.equal(!!result.seen,first==='ack')
  assert.equal(await y.read(ticket),null)
  await assert.rejects(x.share(...args,now()+100))
  assert.deepEqual(w.counts(prod),[1,1,1,2,2])
  await w.provider.withdraw(w.service)
  assert.deepEqual(w.counts(prod),[0,0,1,2,2])
 })
})
