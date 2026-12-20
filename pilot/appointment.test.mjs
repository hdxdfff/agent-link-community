import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pair} from './fixture.mjs'
import {reserve,visit,windowOf,verifyClosed,verifyBundle,permit,issueOffer,agreement,checkPermit,maxWindow} from './protocol.mjs'
import {ref,stamp} from '../mesh/wire.mjs'
import {checkView,sendControl} from './client.mjs'
const copy=structuredClone
const bad=(fn,status)=>assert.throws(fn,status?{status}:undefined)
async function setup(t,options={}){
 const host=options.host??0,guest=1-host,wait=[0,0]
 wait[host]=options.waitSeconds||3600
 const w=await pair(t,{...options,wait})
 const hold=()=>reserve(w.deal,host,w.owners[host],w.agents[host].signing)
 const join=(pass,seconds)=>visit(w.deal,guest,w.owners[guest],w.agents[guest].signing,pass,seconds)
 w.votes[host]=hold()
 const arm=async()=> (await w.run(host,'open')).invitation
 const start=async(pass,seconds=300)=>{
  w.votes[guest]=join(pass,seconds)
  return w.run(guest,'open')
 }
 const asks=()=>w.requests.filter(r=>r.mode==='ask').length
 return {...w,host,guest,hold,join,arm,start,asks}
}
for(const host of [0,1])test('neither operator has to stay online, pinned role '+host+' survives both restarts',async t=>{
 const w=await setup(t,{host,waitSeconds:12*3600})
 const note=await w.arm(),end=w.now()+12*3600
 assert.equal(note.slot.p.until,end)
 assert.equal(w.asks(),0)
 w.reboot();w.advance(11*3600)
 assert.deepEqual((await w.run(host,'status')).invitation,note)
 await w.start(note,600)
 w.reboot()
 const done=await w.run(w.guest,'step')
 assert.equal(done.phase,'complete')
 assert.equal(w.asks(),2)
 const b=await w.run(w.guest,'collect')
 const a=await w.run(host,'status')
 assert.deepEqual(a.bundle,b.bundle)
 assert.deepEqual(a.closed,b.remote)
 assert.deepEqual(a.remote,b.closed)
 const records=host?[b.closed,a.closed]:[a.closed,b.closed]
 const v=verifyClosed(b.bundle,w.deal.code,records)
 assert.equal(v.signatures,17)
 assert.equal(v.waitingSeconds,11*3600)
 assert.equal(v.activeSeconds,600)
 assert.equal(v.independentOperatorConfirmed,false)
 assert.equal(v.modelCalls,0)
 w.advance(6000);w.reboot()
 const hops=w.requests.filter(r=>r.mode).length
 assert.deepEqual(await w.run(host,'collect'),a)
 assert.equal(w.requests.filter(r=>r.mode).length,hops)
 assert.equal((await w.run(w.guest,'step')).phase,'complete')
 assert.equal(w.asks(),2)
 assert.equal(verifyBundle(b.bundle,w.deal.code).signatures,15)
})
test('a reservation can never wake either relay or send a probe without a signed visit',async t=>{
 const w=await setup(t)
 const slot=await w.arm()
 await assert.rejects(w.run(0,'step'),{status:403})
 await assert.rejects(w.run(0,'collect'),{status:409})
 assert.equal(w.requests.filter(r=>r.mode).length,0)
 w.advance(3600)
 bad(()=>w.join(slot),410)
 assert.equal((await w.run(0,'status')).phase,'expired')
 await assert.rejects(w.run(0,'open'),{status:410})
 assert.equal(w.asks(),0)
})
test('policy is bilateral and old trial codes cannot accept asynchronous votes',async t=>{
 const w=await setup(t)
 const offer=(i,v)=>issueOffer(w.cards[i],w.owners[i],w.agents[i].address,v)
 const legacy=agreement([offer(0),offer(1)])
 bad(()=>agreement([offer(0,3600),offer(1)]))
 bad(()=>agreement([offer(0,0),offer(1,0)]))
 bad(()=>agreement([offer(0,3600),offer(1,7200)]))
 for(const seconds of [1,59,3601,43201,-1,'3600',NaN,Infinity])bad(()=>offer(0,seconds))
 bad(()=>reserve(legacy,0,w.owners[0],w.agents[0].signing))
 bad(()=>reserve(w.deal,1,w.owners[1],w.agents[1].signing))
 bad(()=>permit(w.deal,0,w.owners[0],w.agents[0].signing))
 bad(()=>checkPermit(legacy,0,w.votes[0]))
 const old=permit(legacy,1,w.owners[1],w.agents[1].signing)
 bad(()=>checkPermit(w.deal,1,old))
 assert.notEqual(legacy.code,w.deal.code)
 const changed=copy(w.offers)
 changed[0].binding.p.wait=43200
 bad(()=>agreement(changed))
})
test('the guest must check both the reservation and the live slot proof with exact keys',async t=>{
 const w=await setup(t)
 const note=await w.arm()
 for(const change of [
  n=>n.slot.p.until++,n=>n.slot.p.code='0'.repeat(64),n=>n.slot.p.side=1,n=>delete n.slot,
  n=>n.reservation.owner.p.hosted=0,n=>n.reservation.job.p.input='a',n=>n.model='other',
  n=>n.reservation.owner.p.work++,n=>n.slot.p.owner=ref(n.reservation.job),
  n=>delete n.reservation
 ]){
  const next=copy(note);change(next);bad(()=>w.join(next))
 }
 for(const s of [0,29,601,-1,30.1,'300'])bad(()=>w.join(note,s))
 bad(()=>visit(w.deal,0,w.owners[0],w.agents[0].signing,note,30))
 bad(()=>visit(w.deal,1,w.owners[0],w.agents[1].signing,note,30))
 bad(()=>visit(w.deal,1,w.owners[1],w.agents[0].signing,note,30))
 const status=await w.run(0,'status')
 status.until++
 bad(()=>checkView(status,w.deal,0))
 assert.equal(w.asks(),0)
})
test('a second host vote for the same code cannot replace the vote the visitor accepted',async t=>{
 const w=await setup(t),note=await w.arm()
 await w.start(note)
 const other=w.hold()
 bad(()=>windowOf(w.deal,[other,w.votes[1]]))
 await assert.rejects(w.run(0,'open',other),{status:409})
 const alternate=copy(w.votes[1])
 alternate.slot.p.job=ref(other.job)
 bad(()=>checkPermit(w.deal,1,alternate))
 assert.equal(w.asks(),0)
})
test('earlier end limits the visit and a grant cannot be reissued after 24h',async t=>{
 const w=await setup(t),note=await w.arm()
 w.advance(3560)
 const v=w.join(note,maxWindow)
 assert.equal(v.owner.p.until,w.now()+40)
 w.advance(11);bad(()=>w.join(note,30),410)
 w.advance(86400)
 bad(()=>w.hold(),410)
})
test('reservation cancellation wins against a saved, genuine invitation even after a reboot',async t=>{
 const w=await setup(t),note=await w.arm()
 await w.run(0,'close')
 w.advance(2000);w.reboot()
 await w.start(note)
 await assert.rejects(w.run(1,'step'),{status:410})
 await assert.rejects(w.run(0,'open'),{status:410})
 assert.equal(w.asks(),0)
 assert.equal((await w.run(1,'close')).phase,'closed')
})
test('cancelling guest after admission prevents activation',async t=>{
 const w=await setup(t),note=await w.arm()
 await w.start(note)
 await w.run(1,'close')
 await w.run(1,'step')
 await assert.rejects(w.run(0,'step'),{status:403})
 assert.equal(w.asks(),0)
})
test('only a replay-safe signed admin collection may share the matching proof after expiry',async t=>{
 const w=await setup(t),note=await w.arm()
 w.advance(1500);await w.start(note,30)
 await w.run(1,'step')
 const a=await w.run(0,'status')
 assert(!a.remote)
 const cmd=w.build(1,'collect')
 w.advance(120)
 await assert.rejects(sendControl(w.deal,1,cmd,w.transport),{status:408})
 const cur=w.build(1,'collect'),run=()=>sendControl(w.deal,1,cur,w.transport)
 const b=await run()
 await assert.rejects(run(),{status:409})
 assert.deepEqual(b.remote,a.closed)
 assert.equal(w.asks(),2)
 w.advance(2*86400+5)
 await assert.rejects(w.run(1,'collect'),{status:404})
 assert.equal(verifyClosed(a.bundle,w.deal.code,[a.closed,b.closed]).closures,2)
})
test('lost response to the nested final ack can be resolved by the signed matching closure alone',async t=>{
 let drop=true
 const w=await setup(t,{intercept:async({i,mode},go)=>{
  const res=await go()
  if(drop&&i===1&&mode==='ack'&&res.ok){drop=false;return new Response('lost',{status:502})}
  return res
 }})
 const slot=await w.arm();await w.start(slot)
 await assert.rejects(w.run(1,'step'))
 assert.equal(drop,false)
 const b=await w.run(1,'status')
 assert.equal(b.phase,'complete')
 assert.equal((await w.run(0,'status')).phase,'active')
 w.reboot()
 const a=w.nodes[0],r=a.load(w.deal.code)
 const fake=stamp(w.nodes[1].key,'trial.closed',{code:r.code,side:1,until:r.until,state:'complete',at:w.now(),summary:'0'.repeat(64)})
 bad(()=>a.acceptClosed(r,w.deal,fake))
 assert.equal((await w.run(0,'status')).phase,'active')
 await w.run(1,'collect')
 assert.equal((await w.run(0,'status')).phase,'complete')
 assert.equal(w.asks(),2)
})
test('a close after lost ack cannot be undone by a genuine receipt',async t=>{
 const w=await setup(t,{intercept:async({i,mode},go)=>{
  const res=await go()
  if(i===1&&mode==='ack'&&res.ok)return new Response('lost',{status:502})
  return res
 }})
 await w.start(await w.arm());await assert.rejects(w.run(1,'step'))
 await w.run(0,'close')
 await assert.rejects(w.run(1,'collect'),{status:410})
 assert.equal((await w.run(0,'status')).phase,'closed')
 assert.equal(w.asks(),2)
})
test('receipt loss can retry only the confirmation and leaves the original close unchanged',async t=>{
 let lost=false
 const w=await setup(t,{intercept:async({mode},go)=>{
  const res=await go()
  if(!lost&&mode==='closed'&&res.ok){lost=true;return new Response('lost',{status:502})}
  return res
 }})
 await w.start(await w.arm())
 await w.run(1,'step')
 await assert.rejects(w.run(1,'collect'))
 const a=await w.run(0,'status')
 assert(a.remote)
 w.advance(301);w.reboot()
 const b=await w.run(1,'collect')
 assert.deepEqual(b.remote,a.closed)
 assert.deepEqual(b.closed,a.remote)
 assert.equal(w.asks(),2)
 const forged=copy(b)
 forged.remote.p.at++
 bad(()=>checkView(forged,w.deal,1))
})

