import test from 'node:test'
import assert from 'node:assert/strict'
import {world} from '../joint/fixture.mjs'
import {identity,verifyStatus} from '../mesh/sdk.mjs'
import {id,ref,stamp} from '../mesh/wire.mjs'
import {armOnce,asQuestion,reconcile} from './sdk.mjs'

async function setup(t,opts={}){
 const w=world(t,opts),[a,b]=w.mailbox,[src,dst]=w.addresses
 for(const [x,y] of [[a,dst],[b,src]])await x.allow(y,['text'],1)
 const saved=[],calls=[]
 const send=async(value='/ask 翻译这句：夜航延迟十二分钟')=>{
  const q=a.prepare(dst,'text',value)
  assert.equal((await a.submit(q)).data.state,'delivered')
  return q.p.id
 }
 const context={me:w.agents[1],peer:src,transport:w.transport,profile:w.pins,answer:async text=>{
  calls.push(text)
  return 'Night flight delayed by 12 minutes.'
 },save:q=>saved.push(q)}
 const run=(messageId,o={})=>armOnce({...context,messageId,...o}).then(r=>r.poll())
 return {...w,send,run,a,b,src,dst,saved,calls,context}
}

test('explicit one-shot decrypts and sends one signed answer, with separate read evidence',async t=>{
 const w=await setup(t)
 const target=await w.send()
 const r=await w.run(target)
 assert.equal(r.state,'delivered');assert.equal(r.acknowledged,true)
 assert.equal(verifyStatus(r.evidence,w.pins).state,'delivered')
 assert.equal(verifyStatus(await w.a.status(w.dst,target),w.pins).state,'read')
 const received=await w.a.inbox(w.dst)
 assert.equal(received.length,1)
 assert.equal(received[0].value,'↪ Agent · Night flight delayed by 12 minutes.')
 assert.equal(asQuestion(received[0].value),null)
 assert.equal(w.calls.length,1)
 const logged=JSON.stringify([w.saved,w.sent])
 for(const s of ['夜航','Night flight',w.context.me.box,w.context.me.signing.secret])assert(!logged.includes(s))
 await w.a.read(w.dst,r.reply)
 const restored=await reconcile(w.context,w.saved[0])
 assert.equal(verifyStatus(restored.evidence,w.pins).state,'read')
 await assert.rejects(w.run(target),{status:404})
 assert.equal(w.calls.length,1)
})
test('listen once excludes backlog, chatter and malformed commands without marking them read',async t=>{
 const w=await setup(t)
 for(let i=0;i<5;i++)await w.send('/ask before')
 const s=await armOnce({...w.context,listenSeconds:120})
 for(const x of ['hello','/ask ','/ask\nno',' /ask not requested','/ASK ping','↪ Agent · /ask loop','/ask '+ '中'.repeat(310),'/ask X\u202ex','/ask api_key=example-rejected'])await w.send(x)
 assert.equal(await s.poll(),null)
 assert.equal(w.calls.length,0)
 const accepted=await w.send()
 assert.equal((await s.poll()).request,accepted)
 assert.equal((await w.b.inbox(w.src)).length,4)
 await assert.rejects(s.poll(),{status:409})
 assert.equal(w.calls.length,1)
})
test('each run requires an explicit selector and a pinned active account',async t=>{
 const w=await setup(t),messageId=await w.send()
 await assert.rejects(armOnce(w.context))
 await assert.rejects(armOnce({...w.context,messageId,listenSeconds:120}))
 await assert.rejects(w.run(messageId,{me:{...w.context.me,homeKey:w.pins.cedar.key}}),{status:403})
 await assert.rejects(w.run(messageId,{me:{...identity('pine'),homeKey:w.pins.pine.key}}),{status:403})
 await assert.rejects(w.run(messageId,{peer:identity('cedar').address}),{status:403})
 await w.a.cancel(w.dst,messageId)
 await assert.rejects(w.run(messageId))
 assert.equal(w.calls.length,0)
})
test('grant replacement after arming cannot authorize a new message',async t=>{
 const w=await setup(t)
 const a=await armOnce({...w.context,listenSeconds:60})
 await w.b.cut(w.src);await w.b.allow(w.src,['text'],1)
 await w.send()
 await assert.rejects(a.poll(),{status:403})
 assert.equal(w.calls.length,0)
})
test('two clients racing on one ciphertext trigger only one invocation',async t=>{
 const w=await setup(t)
 const msg=await w.send()
 const results=await Promise.allSettled([w.run(msg),w.run(msg)])
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
 assert.equal(w.calls.length,1)
 w.start()
 await assert.rejects(w.run(msg))
 assert.equal(w.calls.length,1)
})
test('concurrent calls for different messages share one active slot per signer',async t=>{
 const w=await setup(t),m=await w.send(),n=await w.send()
 let release,entered
 const started=new Promise(resolve=>{entered=resolve})
 const wait=new Promise(resolve=>{release=resolve})
 const first=w.run(m,{answer:async()=>{entered();await wait;return 'done'}})
 await started
 await assert.rejects(w.run(n),{status:409})
 release()
 assert.equal((await first).state,'delivered')
 assert.equal(w.calls.length,0)
})
test('abandonment after claim survives a restart and expiration without another answer',async t=>{
 let interrupted=false
 const w=await setup(t,{intercept:async(q,go)=>{
  const r=await go()
  if(q.p?.kind==='agent.take'&&!interrupted){interrupted=true;throw Error('disconnected')}
  return r
 }})
 const msg=await w.send()
 await assert.rejects(w.run(msg))
 w.start();w.advance(180)
 await assert.rejects(w.run(msg),{status:404})
 assert.equal(w.calls.length,0)
})
for(const action of ['remote regrant','local cut','cancel','elapsed','abort','private output','bad output','disk full']){
 test('no reply escapes on '+action,async t=>{
  const w=await setup(t),signal=new AbortController(),msg=await w.send()
  await assert.rejects(w.run(msg,{signal:signal.signal,answer:async()=>{
   if(action==='remote regrant'){await w.a.cut(w.dst);await w.a.allow(w.dst,['text'],1)}
   if(action==='local cut')await w.b.cut(w.src)
   if(action==='cancel')await w.a.cancel(w.dst,msg)
   if(action==='elapsed')w.advance(200)
   if(action==='abort')signal.abort()
   if(action==='private output')return 'password: test-placeholder'
   if(action==='bad output')return {tool:'not text'}
   return 'Hello'
  },save:q=>{if(action==='disk full')throw Error('unavailable');w.saved.push(q)}}))
  assert.equal(w.nodes.pine.one("SELECT COUNT(*) n FROM mail WHERE dir='out'").n,0)
  w.start();await assert.rejects(w.run(msg))
  assert.equal(w.calls.length,0)
 })
}
test('request cancelled between final check and relay commit blocks incoming reply',async t=>{
 let w,msg
 w=await setup(t,{intercept:async(q,go)=>{
  if(q.q?.p.op==='put'&&q.q.p.claim)await w.a.cancel(w.dst,msg)
  return go()
 }})
 msg=await w.send()
 assert.equal((await w.run(msg)).state,'revoked')
 assert.equal((await w.a.inbox(w.dst)).length,0)
})
test('unavailable hop resumes from storage after alarm, no second model call',async t=>{
 let fail=true
 const w=await setup(t,{intercept:async(q,go)=>q.q?.p.op==='put'&&q.q.p.claim&&fail?new Response('',{status:503}):go()})
 const msg=await w.send()
 const sent=await w.run(msg)
 assert.equal(sent.state,'queued')
 assert.equal(sent.acknowledged,false)
 w.start();w.advance(18);fail=false
 await w.nodes.pine.alarm()
 const recovered=await reconcile(w.context,w.saved[0])
 assert.equal(recovered.state,'delivered')
 assert.equal(recovered.acknowledged,true)
 assert.equal(w.calls.length,1)
 assert.equal((await w.a.inbox(w.dst)).length,1)
})
for(const phase of ['before','after']){
 test('dropped finish response '+phase+' persistence reconciles without another invocation',async t=>{
  let lost=false
  const w=await setup(t,{intercept:async(q,go)=>{
   if(q.p?.kind==='agent.finish'&&!lost){
    lost=true
    if(phase==='after')await go()
    throw Error('lost')
   }
   return go()
  }})
  const msg=await w.send()
  const result=await w.run(msg)
  assert.equal(result.state,'delivered')
  const again=await reconcile(w.context,w.saved[0])
  assert.equal(again.reply,result.reply)
  assert.equal(w.calls.length,1)
  assert.equal((await w.a.inbox(w.dst)).length,1)
  const bad=structuredClone(w.saved[0]);bad.p.target=id()
  await assert.rejects(reconcile(w.context,bad))
 })
}
test('forged proof and signed message substitution rejected before model',async t=>{
 let attack=true,other
 const w=await setup(t,{intercept:async(q,go)=>{
  const reply=await go()
  if(q.p?.kind==='agent.get'){
   const r=await reply.json()
   if(attack){r.p.body='{}';return Response.json(r)}
   return Response.json(stamp(w.nodes.pine.key,'proof',{at:r.p.at,for:ref(q),body:JSON.stringify({packet:other})}))
  }
  return reply
 }})
 const msg=await w.send()
 await assert.rejects(w.run(msg))
 attack=false;other=w.a.prepare(w.dst,'text','/ask unrelated')
 await assert.rejects(w.run(msg))
 assert.equal(w.calls.length,0)
})
test('sliding 24-hour budget is at most 16 model starts per signing key',async t=>{
 const w=await setup(t)
 for(let i=0;i<16;i++)await w.run(await w.send())
 await assert.rejects(w.run(await w.send()),{status:429})
 assert.equal(w.calls.length,16)
})
test('model timeout cancels the callback and never retries',async t=>{
 const w=await setup(t)
 let aborted=false
 await assert.rejects(w.run(await w.send(),{timeoutMs:10,answer:async(_,signal)=>new Promise(()=>signal.addEventListener('abort',()=>{aborted=true}))}),{status:410})
 assert(aborted)
 assert.equal(w.saved.length,0)
})

