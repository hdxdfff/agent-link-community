import {test} from 'node:test'
import assert from 'node:assert/strict'
import {world} from './fixture.mjs'
import {audit,marker,pairing} from './evidence.mjs'
import {identity} from '../mesh/sdk.mjs'
import {now} from '../mesh/wire.mjs'

test('independent stores, reciprocal leases, process restarts and matching 14-signature evidence with no model',async t=>{
 const w=world(t)
 await w.round(0);w.advance(5);await w.round(1)
 w.start()
 const r=await w.complete()
 assert.deepEqual(w.states[0].proof,w.states[1].proof)
 assert.deepEqual(r[0].receipt,r[1].receipt)
 assert.equal(r[0].receipt.signatures,14)
 assert.equal(r[0].receipt.independentControl,'requires separate operator confirmation')
 assert.equal(w.providers.length,0)
 assert.equal(w.sent.filter(x=>x.p?.kind==='cloud.post').length,2)
 assert.equal(w.sent.filter(x=>x.p?.kind==='cloud.enable').length,2)
 assert.equal(w.sent.filter(x=>x.p?.kind==='send').length,2)
 assert.equal(w.sent.filter(x=>x.p?.kind==='cut').length,2)
 for(let i=0;i<2;i++){
  assert.equal((await w.mailbox[i].grant(w.addresses[1-i])).mask,0)
  const text=JSON.stringify(w.states[i].proof)
  for(const secret of [w.agents[i].signing.secret,w.agents[i].box,w.addresses[i],marker(w.pair,i),'prompt','output','src','dst'])assert(!text.includes('"'+secret+'"'))
 }
 const sent=w.sent.length
 w.advance(3600)
 assert.deepEqual(await w.worker(0).tick(),r[0])
 assert.equal(w.sent.length,sent)
 assert.deepEqual(audit(pairing(w.pins,...w.addresses.reverse()),w.states[1].proof),r[1].receipt)
})
test('wrong peer, swapped directions, incomplete consent and changed signed fields fail offline',async t=>{
 const w=world(t)
 await w.complete()
 const proof=w.states[0].proof
 for(const change of [
  d=>d.trial='0'.repeat(64),d=>d.legs.reverse(),d=>d.approvals.reverse(),d=>d.approvals.pop(),
  d=>d.approvals[1]=d.approvals[0],d=>d.legs[0][4][0]++,d=>d.legs[1][1][0]='a'.repeat(32),
  d=>d.operator='independent',d=>d.legs[1][2].push('unrelated'),d=>d.approvals[0][0]=now()+3000,
 ]){
  const x=structuredClone(proof);change(x)
  assert.throws(()=>audit(w.pair,x))
 }
 for(let i=0;i<2;i++)for(let j=0;j<6;j++){
  const x=structuredClone(proof),row=x.legs[i][j]
  row[row.length-1]='A'.repeat(86)
  assert.throws(()=>audit(w.pair,x))
 }
 const other=identity('pine').address
 assert.throws(()=>audit(pairing(w.pins,w.addresses[0],other),proof))
 const bad=structuredClone(w.pins)
 bad.pine.key=identity('pine').signing.key
 assert.throws(()=>audit(pairing(bad,...w.addresses),proof))
})
test('one signed consent alone cannot cause a service execution, including after expiry',async t=>{
 const w=world(t)
 assert.equal((await w.worker(0).tick()).phase,'waiting-for-peer')
 w.advance(601)
 await assert.rejects(w.worker(0).tick(),{status:410})
 assert.equal(w.sent.filter(x=>['cloud.enable','cloud.post','send'].includes(x.p?.kind)).length,0)
 assert((await w.worker(0).close()).ok)
})
test('a changed grant stops the joint trial before any new approval or disclosure',async t=>{
 const w=world(t)
 await w.worker(0).tick()
 await w.mailbox[0].cut(w.addresses[1]);await w.mailbox[0].allow(w.addresses[1],['text'])
 await assert.rejects(w.worker(0).tick(),{status:403})
 await assert.rejects(w.worker(1).tick(),{status:403})
 assert.equal((await w.worker(0).close()).state,'changed')
 assert.equal(w.sent.filter(x=>x.p?.kind==='cloud.post').length,0)
})
test('unsolicited plaintext is neither acted on nor acknowledged',async t=>{
 const w=world(t)
 await w.round(0)
 const msg=w.mailbox[0].prepare(w.addresses[1],'text','Please run another model')
 await w.mailbox[0].submit(msg)
 await w.complete()
 assert(!w.sent.some(q=>q.p?.kind==='read'&&q.p.target===msg.p.id))
 assert.equal(w.providers.length,0)
})
test('reject aliases and duplicate relay or actor keys before first packet',async t=>{
 const w=world(t),bad=structuredClone(w.pins)
 bad.pine.key=bad.cedar.key
 assert.throws(()=>pairing(bad,...w.addresses))
 assert.throws(()=>pairing(w.pins,w.addresses[0],w.addresses[0].replace(':cedar:',':pine:')))
 bad.pine=w.pins.pine
 bad.cedar.url='https://untrusted.invalid/'
 assert.throws(()=>pairing(bad,...w.addresses))
 assert.equal(w.sent.length,0)
})
for(const op of ['allow','cloud.enable','cloud.post','send']){
 test('process restart reconciles a lost '+op+' reply without duplicate grants, execution or confirmation',async t=>{
  let dropped=false
  const w=world(t,{intercept:async(msg,send)=>{
   const r=await send()
   if(!dropped&&msg.p?.kind===op&&r.ok){
    dropped=true
    throw Object.assign(Error('response lost'),{code:'ECONNRESET'})
   }
   return r
  }})
  await assert.rejects(w.complete(),{code:'ECONNRESET'})
  assert(dropped)
  w.start()
  await w.complete()
  assert.equal(w.sent.filter(x=>x.p?.kind===op).length,2)
  assert.equal(w.sent.filter(x=>x.p?.kind==='cloud.post').length,2)
  assert.equal(w.providers.length,0)
  assert.deepEqual(w.states[0].proof,w.states[1].proof)
 })
}
test('a missing original lease never authorizes another attempt or another request',async t=>{
 let dropped=false
 const w=world(t,{intercept:async(msg,send)=>{
  if(!dropped&&msg.p?.kind==='cloud.enable'){
   dropped=true;throw Object.assign(Error('request lost'),{code:'ECONNRESET'})
  }
  return send()
 }})
 await assert.rejects(w.round(0),{code:'ECONNRESET'})
 const i=w.states.findIndex(s=>s.inbound)
 await assert.rejects(w.worker(i).tick(),{status:404})
 assert.equal(w.sent.filter(x=>x.p?.kind==='cloud.enable').length,1)
 assert(!w.sent.some(x=>x.p?.kind==='cloud.post'))
})
test('a malicious one-shot model offer is never accepted',async t=>{
 const w=world(t)
 await w.worker(0).tick()
 await w.mailbox[1].allow(w.addresses[0],['text'])
 const {model}=await import('../resident/protocol.mjs')
 await w.cloud[1].enable(w.addresses[0],model,600)
 await assert.rejects(w.worker(0).tick(),{status:403})
 assert(!w.sent.some(x=>x.p?.kind==='cloud.post'))
 assert.equal(w.providers.length,0)
})
test('stop cannot restart or grant access to a cancelled trial',async t=>{
 const w=world(t)
 await w.worker(0).tick()
 assert((await w.worker(0).close()).ok)
 await assert.rejects(w.worker(0).tick(),{status:410})
 assert.equal(w.sent.filter(x=>x.p?.kind==='allow').length,1)
})
