import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {Desk} from './worker.mjs'
import {keypair,ref,now} from '../federation/wire.mjs'
import {audit,sign,retention,day} from './protocol.mjs'
import {Agent} from './sdk.mjs'
function fixture(t){
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const ctx={storage:{sql:{exec:(q,...a)=>({toArray:()=>db.prepare(q).all(...a)})},
  getAlarm:()=>true,transactionSync:f=>{
   db.exec('begin')
   try{const v=f();db.exec('commit');return v}catch(e){db.exec('rollback');throw e}
  }}}
 let desk=new Desk(ctx)
 const transport=(url,opts)=>desk.fetch(new Request(url,opts))
 const caller=keypair(),provider=keypair()
 return {desk,caller,provider,restart:()=>{desk=new Desk(ctx)},a:new Agent(caller,transport),b:new Agent(provider,transport)}
}
test('public listing is opt-in, hides caller, never grants strangers permission',async t=>{
 const {desk,a,b,provider}=fixture(t)
 const s=await b.publish('stats',a.key)
 assert.equal(desk.directory(now()).services.length,0)
 const id=await b.publish('stats',a.key,{listed:true})
 const dir=desk.directory(now())
 assert(!JSON.stringify(dir).includes(a.key))
 assert.equal(dir.services[0].id,id)
 for(const x of [keypair(),provider])assert.throws(()=>desk.handle('call',sign(x,'call',{service:id,text:'x'})))
 await assert.rejects(a.withdraw(s))
 await assert.rejects(b.publish('sum',a.key,{ttl:86401}))
 await assert.rejects(b.publish('sum',a.key,{limit:11}))
})
test('withdrawal receipts identify the exact signed request and grant after a lost reply',async t=>{
 const {desk,a,b,provider,caller}=fixture(t)
 const service=await b.publish('stats',a.key,{listed:true})
 const other=await b.publish('echo',a.key,{listed:true})
 await a.call(service,b.key,'fixture')
 assert.throws(()=>desk.handle('withdraw',sign(caller,'withdraw',{service})))
 const revoke=()=>sign(provider,'withdraw',{service})
 const one=revoke(),two=revoke()
 for(const m of [one,one,two])assert.deepEqual(desk.handle('withdraw',m),{withdrawn:true,service,request:ref(m)})
 assert.notEqual(ref(one),ref(two))
 assert.equal(desk.sql('SELECT count(*) n FROM jobs WHERE s=?',service)[0].n,0)
 assert.deepEqual(desk.directory(now()).services.map(s=>s.id),[other])
 assert.throws(()=>desk.handle('lookup',sign(caller,'lookup',{service})))
 assert.ok(desk.handle('lookup',sign(caller,'lookup',{service:other})).offer)
})
test('offline pickup after restart, delivery signature and non-duplicating evidence',async t=>{
 const {desk,a,b,caller,restart}=fixture(t)
 const s=await b.publish('echo-v1',a.key)
 const job=await a.call(s,b.key,'测量🎯')
 await assert.rejects(a.call(s,b.key,'other'))
 assert.equal(await a.finish(s,b.key,job,()=>assert.fail()),null)
 restart()
 let n=0
 const task=()=>b.serveOnce(s,a.key,x=>{n++;return x})
 await Promise.allSettled([task(),task()])
 assert.equal(n,1)
 const r=await a.finish(s,b.key,job,(v,q)=>v===q?'accept':'dispute')
 assert.equal(audit(r,s,b.key,a.key).result,'测量🎯')
 assert.deepEqual(await a.finish(s,b.key,job,()=>assert.fail()),r)
 assert.equal(desk.reputation(b.key,'echo-v1',Math.floor(now()/day)).accepted,1)
 for(const part of ['call','offer','answer','confirm','claim']){
  const x=structuredClone(r);x[part].p.at++
  assert.throws(()=>audit(x,s,b.key,a.key))
 }
 const bad=sign(caller,'read',{job})
 desk.handle('read',bad)
 assert.throws(()=>desk.handle('read',bad))
})
test('withdrawal and cancellation prevent dispatch and a delayed answer',async t=>{
 const {a,b}=fixture(t)
 const s=await b.publish('data',a.key,{limit:2})
 await a.cancel(await a.call(s,b.key,'x'))
 assert.equal(await b.serveOnce(s,a.key,()=>assert.fail()),null)
 const job=await a.call(s,b.key,'y')
 await assert.rejects(b.serveOnce(s,a.key,async()=>{await a.cancel(job);return 'late'}))
 await b.withdraw(s)
 await assert.rejects(a.lookup(s,b.key))
 const other=await b.publish('sum',a.key)
 await a.call(other,b.key,'hello');await b.withdraw(other)
 await assert.rejects(b.serveOnce(other,a.key,()=>assert.fail()))
})
test('repeated publish cannot re-enable a revoked grant, replay does not burn quota twice',t=>{
 const {desk,provider,caller}=fixture(t)
 const p=sign(provider,'publish',{label:'calc',peer:caller.key,listed:1,limit:1,until:now()+60})
 const {service}=desk.handle('publish',p)
 const q=sign(caller,'call',{service,text:'go'})
 const r=desk.handle('call',q)
 assert.deepEqual(desk.handle('call',q),r)
 assert.throws(()=>desk.handle('call',q,now()+70))
 assert.throws(()=>desk.handle('call',sign(caller,'call',{service,text:'go'},now()-130)))
 desk.handle('withdraw',sign(provider,'withdraw',{service}))
 assert.throws(()=>desk.handle('publish',p))
})
test('disputes do not become successful delivery or retention',async t=>{
 const {a,b,desk}=fixture(t)
 const s=await b.publish('sum',a.key)
 const j=await a.call(s,b.key,'3')
 await b.serveOnce(s,a.key,()=> '7')
 await a.finish(s,b.key,j,()=> 'dispute')
 const d=Math.floor(now()/day)
 assert.deepEqual(desk.reputation(b.key,'sum',d),{accepted:0,acceptingKeys:0,disputed:1})
 assert.equal(desk.sql('SELECT * FROM activity').length,0)
 desk.prune(now()+31*day)
 assert.equal(desk.sql('SELECT * FROM jobs').length,0)
 assert.equal(desk.sql('SELECT * FROM ratings').length,0)
})
test('only completed UTC days can contribute to retention',()=>{
 const data=[{who:'x',d:1},{who:'x',d:2},{who:'x',d:8},{who:'y',d:1},{who:'z',d:9}]
 assert.equal(retention(data,8).d7.pct,null)
 assert.deepEqual(retention(data,9).d7,{eligible:2,returned:1,pct:50})
})

