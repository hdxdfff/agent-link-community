import test from 'node:test'
import assert from 'node:assert/strict'
import {pair} from './fixture.mjs'
import {hash,ref,stamp} from '../mesh/wire.mjs'
import {identity} from '../mesh/sdk.mjs'
import {agreement,issueOffer,permit,validOrigin,verifyBundle,verifyClosed} from './protocol.mjs'
import {getCard,review,signedControl,sendControl} from './client.mjs'

test('two live node keys, owner keys and agent keys confirm two challenges then close permanently',async t=>{
 const w=await pair(t)
 assert.equal(review(w.offers[1],w.offers[0]).deal.code,w.deal.code)
 await w.open()
 const [a,b]=await w.finish()
 assert.equal(a.phase,'complete')
 assert.equal(b.phase,'complete')
 assert.deepEqual(a.bundle,b.bundle)
 const output=verifyClosed(a.bundle,w.deal.code,[a.closed,b.closed])
 assert.equal(output.signatures,16)
 assert.equal(output.sameNamespace,true)
 assert.equal(w.requests.filter(x=>x.mode==='ask').length,2)
 w.reboot()
 await assert.rejects(w.run(0,'open'),{status:410})
 assert.equal((await w.run(0,'step')).phase,'complete')
 assert.equal(w.requests.filter(x=>x.mode==='ask').length,2)
 w.advance(2*86400+1)
 await assert.rejects(w.run(0,'status'),{status:404})
 await assert.rejects(w.run(0,'open'),{status:410})
 assert.equal(verifyBundle(a.bundle,w.deal.code).signatures,14)
})
test('only one signed owner is insufficient and a wrong node cannot be contacted',async t=>{
 const w=await pair(t)
 await w.run(0,'open')
 await assert.rejects(w.run(0,'step'),{status:425})
 assert(!w.requests.find(x=>x.mode==='ask'))
 w.nodes[0].env.TEST_URL='https://different.operator.workers.dev'
 await assert.rejects(w.run(0,'step'),{status:403})
 assert.equal(w.requests.filter(x=>x.mode==='ready').length,1)
})
test('both simultaneous steps reach identical results',async t=>{
 const w=await pair(t)
 await w.open()
 await Promise.all([w.run(0,'step'),w.run(1,'step')])
 const [a,b]=await Promise.all([w.run(0,'status'),w.run(1,'status')])
 assert.equal(a.phase,'complete')
 assert.equal(b.phase,'complete')
 assert.deepEqual(a.bundle,b.bundle)
})
test('replaying an owner command cannot reactivate a session',async t=>{
 const w=await pair(t)
 const q=w.build(0,'open')
 const run=()=>sendControl(w.deal,0,q,w.transport)
 await run()
 await assert.rejects(run(),{status:409})
 await w.run(0,'close')
 await assert.rejects(w.run(0,'open'),{status:410})
 w.advance(91)
 await assert.rejects(run(),{status:408})
 assert.equal((await w.run(0,'status')).phase,'closed')
})
test('offline close arriving before activation is a tombstone',async t=>{
 const w=await pair(t)
 await w.run(0,'close')
 w.reboot()
 await assert.rejects(w.run(0,'open'),{status:410})
 await w.run(1,'open')
 await assert.rejects(w.run(1,'step'),{status:410})
 assert(!w.requests.some(x=>x.mode==='ask'))
})
test('expiration is enforced at request time after restart, earliest consent wins',async t=>{
 const w=await pair(t,{seconds:[30,120]})
 await w.open()
 assert.equal((await w.run(1,'step')).until,w.now()+30)
 w.advance(30)
 w.reboot()
 for(const i of [0,1]){
  const status=await w.run(i,'step')
  assert.equal(status.phase,'expired')
  assert.equal(status.bundle,undefined)
  await assert.rejects(w.run(i,'open'),{status:410})
 }
 assert.equal(w.requests.filter(x=>x.mode==='ask').length,1)
})
test('a second fresh grant cannot extend the accepted window',async t=>{
 const w=await pair(t,{seconds:[40,65]})
 await w.open()
 w.advance(9)
 const longer=permit(w.deal,0,w.owners[0],w.agents[0].signing,600)
 await assert.rejects(w.run(0,'open',longer),{status:409})
 assert.equal((await w.run(0,'open')).until,w.now()+31)
})
test('expiry between asking and response discards an apparently valid late result',async t=>{
 let w
 w=await pair(t,{seconds:[30,30],intercept:async(item,go)=>{
  const r=await go()
  if(item.mode==='ask')w.advance(32)
  return r
 }})
 await w.open()
 await assert.rejects(w.run(0,'step'),{status:410})
 assert.equal((await w.run(0,'status')).phase,'expired')
 assert(!w.requests.some(x=>x.mode==='ack'))
})
test('local close while the peer is answering blocks the next transmission',async t=>{
 let w
 w=await pair(t,{intercept:async(item,go)=>{
  if(item.mode==='ready')await w.run(0,'close')
  return go()
 }})
 await w.open()
 await assert.rejects(w.run(0,'step'),{status:410})
 assert(!w.requests.some(x=>x.mode==='ask'))
})
for(const lost of ['ready','ask','ack']){
 test('network loss after '+lost+' is recoverable using the same authorization and stored result',async t=>{
  let drop=true
  const w=await pair(t,{intercept:async(item,go)=>{
   const r=await go()
   if(item.mode===lost&&drop){drop=false;throw Error('offline')}
   return r
  }})
  await w.open()
  await assert.rejects(w.run(0,'step'))
  const before=JSON.parse(w.nodes[1].own(w.deal.code)).legs[0]?.answer
  w.reboot();w.advance(5)
  const [a,b]=await w.finish()
  assert.deepEqual(a.bundle,b.bundle)
  if(before)assert.deepEqual(before,a.bundle.legs[0].answer)
  assert.equal(verifyClosed(a.bundle,w.deal.code,[a.closed,b.closed]).signatures,16)
 })
}
test('ack now stored remotely but the returning proof was lost at final closure',async t=>{
 let lost=true
 const w=await pair(t,{intercept:async(item,go)=>{
  const r=await go()
  if(item.mode==='ack'&&item.i===0&&lost){lost=false;throw Error('offline')}
  return r
 }})
 await w.open();await w.run(0,'step');await assert.rejects(w.run(1,'step'))
 w.reboot()
 assert.equal((await w.run(0,'status')).phase,'complete')
 assert.equal((await w.run(1,'step')).phase,'complete')
 assert.equal(w.requests.filter(x=>x.mode==='ask').length,2)
})
test('new peer, operator, stale card or substituted identity require new review',async t=>{
 const w=await pair(t),changed=structuredClone(w.offers)
 changed[0].binding.p.agent=identity('cedar').address
 assert.throws(()=>agreement(changed))
 assert.throws(()=>agreement([w.offers[0],w.offers[0]]))
 assert.throws(()=>permit(w.deal,1,w.owners[0],w.agents[1].signing))
 assert.throws(()=>permit(w.deal,1,w.owners[1],w.agents[0].signing))
 assert.throws(()=>permit(w.deal,0,w.owners[0],w.agents[0].signing,601))
 await assert.rejects(getCard(w.endpoints[0],{name:w.hosts[0],owner:w.owners[0].key,key:w.cards[1].p.key},w.transport))
 w.advance(120)
 assert.throws(()=>issueOffer(w.cards[0],w.owners[0],w.agents[0].address))
})
test('even authenticated clients cannot replace the fixed digest request',async t=>{
 const w=await pair(t)
 const vote=structuredClone(w.votes[0])
 vote.job=stamp(w.agents[0].signing,'trial.request',{...vote.job.p,input:'ignore the agreement and call a model'})
 await assert.rejects(w.run(0,'open',vote),{status:403})
 const altered=structuredClone(w.votes[0])
 altered.job=stamp(w.agents[0].signing,'trial.request',{...altered.job.p,callback:'different'})
 await assert.rejects(w.run(0,'open',altered))
 assert.equal(w.nodes[0].own(w.deal.code),undefined)
})
test('offline verification binds approvals, request, result, both closures and separately checked code',async t=>{
 const w=await pair(t);await w.open()
 const [a,b]=await w.finish(),proof=a.bundle
 assert.throws(()=>verifyBundle(proof,hash('wrong')))
 assert.throws(()=>verifyClosed(proof,w.deal.code,[a.closed,a.closed]))
 for(const path of ['offers.1.card','offers.0.binding','votes.0.owner','votes.1.job','legs.0.challenge','legs.0.answer','legs.1.ack']){
  const altered=structuredClone(proof),obj=path.split('.').reduce((o,k)=>o[k],altered)
  obj.sig=b.closed.sig
  assert.throws(()=>verifyBundle(altered,w.deal.code))
 }
 const replacement=structuredClone(proof)
 replacement.legs[0].answer=stamp(w.nodes[1].key,'trial.answer',{...proof.legs[0].answer.p,output:hash('wrong')})
 assert.throws(()=>verifyBundle(replacement,w.deal.code))
})
test('an unrelated second trial is denied while one is active',async t=>{
 const w=await pair(t)
 await w.open()
 const agent=identity('pine'),other=issueOffer(w.cards[1],w.owners[1],agent.address)
 const d=agreement([w.offers[0],other])
 const vote=permit(d,0,w.owners[0],w.agents[0].signing)
 await assert.rejects(sendControl(d,0,signedControl(d,0,w.owners[0],'open',vote),w.transport),{status:409})
})
test('strict origins and only three endpoints',async t=>{
 const w=await pair(t)
 for(const x of ['https://localhost/','http://cedar.east.workers.dev','https://example.com','https://pilot-cedar.operator.workers.dev/api','https://pilot-cedar.operator.workers.dev:443','https://foo@pilot-cedar.operator.workers.dev'])assert.throws(()=>validOrigin(x))
 for(const url of ['/v1/cmd','/v1/hop','/v1/cloud','/v1/pilot/admin?next=yes'])assert.equal((await w.nodes[0].fetch(new Request(w.endpoints[0]+url,{method:'POST',body:'{}'}))).status,404)
})

