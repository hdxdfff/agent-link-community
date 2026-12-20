import test from 'node:test'
import assert from 'node:assert/strict'
import {world} from '../joint/fixture.mjs'
import {stamp,ref,id,now} from '../mesh/wire.mjs'
import {policyFor,prepareReservation,activate,collect,evidence,verifyLater,snapshot,release,waitForReservation} from './later.mjs'
import {armOnce,reconcile,asQuestion,asLater} from './sdk.mjs'

async function setup(t,options={}){
 const w=world(t,options),[a,b]=w.mailbox,[src,dst]=w.addresses
 await a.allow(dst,['text'],1)
 const g=await b.allow(src,['text'],1)
 const calls=[],saved=[],policy=policyFor('local','approved-model',id())
 const ctx={me:w.agents[1],peer:src,transport:w.transport,profile:w.pins,seconds:3000,policy,
  expectedGrant:g,answer:async q=>{calls.push(q);return '416'},save:q=>saved.push(q)}
 const issue=async(other={})=>{
  const context={...ctx,...other}
  const q=await prepareReservation(context)
  return activate(context,q)
 }
 const send=async(value='/later 提取新教室 416')=>{
  const q=a.prepare(dst,'text',value)
  assert.equal((await a.submit(q)).data.state,'delivered')
  return q.p.id
 }
 return {...w,a,b,src,dst,ctx,calls,saved,send,issue,
  run:(r,extra={})=>collect({...ctx,...extra},r.query)}
}