import {getReceipt,verifyReceipt} from './receipt.mjs'
test('four signed records prove the exchange only after both acknowledgements',async t=>{
 const w=await setup(t),request=await w.send()
 const opts={...w.context,request}
 const r=await w.run(request)
 await assert.rejects(getReceipt(opts),{status:404})
 await w.a.read(w.dst,r.reply)
 const signed=await getReceipt(opts)
 const v=verifyReceipt(signed,w.pins)
 assert.equal(v.signatures,4)
 assert.equal(v.request,request)
 assert.equal(v.reply,r.reply)
 assert.equal(v.state,'read')
 assert.doesNotMatch(JSON.stringify(signed),/夜航|Night flight|private|secret|packet/)
 const wrong=structuredClone(w.pins)
 wrong.cedar.key=identity('cedar').signing.key
 assert.throws(()=>verifyReceipt(signed,wrong))
 await assert.rejects(getReceipt({...opts,me:{...identity('pine'),homeKey:w.pins.pine.key}}),{status:404})
 // Signing the outer receipt again cannot repair a broken end user's signature.
 const data=JSON.parse(signed.receipt.p.body)
 const claim=JSON.parse(data.notice.p.claim)
 claim.p.target=id()
 data.notice=stamp(w.nodes.cedar.key,'hop',{...data.notice.p,claim:JSON.stringify(claim)})
 const altered=stamp(w.nodes.pine.key,'proof',{...signed.receipt.p,body:JSON.stringify(data)})
 assert.throws(()=>verifyReceipt({query:signed.query,receipt:altered},w.pins))
 w.advance(200)
 await w.b.cut(w.src)
 assert.equal(verifyReceipt(await getReceipt(opts),w.pins).code,v.code)
 w.advance(86401)
 await w.nodes.pine.alarm()
 await assert.rejects(getReceipt(opts),{status:404})
 assert.equal(verifyReceipt(signed,w.pins).code,v.code)
})
test('two signed exchanges cannot swap read notices',async t=>{
 const w=await setup(t)
 async function round(){
  const request=await w.send(),r=await w.run(request)
  await w.a.read(w.dst,r.reply)
  return getReceipt({...w.context,request})
 }
 const a=await round(),b=await round()
 assert.throws(()=>verifyReceipt({...a,receipt:b.receipt},w.pins))
 const data=JSON.parse(a.receipt.p.body)
 data.notice=JSON.parse(b.receipt.p.body).notice
 const changed=stamp(w.nodes.pine.key,'proof',{...a.receipt.p,body:JSON.stringify(data)})
 assert.throws(()=>verifyReceipt({query:a.query,receipt:changed},w.pins))
})

test('an owner-pinned CLI grant cannot roll forward while loading a model',async t=>{
 const w=await setup(t)
 const expectedGrant=await w.b.grant(w.src)
 await w.b.cut(w.src)
 await w.b.allow(w.src,['text'],1)
 await assert.rejects(armOnce({...w.context,expectedGrant,listenSeconds:60}),{status:403})
 assert.equal(w.calls.length,0)
})