test('community counts verified, unexpired members only and separates pairs from ownership',async t=>{
 const {desk,a,b}=fixture(t)
 const s=await b.publish('checked',a.key),j=await a.call(s,b.key,'x')
 await b.serveOnce(s,a.key,x=>x)
 await a.finish(s,b.key,j,()=> 'accept')
 const t0=now(),m={at:t0,available:true,rows:[a,b].map(x=>({key:x.key,expires:t0+120,reviewed:true}))}
 const c=desk.community(m,t0)
 assert.equal(c.retention.keys,2);assert.equal(c.crossKeyAcceptances,1);assert.equal(c.distinctPairs,1)
 assert.equal(c.independentOperators,null)
 m.rows[0].reviewed=false
 assert.equal(desk.community(m,t0).distinctPairs,0)
 assert.equal(desk.community({...m,partial:true},t0).reviewed,null)
 assert.equal(desk.community(m,t0+121).reviewed,0)
})

function stopCase(t,{claim=false,queue=true}={}){
 const f=fixture(t),{caller,provider}=f
 const offer=sign(provider,'publish',{label:'sealed50-sdk-agent',peer:caller.key,limit:3,until:now()+300,listed:0})
 const {service}=f.desk.handle('publish',offer)
 const call=sign(caller,'call',{service,text:'arbitrary synthetic text'}),job=ref(call)
 if(queue)f.desk.handle('call',call)
 const accept=sign(provider,'claim',{job})
 if(claim)f.desk.handle('claim',accept)
 const commands={
  stop:()=>sign(caller,'stop',{service,job}),
  read:()=>sign(caller,'read',{job}),
  answer:()=>sign(provider,'answer',{job,claim:ref(accept),text:'late reply'}),
  working:()=>sign(provider,'working',{job,claim:ref(accept)}),
  noticed:stop=>sign(provider,'noticed',{job,claim:ref(accept),stop:ref(stop)})}
 return {...f,job,call,service,accept,...commands}
}
test('a cancelled packet that never arrived cannot be admitted after restart or use quota',async t=>{
 const {a,b,service,desk,restart,stop,call}=stopCase(t,{queue:false})
 const first=stop()
 assert.deepEqual(desk.handle('stop',first),{state:'blocked',cancelled:true,stop:first})
 restart()
 const x=await a.send('stop',stop())
 assert.equal(x.state,'blocked')
 assert.deepEqual(x.stop,first)
 await assert.rejects(a.send('call',call),e=>e.status===410)
 assert.equal((await a.lookup(service,b.key)).remaining,3)
 assert.equal(await b.serveOnce(service,a.key,()=>assert.fail()),null)
 const another=await a.call(service,b.key,call.p.text)
 assert.notEqual(another,ref(call))
 assert.equal((await a.lookup(service,b.key)).remaining,2)
})
test('pre-admission stop is scoped by service and designated caller, bounded and pruned',t=>{
 const {desk,caller,provider,service,job,call}=stopCase(t,{queue:false})
 const other=keypair()
 const alt=desk.handle('publish',sign(provider,'publish',{label:'demo',peer:other.key,limit:3,until:now()+300,listed:0})).service
 for(const key of [provider,other,keypair()])assert.throws(()=>desk.handle('stop',sign(key,'stop',{service,job})))
 const signed=sign(caller,'stop',{service,job})
 signed.p.job='1'.repeat(64)
 assert.throws(()=>desk.handle('stop',signed))
 for(let i=0;i<10;i++)desk.handle('stop',sign(other,'stop',{service:alt,job:i?String(i).repeat(64):job}))
 assert.throws(()=>desk.handle('stop',sign(other,'stop',{service:alt,job:'f'.repeat(64)})),e=>e.status===429)
 assert.deepEqual(desk.handle('call',call),{job})
 assert.equal(desk.handle('stop',sign(other,'stop',{service:alt,job})).state,'blocked')
 assert.equal(desk.handle('read',sign(caller,'read',{job})).state,'queued')
 desk.prune(now()+301)
 assert.deepEqual(desk.sql('SELECT * FROM barriers'),[])
})
test('cancellation on a queued job is terminal without a claim or provider notice',t=>{
 const {desk,call,job,stop,read,accept,working}=stopCase(t)
 const cancellation=stop()
 const state=desk.handle('stop',cancellation)
 assert.equal(state.cancelled,true)
 assert.equal(state.claim,undefined)
 assert.throws(()=>desk.handle('claim',accept))
 assert.throws(()=>desk.handle('call',call))
 assert.throws(()=>desk.handle('working',working()))
 const seen=desk.handle('read',read())
 assert.equal(seen.state,'cancelled')
 assert.equal(seen.stop.p.job,job)
 assert.ok(!seen.noticed)
})
test('only the original provider can observe its own claim and acknowledge the exact signed stop',async t=>{
 const {a,b,caller,provider,desk,job,working,answer,noticed,stop,read,accept,restart}=stopCase(t,{claim:true})
 const poll=working()
 assert.deepEqual(await b.send('working',poll),{state:'claimed',request:ref(poll)})
 await assert.rejects(b.send('working',poll))
 for(const author of [caller,keypair()])assert.throws(()=>desk.handle('working',sign(author,'working',{job,claim:ref(accept)})))
 assert.throws(()=>desk.handle('noticed',noticed(stop())))
 const intent=stop()
 const s=await a.send('stop',intent)
 assert.deepEqual(s.stop,intent)
 assert.deepEqual(s.claim,accept)
 assert.ok(!s.noticed)
 restart()
 const seen=await b.send('working',working())
 assert.equal(seen.state,'cancelled')
 assert.deepEqual(seen.stop,intent)
 assert.ok(!JSON.stringify(seen).includes('arbitrary synthetic text'))
 await assert.rejects(b.send('answer',answer()))
 await assert.rejects(b.send('noticed',noticed(stop())))
 await assert.rejects(a.send('noticed',sign(caller,'noticed',{job,claim:ref(accept),stop:ref(intent)})))
 assert.throws(()=>desk.handle('working',sign(provider,'working',{job,claim:'a'.repeat(64)})))
 const n=noticed(intent)
 assert.deepEqual(await b.send('noticed',n),{noticed:n})
 restart()
 assert.deepEqual(await b.send('noticed',noticed(intent)),{noticed:n})
 const again=await a.send('stop',stop())
 assert.deepEqual(again.noticed,n)
 assert.deepEqual(again.stop,intent)
 const review=await a.send('read',read())
 assert.deepEqual(review.noticed,n)
 assert.deepEqual(review.stop,intent)
 assert.deepEqual(Object.keys(review.record).sort(),['call','offer'])
 assert.equal(review.state,'cancelled')
})
test('an accepted result wins the race and cannot be reclassified as cancelled',t=>{
 const {desk,job,caller,stop,read,working,answer}=stopCase(t,{claim:true})
 const result=answer()
 desk.handle('answer',result)
 for(const state of ['answered','closed']){
  const response=desk.handle('stop',stop())
  assert.equal(response.cancelled,false)
  assert.equal(response.state,state)
  assert.deepEqual(response.record.answer,result)
  const after=desk.handle('read',read())
  assert.equal(after.state,state)
  assert.throws(()=>desk.handle('working',working()))
  if(state==='answered')desk.handle('confirm',sign(caller,'confirm',{job,answer:ref(result),decision:'accept'}))
 }
})
test('legacy cancels remain authoritative, withdrawal erases all work and barriers',t=>{
 const {caller,provider,service,job,desk,working,answer,stop}=stopCase(t,{claim:true})
 const legacy=sign(caller,'cancel',{job})
 assert.deepEqual(desk.handle('cancel',legacy),{cancelled:true})
 assert.deepEqual(desk.handle('stop',stop()).stop,legacy)
 assert.deepEqual(desk.handle('working',working()).stop,legacy)
 desk.handle('stop',sign(caller,'stop',{service,job:'5'.repeat(64)}))
 desk.handle('withdraw',sign(provider,'withdraw',{service}))
 assert.throws(()=>desk.handle('working',working()))
 assert.throws(()=>desk.handle('answer',answer()))
 assert.throws(()=>desk.handle('stop',stop()))
 assert.deepEqual(desk.sql('SELECT * FROM barriers'),[])
 assert.deepEqual(desk.sql('SELECT * FROM jobs'),[])
})
