import {Desk} from './once/worker.mjs'
import {keypair,seal,sha,ref,now,id,verifyAll} from './once/wire.mjs'
import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
import test from 'node:test'
function setup(){
 const db=new DatabaseSync(':memory:')
 const storage={sql:{exec:(sql,...a)=>({toArray:()=>db.prepare(sql).all(...a)})},getAlarm:()=>1,setAlarm:()=>{},transactionSync:f=>f()}
 const desk=new Desk({storage}),peer=keypair(),root=desk.root.pub,sid=id(),time=now()-2
 const grant=seal(peer,{op:'grant',sid,time,until:time+600,from:peer.pub,to:root})
 function answer(ask){
  return seal(peer,{op:'answer',from:peer.pub,to:ask.p.from,sid,time:now(),prev:ref(ask),value:sha(ask.p.text)})
 }
 return {desk,storage,grant,peer,root,answer}
}
test('one invitation, one answer and one receipt across restart; secret cleared at completion',()=>{
 const {desk,storage,grant,peer,root,answer}=setup()
 const {cert,ask}=desk.handle('/invite',grant)
 assert.throws(()=>desk.handle('/invite',grant))
 const second=new Desk({storage})
 const b=answer(ask),{ack}=second.handle('/answer',b)
 assert.equal(verifyAll({grant,cert,ask,answer:b,ack},root,peer.pub).checksums,1)
 assert.throws(()=>second.handle('/answer',b))
 assert.throws(()=>second.handle('/invite',grant))
 assert.equal(desk.q('SELECT count(*) n FROM sessions WHERE sk IS NOT NULL OR proof IS NOT NULL')[0].n,0)
})
test('wrong grant window, authority, signer, unexpected tool request and response mismatch',()=>{
 const {desk,grant,peer,answer}=setup()
 for(const edit of [{until:grant.p.until+1},{to:keypair().pub},{from:keypair().pub},{tool:'run'}]){
  assert.throws(()=>desk.handle('/invite',seal(peer,{...grant.p,...edit})))
 }
 const {ask}=desk.handle('/invite',grant),b=answer(ask)
 for(const edit of [{value:sha('wrong')},{prev:sha('bad')},{sid:id()},{from:keypair().pub}]){
  assert.throws(()=>desk.handle('/answer',seal(peer,{...b.p,...edit})))
 }
 assert.ok(desk.handle('/answer',b).ack)
})
test('expired session denied before cleanup and removed by next alarm',async()=>{
 const {desk,grant,answer}=setup()
 const {ask}=desk.handle('/invite',grant)
 desk.q('UPDATE sessions SET expiry=0')
 assert.throws(()=>desk.handle('/answer',answer(ask)))
 await desk.alarm()
 assert.equal(desk.q('SELECT * FROM sessions').length,0)
})
test('all five envelopes required and authenticated',()=>{
 const {desk,grant,peer,root,answer}=setup()
 const {cert,ask}=desk.handle('/invite',grant),b=answer(ask)
 const t={grant,cert,ask,answer:b,...desk.handle('/answer',b)}
 for(const name of Object.keys(t)){
  const modified=structuredClone(t)
  modified[name].p.time++
  assert.throws(()=>verifyAll(modified,root,peer.pub))
 }
})