test('one future question waits offline beyond ten minutes without extending live /ask',async t=>{
 const w=await setup(t)
 const earlier=await w.send('/later old')
 const r=await w.issue()
 assert.equal(await w.run(r),null)
 await w.send('/later same second')
 w.advance(5)
 await w.send('hello')
 await w.send('/ask wrong window')
 const msg=await w.send()
 w.advance(800);w.start()
 const once=await armOnce({...w.ctx,messageId:msg})
 await assert.rejects(once.poll(),{status:404})
 const out=await w.run(r)
 assert(out.acknowledged)
 assert.equal(out.request,msg)
 assert.deepEqual(w.calls,['提取新教室 416'])
 assert.equal(w.saved.length,1)
 assert(!JSON.stringify(w.saved).includes('教室'))
 const inbox=await w.a.inbox(w.dst)
 assert.equal(inbox[0].value,'↪ Agent · 416')
 await assert.rejects(evidence(w.ctx,r.query),{status:404})
 await w.a.read(w.dst,out.reply)
 const record=await evidence(w.ctx,r.query)
 const result=verifyLater(record,w.pins)
 assert.equal(result.waitingSeconds,800)
 assert.equal(result.signatures,8)
 assert.equal(result.modelExecutionIndependentlyVerified,false)
 assert(!JSON.stringify(record).includes('教室'))
 await assert.rejects(w.run(r))
 const unread=await w.b.inbox(w.src)
 assert.equal(unread.length,4)
 assert(unread.some(row=>row.id===earlier))
 assert(!unread.some(row=>row.id===msg))
 assert.equal((await reconcile(w.ctx,w.saved[0])).state,'read')
 assert.equal(w.calls.length,1)
})
test('old envelope delivered after the approval stays ordinary text',async t=>{
 const w=await setup(t),packet=w.a.prepare(w.dst,'text','/later stale')
 w.advance(6)
 const r=await w.issue()
 w.advance(5)
 await w.a.submit(packet)
 w.advance(12)
 assert.equal(await w.run(r),null)
 assert.equal(w.calls.length,0)
})
test('approval is distinct, local and bounded by both grants',async t=>{
 const w=await setup(t)
 await w.a.cut(w.dst)
 await assert.rejects(w.issue(),{status:403})
 await w.a.allow(w.dst,['text'],0.25)
 const r=await w.issue()
 const info=await snapshot(w.ctx,r.query)
 assert.equal(info.summary.until,now()+900)
 await assert.rejects(w.issue(),{status:409})
 w.advance(5);await w.send()
 await assert.rejects(w.run(r,{policy:policyFor('different','model',id())}),{status:403})
 w.advance(900);await assert.rejects(w.run(r))
 assert.equal(w.calls.length,0)
})
test('one answer for two simultaneously active clients and multiple messages',async t=>{
 const w=await setup(t)
 const r=await w.issue()
 w.advance(2)
 await w.send();await w.send('/later second')
 const runs=await Promise.allSettled([w.run(r),w.run(r)])
 assert.equal(runs.filter(x=>x.status==='fulfilled'&&x.value).length,1)
 assert.equal(w.calls.length,1)
 assert.equal((await w.b.inbox(w.src)).length,1)
 w.start()
 await assert.rejects(w.run(r))
 assert.equal(w.calls.length,1)
})
test('only clear, bounded /later requests can trigger, even when a message contains commands',async t=>{
 const w=await setup(t)
 const r=await w.issue()
 w.advance(5)
 const ordinary=['/ask live','/later /ask nested','/later /later new','↪ Agent · /later future','/later ↪ Agent · content',
   '/later   ',' /later run','/later password = example123','/later \u202e test','/later '+'字'.repeat(301)]
 for(const s of ordinary){assert.equal(asLater(s),null);await w.send(s)}
 assert.equal(await w.run(r),null)
 assert.equal(w.calls.length,0)
 assert.equal(asQuestion('/later reply'),null)
 await w.send('/later \n translate /ask safely')
 assert.equal((await w.run(r)).acknowledged,true)
 assert.deepEqual(w.calls,['translate /ask safely'])
 assert.equal(w.providers.length,0)
})
test('both local and remote grant replacement invalidate the prior authority',async t=>{
 const w=await setup(t)
 const r=await w.issue()
 w.advance(3)
 await w.a.cut(w.dst);await w.a.allow(w.dst,['text'],1)
 await w.send()
 await assert.rejects(w.run(r),{status:403})
 assert.equal((await release(w.ctx,r.query)).state,'stopped')
 const newer=await w.issue()
 w.advance(3)
 await w.b.cut(w.src);await w.b.allow(w.src,['text'],1)
 await w.send()
 assert.equal((await snapshot(w.ctx,newer.query)).summary.state,'stopped')
 await assert.rejects(w.run(newer))
 assert.equal(w.calls.length,0)
})
test('owner can revoke before pickup, after claim and before signed commit',async t=>{
 const w=await setup(t)
 for(const phase of ['waiting','claimed','sealed']){
  const r=await w.issue()
  w.advance(5)
  await w.send()
  const stop=async()=>{assert.equal((await release(w.ctx,r.query)).state,'stopped')}
  if(phase==='waiting')await stop()
  await assert.rejects(w.run(r,{answer:async()=>{
   if(phase==='claimed')await stop()
   return 'safe text'
  },save:async()=>{if(phase==='sealed')await stop()}}))
  w.start()
  assert.equal((await snapshot(w.ctx,r.query)).summary.state,'stopped')
  await assert.rejects(w.run(r))
  assert.equal((await w.a.inbox(w.dst)).length,0)
 }
})
test('a pending cancellation or a prior read prevents inference',async t=>{
 const w=await setup(t)
 const r=await w.issue()
 w.advance(5)
 const opened=await w.send()
 await w.b.read(w.src,opened)
 assert.equal(await w.run(r),null)
 const cancelled=await w.send()
 await w.a.cancel(w.dst,cancelled)
 await assert.rejects(w.run(r),{status:403})
 assert.equal(w.calls.length,0)
})
test('same approval cannot be replayed, extended, commissioned by the peer or moved',async t=>{
 const w=await setup(t)
 const r=await w.issue()
 await assert.rejects(activate(w.ctx,r.query),{status:409})
 await assert.rejects(w.issue({seconds:3601}))
 await assert.rejects(w.issue({seconds:59}))
 await assert.rejects(release({...w.ctx,me:w.agents[0],peer:w.dst},r.query))
 const fake=structuredClone(r.query)
 fake.p.until++
 await assert.rejects(activate(w.ctx,fake))
 const bad=stamp(w.agents[0].signing,'agent.release',{id:id(),at:now(),src:w.dst,dst:w.src,booking:ref(r.query)})
 assert.equal((await w.transport(w.pins.pine.url+'/v1/cmd',{method:'POST',body:JSON.stringify(bad)})).status,403)
 assert.equal((await snapshot(w.ctx,r.query)).summary.state,'armed')
})
test('replayed idempotent allow cannot stop a later reservation for the same grant',async t=>{
 const w=await setup(t)
 const q=w.sent.find(x=>x.p?.kind==='allow'&&x.p.src===w.dst)
 const r=await w.issue()
 assert.equal((await w.b.submit(q)).data.rev,w.ctx.expectedGrant.rev)
 assert.equal((await snapshot(w.ctx,r.query)).summary.state,'armed')
})
test('a disconnection during activation can be resolved without a second booking',async t=>{
 let drop=true
 const w=await setup(t,{intercept:async(q,exec)=>{
  const response=await exec()
  if(drop&&q.p?.kind==='agent.reserve'){drop=false;throw Error('lost')}
  return response
 }})
 const q=await prepareReservation(w.ctx)
 await assert.rejects(activate(w.ctx,q),/lost/)
 const {summary}=await snapshot(w.ctx,q)
 assert.equal(summary.state,'armed')
 await release(w.ctx,q)
 await assert.rejects(activate(w.ctx,q),{status:409})
})
test('signed journal survives a lost finish response and no second model call is made',async t=>{
 let drop=true
 const w=await setup(t,{intercept:async(q,exec)=>{
  const r=await exec()
  if(drop&&q.p?.kind==='agent.finish'){drop=false;throw Error('lost')}
  return r
 }})
 const r=await w.issue()
 w.advance(4);await w.send()
 const out=await w.run(r)
 assert(out.acknowledged)
 assert(!drop)
 w.start()
 const retry=await reconcile(w.ctx,w.saved[0])
 assert.equal(out.reply,retry.reply)
 assert.equal((await w.a.inbox(w.dst)).length,1)
 assert.equal(w.calls.length,1)
 await assert.rejects(release(w.ctx,r.query),{status:409})
})
test('loss of the signed journal and unsafe model output remain fail-closed across restart',async t=>{
 const w=await setup(t)
 for(const trigger of ['save','unsafe','expired','cancel']){
  const r=await w.issue()
  w.advance(2);await w.send()
  const ac=new AbortController()
  await assert.rejects(w.run(r,{signal:ac.signal,save:()=>{throw Error('full disk')},answer:async()=>{
   if(trigger==='unsafe')return 'password: example123'
   if(trigger==='expired')w.advance(160)
   if(trigger==='cancel')ac.abort()
   return 'one answer'
  }}))
  w.start()
  await assert.rejects(w.run(r))
  const {summary}=await snapshot(w.ctx,r.query)
  assert(['stopped','interrupted'].includes(summary.state))
  assert.equal((await w.a.inbox(w.dst)).length,0)
 }
})
test('a slow model receives abort and the same reservation cannot be reused',async t=>{
 const w=await setup(t)
 const r=await w.issue()
 w.advance(10);await w.send()
 let aborted=false
 await assert.rejects(w.run(r,{timeoutMs:15,answer:(_,signal)=>new Promise(resolve=>{
   signal.addEventListener('abort',()=>{aborted=true;resolve('late')},{once:true})
 })}))
 assert(aborted)
 await assert.rejects(w.run(r))
 assert.equal((await snapshot(w.ctx,r.query)).summary.state,'stopped')
})
test('no omission of booking or cross-wiring of two sets of proofs',async t=>{
 const w=await setup(t)
 const records=[]
 for(let i=0;i<2;i++){
  const r=await w.issue()
  w.advance(3);await w.send()
  const out=await w.run(r,{answer:async()=>{
   const take=w.sent.find(x=>x.p?.kind==='agent.take'&&x.p.booking===ref(r.query))
   const {target,tag,rev,deadline,src,dst}=take.p
   const check=stamp(w.agents[1].signing,'agent.check',{id:id(),at:now(),src,dst,rev,target,tag,deadline,ticket:ref(take)})
   assert.equal((await w.transport(w.pins.pine.url+'/v1/cmd',{method:'POST',body:JSON.stringify(check)})).status,403)
   return 'authorized'
  }})
  await w.a.read(w.dst,out.reply)
  records.push(await evidence(w.ctx,r.query))
  w.advance(4)
 }
 for(const key of ['approval','report','read']){
  const rec=structuredClone(records[0])
  rec[key].receipt.p.at++
  assert.throws(()=>verifyLater(rec,w.pins))
  rec[key]=records[1][key]
  assert.throws(()=>verifyLater(rec,w.pins))
 }
})
test('daily limit counts cancelled bookings; it persists through a restart',async t=>{
 const w=await setup(t)
 for(let i=0;i<16;i++){
  const r=await w.issue()
  await release(w.ctx,r.query)
  w.advance(5)
 }
 w.start()
 await assert.rejects(w.issue(),{status:429})
 assert.equal(w.calls.length,0)
})
test('foreground wait recovers from a transient read outage, then claims once',async t=>{
 let failures=0
 const w=await setup(t,{intercept:async(q,exec)=>{
  if(q.p?.kind==='agent.waiting'&&++failures<=2)return new Response('{}',{status:503})
  return exec()
 }})
 const r=await w.issue()
 const delays=[]
 const result=await waitForReservation(w.ctx,r.query,async ms=>{
  w.advance(ms/1000);delays.push(ms)
  if(delays.length===3)await w.send('ordinary')
  if(delays.length===27)await w.send()
 })
 assert.equal(result.state,'delivered')
 assert.deepEqual(delays.slice(0,3),[10000,20000,25000])
 assert.equal(delays.length,27)
 assert.equal(w.calls.length,1)
})
test('foreground stops after a lost claim and cannot repeat across a process restart',async t=>{
 const w=await setup(t,{intercept:async(q,exec)=>{
  const r=await exec()
  return q.p?.kind==='agent.take'?new Response('{}',{status:503}):r
 }})
 const r=await w.issue()
 w.advance(5);await w.send()
 await assert.rejects(waitForReservation(w.ctx,r.query,()=>assert.fail('retry after claim')),{status:503})
 assert.equal(w.calls.length,0)
 w.advance(190);w.start()
 assert.equal((await snapshot(w.ctx,r.query)).summary.state,'interrupted')
 await assert.rejects(waitForReservation(w.ctx,r.query,()=>assert.fail()),{status:410})
})
test('the local wait never refreshes the booking deadline, can be stopped and never retries bad signatures',async t=>{
 const w=await setup(t)
 const r=await w.issue({seconds:100})
 const ac=new AbortController()
 await assert.rejects(waitForReservation({...w.ctx,signal:ac.signal},r.query,()=>ac.abort()),{name:'AbortError'})
 let elapsed=0
 await assert.rejects(waitForReservation(w.ctx,r.query,ms=>{elapsed+=ms;w.advance(ms/1000)}),{status:410})
 assert.equal(elapsed,85000)
 const bad=structuredClone(r.query)
 bad.p.policy='1'.repeat(64)
 await assert.rejects(waitForReservation(w.ctx,bad,()=>assert.fail()))
 assert.equal(w.calls.length,0)
})
test('foreground waiter respects an owner stop and caps transient failures',async t=>{
 let fail=false
 const w=await setup(t,{intercept:async(q,exec)=>{
  if(fail&&q.p?.kind==='agent.report')return new Response('{}',{status:502})
  return exec()
 }})
 const r=await w.issue()
 fail=true
 const delays=[]
 await assert.rejects(waitForReservation(w.ctx,r.query,ms=>{delays.push(ms);w.advance(ms/1000)}),{status:502})
 assert.deepEqual(delays,[10000,20000,40000])
 fail=false
 await assert.rejects(waitForReservation(w.ctx,r.query,async()=>{await release(w.ctx,r.query)}),{status:410})
 assert.equal(w.calls.length,0)
})
