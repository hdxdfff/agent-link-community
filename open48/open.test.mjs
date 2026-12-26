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