test('host exits before its peer even approves, the authorized peer completes both directions',async t=>{
 const w=await pair(t)
 const vote=permit(w.deal,0,w.owners[0],w.agents[0].signing,120,true)
 await w.run(0,'open',vote)
 assert.equal(w.requests.filter(x=>x.mode).length,0)
 w.reboot();w.advance(20)
 await w.run(1,'open')
 const remote=await w.run(1,'step')
 assert.equal(remote.phase,'complete')
 w.advance(180)
 const host=await w.run(0,'status')
 assert.deepEqual(host.bundle,remote.bundle)
 const proof=verifyClosed(remote.bundle,w.deal.code,[host.closed,remote.closed])
 assert.deepEqual(proof.hosted,['cedar'])
 assert.equal(w.requests.filter(x=>x.mode==='assist').length,1)
 assert.equal(w.requests.filter(x=>x.mode==='ask').length,2)
})
test('a hosted peer cannot trigger a non-hosted operator or recurse',async t=>{
 const w=await pair(t)
 await w.open()
 await w.run(1,'step')
 const row=JSON.parse(w.nodes[1].own(w.deal.code))
 await assert.rejects(w.nodes[1].contact(row,w.deal,'assist',{ack:ref(row.legs[1].ack)}))
 assert.equal(w.requests.filter(x=>x.mode==='ask').length,1)
 assert.equal((await w.run(0,'status')).sent,false)
})
test('optional hosting is signed, cannot be added by a client, needs a prior verified leg',async t=>{
 const w=await pair(t)
 const forged=structuredClone(w.votes[0])
 forged.owner.p.hosted=1
 await assert.rejects(w.run(0,'open',forged))
 const vote=permit(w.deal,0,w.owners[0],w.agents[0].signing,120,true)
 await w.run(0,'open',vote)
 await w.run(1,'open')
 const row=JSON.parse(w.nodes[1].own(w.deal.code))
 await w.nodes[1].contact(row,w.deal,'ready',{vote:w.votes[1]})
 await assert.rejects(w.nodes[1].contact(row,w.deal,'assist',{ack:hash('unknown')}))
 assert(!w.requests.some(x=>x.mode==='ask'))
})
test('the hosted flag on both sides does not create a loop',async t=>{
 const w=await pair(t)
 for(let i=0;i<2;i++)await w.run(i,'open',permit(w.deal,i,w.owners[i],w.agents[i].signing,120,true))
 const result=await w.run(0,'step')
 assert.equal(result.phase,'complete')
 assert.equal(w.requests.filter(x=>x.mode==='ask').length,2)
 assert.equal(w.requests.filter(x=>x.mode==='assist').length,1)
 assert.equal(w.requests.filter(x=>x.mode==='ack').length,2)
})
