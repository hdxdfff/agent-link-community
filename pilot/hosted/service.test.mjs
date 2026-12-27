import {test} from 'node:test'
import assert from 'node:assert/strict'
import {check,ref,now,stamp,id,keypair} from '../../mesh/wire.mjs'
import {receiveSlot} from '../pickup.mjs'
import {visit} from '../protocol.mjs'
import {room} from './fixture.mjs'
import {policy,url,pair,verifyReply,inspectInvitation} from './policy.mjs'
import {quotas} from './service.mjs'

test('descriptor is signed by the relay and controller, neither alone can enable booking',async t=>{
 const w=room(t),a=w.person()
 for(const [open,change] of [[0,()=>{}],[0,()=>{w.env.BOOKINGS='open'}],
   [0,()=>{w.enable();w.env.EXPECTED_NODE=keypair().key}],[0,()=>{w.enable();w.env.EXPECTED_SERVICE=keypair().key}],[1,w.enable]]){
  change()
  const r=await w.fetch(url+'/v1/visit/info')
  assert.equal(r.status,200)
  const out=await r.json()
  assert.deepEqual(out.pin,w.pin)
  const p=check(out.info,w.pin.key,'trial.desk.info','at service url policy open')
  assert.equal(p.open,open)
  assert.equal(p.policy,policy)
  assert.equal(p.service,w.pin.owner)
  assert.equal(check(out.controller,w.pin.owner,'trial.desk.policy','info').info,ref(out.info))
  if(!open)assert.equal((await w.post(a.request())).status,503)
 }
 assert.equal(w.db.prepare('SELECT COUNT(*) n FROM bookings').get().n,0)
 const r=await a.send()
 assert.equal(r.until,now()+3600)
 w.boot()
 assert.deepEqual(r,await a.send())
})
test('two simultaneous independent visitors, identical retry and stale proposals',async t=>{
 const w=room(t),a=w.person(),b=w.person()
 w.enable()
 const [x,y,z]=await Promise.all([a.send(),b.send(),a.send()])
 assert.deepEqual(x,z)
 assert.notEqual(x.code,y.code)
 const da=pair(a.offer,x.offer,w.pin)
 assert.equal(w.db.prepare('SELECT COUNT(*) n FROM bookings').get().n,2)
 const ticket=await receiveSlot(da,1,a.owner,a.user.signing,x.code,w.fetch)
 assert.equal(inspectInvitation(da,ticket,x.until).until,x.until)
 assert.deepEqual(w.service().node.load(x.code).legs,[null,null])
 await assert.rejects(b.send('status',x.code),{status:403})
 await assert.rejects(b.send('withdraw',x.code),{status:403})
 const c=w.person(a.owner)
 await assert.rejects(c.send(),{status:409})
 const closed=await a.send('withdraw',x.code)
 assert.equal(closed.phase,'closed')
 assert.deepEqual(closed,await a.send('withdraw',x.code))
 await assert.rejects(a.send(),{status:410})
 assert.equal((await b.send('status',y.code)).phase,'active')
 const older=w.person()
 w.tick(900)
 await assert.rejects(older.send(),{status:410})
 assert.equal((await b.send()).until,y.until)
 w.tick(2700)
 const expired=await b.send('status',y.code)
 assert.equal(expired.phase,'expired')
 w.boot()
 assert.equal((await b.send('withdraw',y.code)).phase,'expired')
 w.tick(48*3600)
 await assert.rejects(b.send('status',y.code),{status:404})
 await assert.rejects(b.send(),{status:410})
})
test('only a fresh two-key request may reserve and a reply is bound to its exact request',async t=>{
 const w=room(t),a=w.person(),b=w.person()
 w.enable()
 const q=a.request(),other=b.request()
 for(const item of [
  {...q,offer:other.offer},{...q,agentProof:other.agentProof},{...q,request:other.request},
  {...q,op:'approve'},{...q,origin:url+'/path'},
  {...q,request:stamp(a.owner,'trial.desk',{...q.request.p,policy:'0'.repeat(64)})}]){
  const r=await w.post(item)
  assert.notEqual(r.status,200)
  assert.deepEqual(await r.json(),{error:'unavailable'})
 }
 assert.equal(w.db.prepare('SELECT COUNT(*) n FROM cases').get().n,0)
 const packet=await (await w.post(q)).json()
 const x=verifyReply(q,packet,w.pin)
 assert.equal(x.until,now()+3600)
 assert.equal((await w.post(q)).status,409)
 assert.throws(()=>verifyReply(other,packet,w.pin))
 assert.throws(()=>verifyReply(a.request(),packet,w.pin))
 assert.throws(()=>verifyReply(q,packet,{...w.pin,key:keypair().key}))
 w.tick(46)
 assert.equal((await w.post(other)).status,408)
 assert.throws(()=>verifyReply(q,packet,w.pin))
})
test('site limits and the SQLite reservation caps are separate, persistent and atomic',async t=>{
 const w=room(t)
 w.enable()
 const a=w.person()
 w.env.SOURCE={limit:async()=>({success:false})}
 assert.equal((await w.post(a.request())).status,429)
 w.env.SOURCE=w.env.TOTAL
 w.db.exec("CREATE TRIGGER stop BEFORE INSERT ON bookings BEGIN SELECT RAISE(ABORT,'local rollback'); END")
 await assert.rejects(a.send())
 w.db.exec('DROP TRIGGER stop')
 assert.equal(w.db.prepare('SELECT COUNT(*) n FROM cases').get().n,0)
 for(let i=0;i<quotas.perOperator;i++){
  const p=w.person(a.owner)
  const r=await p.send()
  await p.send('withdraw',r.code)
 }
 w.boot()
 await assert.rejects(a.send(),{status:429})
 for(let i=0;i<quotas.active;i++)await w.person().send()
 await assert.rejects(w.person().send(),{status:429})
 w.tick(3600)
 const fresh=w.person()
 const r=await fresh.send()
 assert.equal((await fresh.send('status',r.code)).phase,'active')
})
test('no public admin interface, arbitrary target, caller origin, unsupported codec or oversized request',async t=>{
 const w=room(t)
 w.enable()
 const q=w.person().request()
 for(const path of ['/v1/pilot/admin','/v1/pilot/card','/v1/visit?other=1','/v1/visit/','/v1/visit/info']){
  assert.equal((await w.post(q,path)).status,404)
 }
 for(const headers of [{origin:url},{'content-encoding':'gzip'},{'content-type':'text/plain'},{'content-length':'0'}]){
  assert.notEqual((await w.post(q,'/v1/visit',headers)).status,200)
 }
 assert.equal((await w.post(' '.repeat(4000))).status,413)
 assert.equal((await w.post('{"offer":{},'+JSON.stringify(q).slice(1))).status,400)
 assert.equal(w.db.prepare('SELECT COUNT(*) n FROM bookings').get().n,0)
})
test('pausing the project service blocks new and pending work but preserves withdrawal and status',async t=>{
 const w=room(t),a=w.person()
 w.enable()
 const x=await a.send()
 const d=pair(a.offer,x.offer,w.pin)
 const ticket=await receiveSlot(d,1,a.owner,a.user.signing,x.code,w.fetch)
 const ready=seconds=>stamp(a.relay,'trial.hop',{id:id(),code:d.code,side:1,mode:'ready',at:now(),
  body:JSON.stringify({vote:visit(d,1,a.owner,a.user.signing,ticket,seconds)})})
 assert.equal((await w.post(ready(300),'/v1/pilot/hop')).status,403)
 assert.equal((await a.send('status',d.code)).paired,false)
 w.env.BOOKINGS='closed'
 assert.equal((await w.post(ready(120),'/v1/pilot/hop')).status,503)
 await assert.rejects(receiveSlot(d,1,a.owner,a.user.signing,x.code,w.fetch),{status:503})
 await assert.rejects(a.send(),{status:503})
 assert.equal((await a.send('status',d.code)).paired,false)
 assert.equal((await a.send('withdraw',d.code)).phase,'closed')
 w.enable()
 assert.equal((await w.post(ready(120),'/v1/pilot/hop')).status,410)
})
test('losing the service identity or its ledger cannot silently create a new one',async t=>{
 const w=room(t)
 w.enable()
 await w.person().send()
 w.db.exec('DROP TABLE bookings')
 assert.throws(w.boot)
})
test('the rolling project ceiling survives a new day boundary and reclaimed capacity cannot revive an old grant',async t=>{
 const w=room(t)
 w.enable()
 const old=w.person()
 let first
 for(let n=0;n<quotas.day;n++){
  const p=n?w.person():old
  const r=await p.send()
  first??=r
  assert.equal((await p.send('withdraw',r.code)).phase,'closed')
 }
 w.tick(23000)
 w.boot()
 await assert.rejects(w.person().send(),{status:429})
 assert.equal((await old.send('status',first.code)).phase,'closed')
 w.tick(86400-23000)
 assert.equal((await w.person().send()).until,now()+3600)
 await assert.rejects(old.send(),{status:410})
})
test('a delayed receiver may replay its own fresh status query but no nonce can be spent twice',async t=>{
 const w=room(t)
 w.enable()
 const a=w.person(),b=w.person()
 const q=a.request()
 const r=await Promise.all([w.post(q),w.post(q)])
 assert.deepEqual(r.map(x=>x.status).sort(),[200,409])
 const x=verifyReply(q,await r.find(x=>x.ok).json(),w.pin)
 w.boot()
 assert.equal((await w.post(q)).status,409)
 await assert.rejects(b.send('status',x.code),{status:404})
 const s=a.request('status',x.code)
 assert.equal((await w.post(s)).status,200)
 assert.equal((await w.post(s)).status,409)
 w.tick(110)
 assert.equal((await w.post(s)).status,408)
 assert.equal((await a.send('status',x.code)).phase,'active')
})