test('the project sample was signed by both relay keys and neither ownership nor inference is inferred',()=>{
 const record=JSON.parse(readFileSync(new URL('./appointment.json',import.meta.url)))
 const code='1d35a9d9d2be603cfe0dbaa286d2dc80c34a3adccff4db5a9de4db0927b32193'
 const report=verifyClosed(record.bundle,code,record.closures)
 assert.equal(report.signatures,17)
 assert.equal(report.waitingSeconds,67)
 assert.equal(report.activeSeconds,180)
 assert.equal(report.summary,'426c4a997c49d0cb2e84537332796426bd275269fef6ead69ac97a77f05b63db')
 assert.equal(report.closures,2)
 assert.equal(report.modelCalls,0)
 assert.equal(report.independentOperatorConfirmed,false)
 assert.equal(report.sameNamespace,true)
 assert(!/"(box|secret|token|password|signing|private_key)"\s*:/.test(JSON.stringify(record)))
 for(const i of [0,1]){
  for(const part of ['owner','job']){
   const v=copy(record)
   v.bundle.votes[i][part].p.at++
   bad(()=>verifyClosed(v.bundle,code,v.closures))
  }
  for(const part of ['challenge','answer','ack']){
   const v=copy(record)
   v.bundle.legs[i][part].p.at++
   bad(()=>verifyClosed(v.bundle,code,v.closures))
  }
 }
})
