import test from 'node:test'
import assert from 'node:assert/strict'
import {pair} from './fixture.mjs'
import {keypair,stamp,ref,now} from '../mesh/wire.mjs'
import {reserve,visit,verifyClosed} from './protocol.mjs'
import {createPickup,openPickup,receiveSlot,pickupLimit} from './pickup.mjs'

async function waiting(t,first=true){
 const i=first?0:1, j=1-i
 const w=await pair(t,{wait:first?[3600,0]:[0,3600]})
 w.votes[i]=reserve(w.deal,i,w.owners[i],w.agents[i].signing)
 const saved=await w.run(i,'open')
 const prepare=()=>createPickup(w.deal,j,w.owners[j],w.agents[j].signing)
 const ask=(m,url=w.endpoints[i])=>w.transport(url+'/v1/pilot/slot',{method:'POST',body:JSON.stringify(m)})
 const get=(transport=w.transport,code=w.deal.code)=>receiveSlot(w.deal,j,w.owners[j],w.agents[j].signing,code,transport)
 return {w,i,j,saved,prepare,get,ask}
}
const noWork=w=>assert.equal(w.requests.filter(r=>r.mode||r.op==='step').length,0)

for(const first of [true,false]){
 test('private by default, explicit share, two party delivery and a separate visit, host first='+first,async t=>{
  const {w,i,j,saved,prepare,ask,get}=await waiting(t,first)
  assert.equal(saved.pickupsRemaining,undefined)
  await assert.rejects(get(),{status:403})
  assert.throws(()=>w.build(j,'share-slot'))
  assert.equal((await w.run(i,'share-slot')).pickupsRemaining,4)
  assert.deepEqual(await w.run(i,'status'),saved)
  assert.equal((await w.run(i,'slot-status')).pickupsRemaining,4)
  w.reboot()
  const request=prepare()
  const r=await ask(request.message)
  assert.equal(r.status,200)
  assert.equal(r.headers.get('cache-control'),'no-store')
  const envelope=await r.json()
  for(const value of [saved.invitation.slot.sig,saved.invitation.reservation.owner.sig,
   saved.invitation.reservation.job.sig,w.deal.code,w.owners[i].key,w.owners[j].key,'reservation','trial.slot'])
   assert(!JSON.stringify(envelope).includes(value))
  assert.deepEqual(openPickup(w.deal,request,envelope),saved.invitation)
  assert.throws(()=>openPickup(w.deal,prepare(),envelope))
  const differentKeys=prepare().reply
  assert.throws(()=>openPickup(w.deal,{...request,reply:differentKeys},envelope))
  assert.equal((await ask(request.message)).status,409)
  assert.equal((await w.run(i,'share-slot')).pickupsRemaining,3)
  const file=await get()
  assert.deepEqual(file,saved.invitation)
  noWork(w)
  w.votes[j]=visit(w.deal,j,w.owners[j],w.agents[j].signing,file,120)
  await w.run(j,'open')
  await w.run(j,'step')
  const both=await Promise.all([0,1].map(n=>w.run(n,'status')))
  assert.deepEqual(both.map(r=>r.phase),['complete','complete'])
  assert.equal(verifyClosed(both[0].bundle,w.deal.code,both.map(r=>r.closed)).signatures,17)
  assert.equal(w.requests.filter(r=>r.mode==='ask').length,2)
  await assert.rejects(get(),{status:410})
  await assert.rejects(w.run(i,'share-slot'),{status:410})
 })
}
test('closing after receipt rejects the cached visit and further pickups',async t=>{
 const {w,i,j,get}=await waiting(t)
 await w.run(i,'share-slot')
 const copy=await get()
 await w.run(i,'close')
 w.reboot()
 await assert.rejects(get(),{status:410})
 w.votes[j]=visit(w.deal,j,w.owners[j],w.agents[j].signing,copy,90)
 await w.run(j,'open')
 await assert.rejects(w.run(j,'step'),{status:410})
 assert.equal((await w.run(j,'close')).phase,'closed')
 assert.equal(w.requests.filter(r=>r.mode==='ask').length,0)
})
test('a timed-out or nearly expired reservation cannot be delivered even to its visitor',async t=>{
 const {w,i,get}=await waiting(t)
 await w.run(i,'share-slot')
 w.advance(3571)
 await assert.rejects(get(),{status:410})
 w.advance(29)
 await assert.rejects(get(),{status:410})
 assert.equal((await w.run(i,'status')).phase,'expired')
 noWork(w)
})
test('the visitor agent and owner must both sign the same exact fresh request',async t=>{
 const {w,i,j,prepare,ask}=await waiting(t)
 await w.run(i,'share-slot')
 const msg=prepare().message
 for(const edit of [
  m=>{m.want.p.reply=keypair().key},m=>{m.want.p.host=keypair().key},
  m=>{m.want.p.side=i},m=>{m.want.p.code='0'.repeat(64)},
  m=>{m.want.p.id='0'.repeat(32)},m=>{m.consent=prepare().message.consent},
  m=>{m.consent=stamp(keypair(),'trial.pickup.confirm',{request:ref(m.want)})},
  m=>{m.want=stamp(keypair(),'trial.pickup',{...m.want.p})},
  m=>{m.note='send another request'},m=>{delete m.consent},
 ]){
  const altered=structuredClone(msg)
  edit(altered)
  const r=await ask(altered)
  assert(r.status>=400)
  assert.deepEqual(await r.json(),{error:'refused'})
 }
 assert.throws(()=>createPickup(w.deal,i,w.owners[i],w.agents[i].signing))
 assert.throws(()=>createPickup(w.deal,j,w.owners[j],w.agents[i].signing))
 w.advance(46)
 assert.equal((await ask(msg)).status,408)
 assert.equal((await w.run(i,'slot-status')).pickupsRemaining,pickupLimit)
 noWork(w)
})
test('one request cannot be counted twice, with or without a restart, and share cannot reset the cap',async t=>{
 const {w,i,get,prepare,ask}=await waiting(t)
 await w.run(i,'share-slot')
 const msg=prepare().message
 const out=await Promise.all(Array.from({length:5},()=>ask(msg)))
 assert.deepEqual(out.map(r=>r.status).sort(),[200,409,409,409,409])
 w.reboot()
 assert.equal((await ask(msg)).status,409)
 await get()
 await get()
 await get()
 assert.equal((await w.run(i,'share-slot')).pickupsRemaining,0)
 await assert.rejects(get(),{status:429})
 assert.equal((await w.run(i,'slot-status')).pickupsRemaining,0)
 noWork(w)
})
test('never follow redirects, disclose a slot to an unbound origin or execute a lost reply',async t=>{
 const {w,i,saved,get}=await waiting(t)
 await w.run(i,'share-slot')
 let attempts=0
 const intercept=async(url,init)=>{
  attempts++
  assert.equal(url,w.endpoints[i]+'/v1/pilot/slot')
  assert.equal(init.redirect,'error')
  assert.equal(init.credentials,'omit')
  const res=await w.transport(url,init)
  assert.equal(res.status,200)
  throw Error('lost response after issue')
 }
 await assert.rejects(get(intercept,'1'.repeat(64)))
 assert.equal(attempts,0)
 await assert.rejects(get(intercept),/lost response/)
 assert.equal(attempts,1)
 assert.equal((await w.run(i,'slot-status')).pickupsRemaining,3)
 for(const bad of [new Response(null,{status:302}),new Response('{}'),Response.json('Z'.repeat(6802)),
   new Response('{"p":1,"p":2}',{headers:{'content-type':'application/json'}})]){
   await assert.rejects(get(async()=>bad))
 }
 assert.deepEqual(await get(),saved.invitation)
 noWork(w)
})
test('a fresh outer signature cannot substitute a different recipient or hide changed ciphertext',async t=>{
 const {w,i,prepare,ask}=await waiting(t)
 await w.run(i,'share-slot')
 const q=prepare(),answer=await (await ask(q.message)).json()
 for(const edit of [{nonce:answer.p.sender},{sender:keypair().key},{sender:answer.p.nonce},{box:'A'.repeat(200)},
     {at:now()+140},{request:'f'.repeat(64)},{confirm:'0'.repeat(64)}]){
  const other=stamp(w.nodes[i].key,'trial.pickup.result',{...answer.p,...edit})
  assert.throws(()=>openPickup(w.deal,q,other))
 }
 const wrong={...answer,p:{...answer.p,box:answer.p.box+'x'}}
 assert.throws(()=>openPickup(w.deal,q,wrong))
 w.advance(46)
 assert.throws(()=>openPickup(w.deal,q,answer))
 noWork(w)
})
