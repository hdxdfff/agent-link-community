import test from 'node:test'
import nacl from '../mesh/vendor/nacl-fast.cjs'
import {verifyCard} from './card.mjs'
import assert from 'node:assert/strict'
import {world} from '../joint/fixture.mjs'
import {hash,now,id,stamp,ref,proof,check} from '../mesh/wire.mjs'
import {armOnce,asTurn,asQuestion,asLater} from '../assistant/sdk.mjs'
import {snapshot,release} from '../assistant/later.mjs'
import {converse} from './session.mjs'
import {binding,turnPolicy} from './protocol.mjs'
import {verifyTalk} from './receipt.mjs'
import {localTalk} from './runtime.mjs'

async function setup(t,options={}){
 const w=world(t,options),[a,b]=w.mailbox,[src,dst]=w.addresses
 await a.allow(dst,['text'],1)
 const expectedGrant=await b.allow(src,['text'],1)
 const calls=[],log=[],events=[],codes=[],texts=[]
 const send=async value=>{
  const r=await a.submit(a.prepare(dst,'text',value))
  assert.equal(r.data.state,'delivered')
  return r.data.id
 }
 const ctx={me:w.agents[1],peer:src,profile:w.pins,transport:w.transport,
  turns:3,seconds:300,policy:hash(id()),expectedGrant,
  answer:async(messages,signal)=>{
   assert(!signal.aborted)
   calls.push(structuredClone(messages))
   return 'report-'+calls.length
  },
  save:item=>log.push(item),sleep:async ms=>w.advance(ms/1000)}
 const handle=async e=>{
  events.push(e)
  if(e.state==='ready'){
   const box=await a.inbox(dst)
   const card=box.find(r=>r.id===e.id)
   assert(card)
   await a.read(dst,e.id)
   const {token:key,index}=await verifyCard(card.value,{src:dst,dst:src,pins:w.pins,nacl,rev:(await a.grant(dst)).rev,at:card.at})
   assert.equal(index,e.index)
   assert(!codes.includes(key))
   codes.push(key)
   return '/talk '+key+' '
  }
  if(e.state==='sent'){
   const packet=(await a.inbox(dst)).find(r=>r.id===e.reply)
   assert(packet.value.startsWith('↪ Agent · '))
   texts.push(packet.value)
   await a.read(dst,e.reply)
   assert.equal((await a.status(dst,e.request)).data.state,'read')
  }
 }
 ctx.notify=async e=>{
  const prefix=await handle(e)
  if(prefix)await send(prefix+'private-'+e.index)
 }
 return {...w,a,b,src,dst,calls,log,events,codes,texts,send,ctx,handle,
  run:extra=>converse({...ctx,...extra})}
}
test('an early timer wake must not produce a signed invitation before its opening second',async t=>{
 const w=await setup(t)
 let waits=0
 const proof=await w.run({turns:1,sleep:async ms=>{
  if(++waits===1)w.advance(.999)
  else w.advance(ms/1000)
 }})
 assert.equal(verifyTalk(proof,w.pins).confirmed,1)
 assert(waits>=2)
 assert.equal(w.events.filter(e=>e.state==='ready').length,1)
 assert.equal(w.calls.length,1)
})
test('a stalled UTC clock closes the slot without a message, claim or inference',async t=>{
 const w=await setup(t)
 let waits=0
 await assert.rejects(w.run({turns:1,sleep:async()=>{assert(++waits<=12)}}),e=>e.status===410)
 assert(waits>0&&waits<=12)
 assert.equal(w.calls.length,0)
 assert.deepEqual(w.events,[])
 assert.equal(w.sent.filter(q=>['send','agent.take','agent.finish'].includes(q.p?.kind)).length,0)
 const proof=w.log.find(item=>item.event==='closed').data
 assert.equal(verifyTalk(proof,w.pins).confirmed,0)
})
test('cancellation at a premature timer wake cannot send the invitation',async t=>{
 const w=await setup(t),controller=new AbortController()
 await assert.rejects(w.run({turns:1,signal:controller.signal,sleep:async()=>{
  w.advance(.998)
  controller.abort()
 }}),e=>e.name==='AbortError')
 assert.equal(w.calls.length,0)
 assert.equal(w.sent.filter(q=>q.p?.kind==='send').length,0)
})

test('three turns with fresh signed reservations, separate reads and volatile role history',async t=>{
 const w=await setup(t)
 const proof=await w.run({notify:async e=>{
  if(e.state==='read')w.start()
  await w.ctx.notify(e)
 }})
 assert.equal(w.calls.length,3)
 const transcript=[]
 for(let i=1;i<=3;i++){
  transcript.push({role:'user',content:'private-'+i})
  assert.deepEqual(w.calls[i-1],transcript)
  transcript.push({role:'assistant',content:'report-'+i})
 }
 assert.equal(w.texts.length,3)
 assert.deepEqual(w.events.map(e=>e.state),Array(3).fill(['ready','sent','read']).flat())
 assert.equal(w.providers.length,0)
 assert.equal(w.log.filter(e=>e.event==='finish').length,3)
 assert(!/private-|report-|\/talk /.test(JSON.stringify([w.log,w.sent])))
 const v=verifyTalk(JSON.parse(JSON.stringify(proof)),w.pins)
 assert.equal(v.state,'complete')
 assert.equal(v.signatures,26)
 assert.equal(v.confirmed,3)
 assert.equal(v.modelExecutionIndependentlyVerified,false)
 assert.equal(w.log.at(-1).event,'closed')
})
test('each question requires its own fresh prefix even when all messages come from the same contact',async t=>{
 const w=await setup(t)
 await w.send('/talk 0000000000000000 early')
 await w.run({notify:async e=>{
  const prefix=await w.handle(e)
  if(!prefix)return
  for(const s of ['hello','/ask wrong','/later other','↪ Agent · hi',prefix+'/talk no',prefix+'password=private'])await w.send(s)
  if(e.index!==1)await w.send('/talk '+w.codes[0]+' old')
  w.advance(1)
  await w.send(prefix+'private-'+e.index)
 }})
 assert.deepEqual(w.calls.map(m=>m.at(-1).content),['private-1','private-2','private-3'])
})
test('unknown prefixes, overlong UTF-8, controls and credential-shaped input do not route',()=>{
 const token='ab'.repeat(8),p='/talk '+token+' '
 for(const s of [undefined,p,p+' ',p+'↗ old',p+'↪ Agent · a',p+' /ask x',p+'令'.repeat(161),p+'key\u0000',p+'Bearer abcd',p+'x\ud800','/later hi'])assert.equal(asTurn(s,token),null)
 assert.equal(asTurn(p+'令'.repeat(160),token),'令'.repeat(160))
 assert.equal(asQuestion(p+'hello'),null)
 assert.equal(asLater(p+'hello'),null)
})
test('no turn is inferred from an unread answer',async t=>{
 const w=await setup(t)
 await assert.rejects(w.run({notify:async e=>{
  if(e.state==='sent'){w.advance(299);return}
  await w.ctx.notify(e)
 }}),{status:410})
 assert.equal(w.calls.length,1)
 assert.equal(w.codes.length,1)
 const v=verifyTalk(w.log.at(-1).data,w.pins)
 assert.equal(v.confirmed,0)
 assert.equal(v.state,'stopped')
})
test('cut and immediate regrant from either side cannot continue an old conversation',async t=>{
 const w=await setup(t)
 for(const side of ['sender','responder']){
  const i=w.calls.length
  const expectedGrant=await w.b.grant(w.src)
  await assert.rejects(w.run({expectedGrant,notify:async e=>{
   await w.ctx.notify(e)
   if(e.state==='read'&&e.index===1){
    const [api,peer]=side==='sender'?[w.a,w.dst]:[w.b,w.src]
    await api.cut(peer);await api.allow(peer,['text'],1)
   }
  }}),{status:403})
  assert.equal(w.calls.length,i+1)
  assert.equal(w.calls.at(-1).length,1)
  assert.equal(verifyTalk(w.log.at(-1).data,w.pins).confirmed,1)
 }
})
test('a proof cannot discard or reorder turns, swap relays, extend time, or substitute another model policy',async t=>{
 const w=await setup(t)
 const p=await w.run()
 for(const change of [
  r=>r.rounds.reverse(),r=>r.rounds.pop(),r=>r.rounds[1]=r.rounds[0],
  r=>r.plan.p.turns++,r=>r.plan.p.until++,r=>r.end.p.count--,
  r=>r.rounds[1].read.receipt.p.body+=' ',r=>r.rounds[0].approval.query.p.policy=hash(id()),
  r=>r.plan.p.policy=hash(id()),r=>r.extra=1]){
  const r=structuredClone(p)
  change(r)
  assert.throws(()=>verifyTalk(r,w.pins))
 }
 assert.throws(()=>verifyTalk(p,{cedar:w.pins.pine,pine:w.pins.cedar}))
 const {key,kind,...props}=p.plan.p
 const plan=stamp(w.ctx.me.signing,kind,{...props,id:id()})
 assert.throws(()=>binding(p.rounds[0].approval,{plan,index:1,previous:''},w.pins))
 assert.throws(()=>turnPolicy(plan,2,''))
})

test('budget, consent and expiry are checked before any reservation',async t=>{
 const w=await setup(t)
 for(const bad of [{turns:0},{turns:4},{turns:2.5},{seconds:179},{seconds:901},{policy:'auto'},
   {expectedGrant:{...w.ctx.expectedGrant,mask:3}},{expectedGrant:{...w.ctx.expectedGrant,rev:7}}]){
  await assert.rejects(w.run(bad))
 }
 assert.equal(w.log.length,0)
 assert.equal(w.calls.length,0)
})
test('two foreground owners cannot launch the same identity and an old prompt cannot restart a stopped turn',async t=>{
 const w=await setup(t)
 const stop=new AbortController()
 await assert.rejects(w.run({signal:stop.signal,notify:async e=>{
  if(e.state==='ready'){
   await assert.rejects(w.run(),{status:409})
   await w.ctx.notify(e)
   stop.abort()
  }
 }}))
 assert.equal(w.calls.length,0)
 const q=w.log.find(e=>e.event==='intent').data
 assert.equal((await snapshot(w.ctx,q)).summary.state,'stopped')
 const proof=await w.run({turns:1})
 assert.equal(verifyTalk(proof,w.pins).confirmed,1)
 assert.equal(w.calls.length,1)
 assert.equal(w.calls[0].length,1)
})
test('a stop from a second process while waiting, an unsolicited /later or a duplicate claim cannot invoke the model',async t=>{
 const w=await setup(t)
 await assert.rejects(w.run({notify:async e=>{
  if(e.state==='ready'){
   await w.ctx.notify(e)
   await w.send('/later anything')
   await release(w.ctx,w.log.find(e=>e.event==='intent').data)
  }
 }}),{status:410})
 assert.equal(w.calls.length,0)
 await assert.rejects(armOnce({...w.ctx,listenSeconds:60,dialogue:{}}),{status:403})
})
test('revocation, cancellation and deadline during generation suppress the result and stop the chain',async t=>{
 const w=await setup(t)
 for(const scenario of ['cancel','timeout','revoke']){
  let used=0
  await assert.rejects(w.run({answer:async()=>{
   used++
   if(scenario==='revoke')await w.a.cut(w.dst)
   if(scenario==='timeout')w.advance(200)
   if(scenario==='cancel'){
    const id=(await w.b.inbox(w.src))[0].id
    await w.a.cancel(w.dst,id)
   }
   return 'hidden'
  }}))
  assert.equal(used,1)
 }
 assert.equal(w.log.filter(e=>e.event==='finish').length,0)
 assert.equal(w.texts.length,0)
})
test('bounded adapter refuses tool requests, wrong roles, cloud tags, digest changes and truncated outputs',async()=>{
 const model='demo:1b'
 let digest=hash('one'),requests=0,inference=0,change=false,result
 const invoke=async(path,signal,body)=>{
  requests++
  if(path==='/api/tags')return {models:[{name:model,size:1,digest}]}
  assert.equal(path,'/api/chat')
  assert.deepEqual(body.options,{num_ctx:4096,num_predict:192,temperature:0})
  assert.deepEqual(body.messages,[{role:'user',content:'hello'}])
  assert.equal(body.tools,undefined)
  assert.equal(body.stream,false)
  inference++
  if(change)digest=hash(id())
  return result
 }
 await assert.rejects(localTalk('demo:cloud',id(),invoke))
 assert.equal(requests,0)
 const {answer}=await localTalk(model,id(),invoke)
 const signal=new AbortController().signal
 await assert.rejects(answer([{role:'system',content:'hello'}],signal))
 assert.equal(inference,0)
 const ok={model,done:true,message:{role:'assistant',content:'a'}}
 const run=()=>answer([{role:'user',content:'hello',tools:['anything']}],signal)
 for(const value of [{done:false},{done_reason:'length'},{remote_host:'test'}, {model:'alt'}, {message:{...ok.message,tool_calls:[]}}]){
  result={...ok,...value}
  await assert.rejects(run(),{status:422})
 }
 result=ok
 assert.equal(await run(),'a')
 change=true
 await assert.rejects(run(),{status:403})
 const count=inference
 await assert.rejects(run(),{status:403})
 assert.equal(inference,count)
})
test('suspicious output, excessive UTF-8, an abandoned write or a model error never leak a reply',async t=>{
 const w=await setup(t)
 for(const output of ['password=private','语'.repeat(241),'bad\u0000',null,'write-failed']){
  await assert.rejects(w.run({answer:async()=>{if(!output)throw Error('failed');return output},
   save:item=>{if(item.event==='finish')throw Error('disk full');w.log.push(item)}}))
 }
 assert.equal(w.texts.length,0)
 assert.equal(w.log.filter(e=>e.event==='finish').length,0)
})
test('unknown transport failure before and after a claim never repeats inference',async t=>{
 let waiting=0,finish=0
 const w=await setup(t,{intercept:async(msg,exec)=>{
  if(msg.p?.kind==='agent.waiting'&&waiting++===0)return new Response('',{status:503})
  if(msg.p?.kind==='agent.finish'){
   finish++
   await exec()
   return new Response('',{status:502})
  }
  return exec()
 }})
 const p=await w.run({turns:1})
 assert.equal(verifyTalk(p,w.pins).confirmed,1)
 assert.equal(w.calls.length,1)
 assert.equal(finish,1)
 assert.equal(waiting,2)
})
test('neither delayed read nor slow runtime can expand the original cut-off',async t=>{
 const w=await setup(t)
 await assert.rejects(w.run({seconds:180,notify:async e=>{
  await w.ctx.notify(e)
  if(e.state==='read')w.advance(120)
 }}),{status:410})
 assert.equal(w.log.filter(e=>e.event==='intent').length,1)
 assert.equal(w.calls.length,1)
})
test('restarting cannot raise the cap and an unaffordable session sends no invitation',async t=>{
 const w=await setup(t)
 for(let index=0;index<16;index++){
  w.start()
  if(index===14){
   const n=w.log.length
   await assert.rejects(w.run(),{status:429})
   assert.equal(w.events.at(-1).state,'insufficient')
   assert.equal(w.events.at(-1).available,2)
   assert.equal(w.log.length,n)
  }
  const stop=new AbortController()
  await assert.rejects(w.run({turns:1,signal:stop.signal,notify:async e=>{
   if(e.state==='ready'){await w.handle(e);stop.abort()}
  }}))
 }
 assert.equal(w.log.filter(e=>e.event==='opening').length,16)
 await assert.rejects(w.run(),{status:429})
 assert.equal(w.events.at(-1).available,0)
 assert.equal(w.calls.length,0)
})


test('the card checks both principals, opening, role, version, proof, expiry and caption before offering a reply',async t=>{
 const w=await setup(t)
 await w.run({turns:1,notify:async e=>{
  if(e.state==='ready'){
   const m=(await w.a.inbox(w.dst))[0]
   const ctx={src:w.dst,dst:w.src,pins:w.pins,nacl,at:m.at,rev:(await w.a.grant(w.dst)).rev}
   const card=await verifyCard(m.value,ctx)
   assert.equal(card.index,1)
   assert.equal(card.turns,1)
   for(const wrong of [{src:ctx.dst},{dst:ctx.src},{at:card.opens-1},{at:card.until-15},{rev:ctx.rev+1},
    {pins:{...ctx.pins,pine:ctx.pins.cedar}}])await assert.rejects(verifyCard(m.value,{...ctx,...wrong}))
   for(const altered of [m.value.replace('1/1','1/3'),m.value+'!',m.value.slice(0,48),m.value.repeat(2),
    m.value.replace(card.token,card.token.split('').map(c=>c==='e'?'a':'e').join(''))]){
    await assert.rejects(verifyCard(altered,ctx))
   }
   const [caption,body]=m.value.split('\nAL5.')
   for(const mutate of [
    x=>x.index++,x=>x.previous=hash('other'),x=>x.plan.p.policy=hash('substitute'),
    x=>x.approval.receipt.p.at--,x=>x.approval.query.p.until--,x=>x.mine=true,
    x=>x.approval.receipt.p.body+=' ',x=>x.plan.sig=x.approval.receipt.sig]){
    const data=JSON.parse(Buffer.from(body,'base64url'))
    mutate(data)
    await assert.rejects(verifyCard(caption+'\nAL5.'+Buffer.from(JSON.stringify(data)).toString('base64url'),ctx))
   }
  }
  await w.ctx.notify(e)
 }})
})
test('an independent local terminal may stop, check a receipt and export it once, without acting as the runtime',async t=>{
 const {mkdtempSync,writeFileSync,readFileSync,rmSync}=await import('node:fs')
 const {join}=await import('node:path')
 const {tmpdir}=await import('node:os')
 const {controls,exclusive,checkFile}=await import('./owner.mjs')
 const root=mkdtempSync(join(tmpdir(),'al5-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const w=await setup(t)
 const opts={...w.ctx,root}
 await exclusive(root,async()=>await assert.rejects(exclusive(root,()=>{}),{status:409}))
 await exclusive(root,async()=>{})
 const save=({event,index,data})=>{
  if(event==='plan')opts.name=data.p.id
  if(['plan','closed','intent'].includes(event)){
   const file=opts.name+'.talk.'+event+(event==='intent'?'.'+index:'')
   writeFileSync(join(root,file),JSON.stringify(data),{mode:0o600,flag:'wx'})
  }
 }
 await assert.rejects(w.run({save,notify:async e=>{
  if(e.state!=='ready')return
  assert.deepEqual((await controls({...opts,op:'talk-status'})).turns,['armed'])
  assert.deepEqual((await controls({...opts,op:'talk-stop'})).turns,['stopped'])
 }}),{status:410})
 assert.equal(w.calls.length,0)
 assert.equal((await controls({...opts,op:'talk-status'})).state,'stopped')
 const file=join(root,'proof.json')
 const s=await controls({...opts,file,op:'talk-proof'})
 assert.equal(s.confirmed,0)
 assert.equal(checkFile(file,w.pins).code,s.code)
 await assert.rejects(controls({...opts,file,op:'talk-proof'}),{code:'EEXIST'})
 assert.equal(JSON.parse(readFileSync(file)).rounds.length,0)
})

// The requester verifies both homes without seeing the owner's slot or retaining chat text.
function reviewer(w){
 const [src,dst]=w.addresses
 const h=w.nodes.cedar
 const q=({index=1,...override}={})=>{
  const a=w.log.find(x=>x.event==='opening'&&x.index===index).data
  const {booking,until,rev,other}=JSON.parse(a.receipt.p.body)
  return stamp(w.agents[0].signing,'talk.review',{src,dst,id:id(),at:now(),booking,
   rev:other,other:rev,until,target:'',reply:'',...override})
 }
 const observe=async question=>{
  const response=await h.command(question)
  const envelope=proof(response,w.pins.cedar.key,'proof',question)
  const hop=check(envelope.hop,w.pins.cedar.key,'hop','op from to at nonce tag version claim')
  assert.equal(hop.tag,ref(question))
  assert.equal(hop.op,'review')
  return proof(envelope.witness,w.pins.pine.key,'proof',envelope.hop)
 }
 return {q,observe}
}
test('invitee can identify a reserved question and the exact response through both relays',async t=>{
 const w=await setup(t)
 const {q,observe}=reviewer(w)
 const pairs=[]
 const record=await w.run({notify:async e=>{
  if(e.state==='ready'){
   const question=q({index:e.index})
   assert.deepEqual(await observe(question),{state:'open',tag:'',answerTag:'',code:''})
   await assert.rejects(observe(question),{status:409})
   const before=w.nodes.pine.one("SELECT count(*) AS n FROM agent_replies").n
   assert.equal(before,e.index-1)
  }
  if(e.state==='sent'){
   const fields={index:e.index,target:e.request,reply:e.reply}
   const ask=q(fields),status=await observe(ask)
   const row=id=>w.nodes.cedar.one("SELECT * FROM mail WHERE id=?",id)
   assert.deepEqual(status,{state:'linked',tag:row(e.request).tag,answerTag:row(e.reply).tag,code:''})
   assert.equal(row(e.reply).state,'delivered')
   await assert.rejects(observe(q({index:e.index})))
   if(e.index>1){
    await assert.rejects(observe(q({...fields,index:e.index-1})))
    await assert.rejects(observe(q({...fields,target:pairs[0].target})))
    await assert.rejects(observe(q({...fields,reply:pairs[0].reply})))
   }
   pairs.push(fields)
  }
  await w.ctx.notify(e)
 }})
 assert.equal(verifyTalk(record,w.pins).confirmed,3)
 assert.equal(w.calls.length,3)
 w.start()
 const {verifyLater}=await import('../assistant/later-receipt.mjs')
 for(const [i,pair] of pairs.entries()){
  const checked=await reviewer(w).observe(q(pair))
  assert.equal(checked.state,'linked')
  assert.equal(checked.code,verifyLater(record.rounds[i],w.pins).code)
 }
 w.advance(305)
 await assert.rejects(reviewer(w).observe(q(pairs[2])))
})
test('a signed text that copies a reply caption cannot replace a claimed answer',async t=>{
 const w=await setup(t)
 const {q,observe}=reviewer(w)
 await w.run({turns:1,notify:async e=>{
  if(e.state==='sent'){
   const fake=w.b.prepare(w.src,'text','↪ Agent · report-1')
   await w.b.submit(fake)
   const fields={target:e.request,reply:fake.p.id}
   await assert.rejects(observe(q(fields)),{status:403})
   const valid=q({...fields,reply:e.reply})
   assert.equal((await observe(valid)).state,'linked')
  }
  await w.ctx.notify(e)
 }})
 assert.equal(w.calls.length,1)
})
test('preflight rejects wrong sender, grant, home, reservation, deadlines and reused hop',async t=>{
 const w=await setup(t),{q,observe}=reviewer(w)
 await w.run({turns:1,notify:async e=>{
  if(e.state==='ready'){
   const legit=q()
   for(const bad of [{src:w.dst},{dst:w.src},{at:now()-60},{booking:hash(id())},
       {until:legit.p.until+1},{rev:legit.p.rev+1},{other:legit.p.other+1},
       {reply:id()},{target:id()},{unknown:'extra'}]){
    await assert.rejects(observe(q(bad)))
   }
   const tampered=q()
   tampered.p.at-=1
   await assert.rejects(observe(tampered))
   await observe(legit)
   const hop=w.sent.at(-1)
   assert.equal(hop.q.p.op,'review')
   assert.throws(()=>w.nodes.pine.hop(hop),{status:409})
   assert.throws(()=>w.nodes.pine.hop({...hop,msg:q()}))
  }
  await w.ctx.notify(e)
 }})
})
for(const side of [0,1])test('the old session cannot survive revocation and regrant on side '+side,async t=>{
 const w=await setup(t),{q,observe}=reviewer(w)
 await w.run({turns:1})
 const sent=w.events.find(e=>e.state==='sent')
 const fields={target:sent.request,reply:sent.reply}
 assert.equal((await observe(q(fields))).state,'linked')
 const api=w.mailbox[side],peer=w.addresses[1-side]
 await api.cut(peer)
 await assert.rejects(observe(q(fields)))
 await api.allow(peer,['text'],1)
 await assert.rejects(observe(q(fields)))
})
test('a local revocation while a signed response is in transit wins',async t=>{
 let race=false,w
 w=await setup(t,{intercept:async(msg,next)=>{
  const res=await next()
  if(race&&msg.q?.p.op==='review'){
   race=false
   await w.a.cut(w.dst)
  }
  return res
 }})
 await w.run({turns:1})
 const sent=w.events.find(e=>e.state==='sent'),{q,observe}=reviewer(w)
 race=true
 await assert.rejects(observe(q({target:sent.request,reply:sent.reply})))
 assert.equal(race,false)
 assert.equal(w.calls.length,1)
})

test('offline conversation inspector binds shuffled post-read reviews, never just delivery',async t=>{
 const {inspectConversation,matchConversation}=await import('./archive.mjs')
 const w=await setup(t)
 const {q}=reviewer(w)
 const pairs=[],before=[],after=[]
 const request=async fields=>{
  const query=q(fields),receipt=await w.nodes.cedar.command(query)
  return JSON.stringify({query,receipt})
 }
 const record=await w.run({notify:async e=>{
  if(e.state==='sent'){
   const pair={index:e.index,target:e.request,reply:e.reply}
   pairs.push(pair)
   before.push(await request(pair))
  }
  await w.ctx.notify(e)
 }})
 for(const pair of pairs)after.push(await request(pair))
 const opts={pins:w.pins,expectedCode:verifyTalk(record,w.pins).code}
 const file=JSON.stringify(record)
 const r=await matchConversation([after[2],file,after[1],after[0]],opts)
 assert.deepEqual([r.confirmed,r.checked,r.matched,r.signatures,r.paired,r.codeChecked],[3,3,3,38,true,true])
 assert.equal(r.modelVerified,false)
 for(const [i,t] of r.turns.entries()){
  assert.equal(t.request,pairs[i].target)
  assert.equal(t.answer,pairs[i].reply)
  assert.equal(t.code,t.review.readCode)
 }
 const pack={format:'agent-link/requester/1',authorization:record.plan,
  pairs:record.rounds.map(({approval},i)=>({approval,review:JSON.parse(after[i])}))}
 const text=JSON.stringify(pack),short=JSON.stringify({...pack,pairs:pack.pairs.slice(0,2)})
 const inspect=(...files)=>inspectConversation(files,{pins:w.pins})
 const a=await inspect(text)
 assert.deepEqual([a.kind,a.checked,a.approved,a.signatures,a.paired,a.modelVerified],
  ['requester',3,3,19,false,false])
 assert(!('state'in a||'code'in a||'confirmed'in a))
 assert(Object.isFrozen(a.reviews[1]))
 assert.deepEqual(a.reviews,r.turns.map(t=>t.review))
 const prefix=await inspect(short)
 assert.deepEqual([prefix.checked,prefix.signatures,prefix.paired],[2,13,false])
 assert.equal((await inspect(short,file)).matched,2)
 assert.equal((await inspect(file,short)).signatures,34)
 assert.deepEqual(await matchConversation([text,file],opts),r)
 assert.deepEqual(await matchConversation([file,text],opts),r)
 assert.deepEqual(await matchConversation([after[2],short,file],opts),r)
 for(const [files,reason]of [
  [[text],'need-owner'],[[short,file],'unpaired'],[[file,text,text],'mixed'],
  [[file,text,after[2]],'duplicate'],[[text,after[2]],'need-owner']
 ])await assert.rejects(matchConversation(files,opts),e=>e.reason===reason)
 for(const corrupt of [
  b=>{b.extra=true},b=>{b.format='agent-link/requester/2'},
  b=>{b.authorization.p.at++},b=>{b.pairs=[]},b=>b.pairs.reverse(),
  b=>b.pairs.splice(1,1),b=>b.pairs.push(b.pairs[2]),
  b=>{b.pairs[1].review=b.pairs[0].review},
  b=>{b.pairs[0].review=JSON.parse(before[0])},
  b=>{b.pairs[1].approval.receipt.p.at--},
  b=>{b.pairs[2].approval.query.p.rev++},
  b=>{b.pairs[1].review.receipt.p.body+=' '},
  b=>{b.pairs[1].review.query.p.id='1'.repeat(32)}
 ]){
  const b=JSON.parse(text)
  corrupt(b)
  await assert.rejects(inspect(JSON.stringify(b)),e=>e.reason==='invalid')
 }
 await assert.rejects(inspect(text.replace('{"format"', '{"format":"agent-link/requester/1","format"')),e=>e.reason==='invalid')
 await assert.rejects(inspect(text+' '.repeat(32000)),e=>e.reason==='invalid')
 const pending=await inspectConversation([file,before[0],after[1]],opts)
 assert.deepEqual([pending.checked,pending.matched,pending.paired],[2,1,false])
 assert.equal(pending.turns[0].review.readCode,'')
 assert.equal(pending.turns[2].review,null)
 const single=await inspectConversation([after[2]],{pins:w.pins})
 assert.equal(single.signatures,4)
 assert.equal(single.paired,false)
 assert.equal(single.kind,'answer')
 assert.equal(single.answer.readCode,r.turns[2].code)
 const bad=JSON.parse(after[0])
 bad.query.p.rev++
 for(const [files,reason] of [
  [[file,...before],'unpaired'],[[file,before[0],...after.slice(1)],'unpaired'],
  [[file,...after.slice(1)],'unpaired'],[[file,after[0],after[0]],'duplicate'],
  [[file,before[1],after[1]],'duplicate'],[[file,JSON.stringify(bad)],'invalid'],
  [[after[0],after[1]],'need-owner'],[[after[0]],'need-owner']
 ]){
  await assert.rejects(matchConversation(files,opts),e=>e.reason===reason)
 }
 assert.equal(w.calls.length,3)
})

// Regression for a wall-clock step while armOnce is awaiting a grant.
// The invitation must still satisfy the original signed opening second.
async function rollback(t,{jump=493,after,freeze=false}={}){
 const w=await setup(t)
 let opens,stepped=0,waits=0,checked=0
 const controller=new AbortController()
 const opts={turns:1,signal:controller.signal,
  save:async item=>{
   await w.ctx.save(item)
   if(item.event==='opening')opens=JSON.parse(item.data.receipt.p.body).opens
  },
  transport:async(url,init)=>{
   const q=JSON.parse(init.body)
   const response=await w.ctx.transport(url,init)
   if(opens&&q.p.kind==='grant'){
    checked++
    if(!stepped){
     assert.ok(now()>=opens)
     t.mock.timers.setTime(Date.now()-jump)
     stepped++
    }
   }
   return response
  },
  sleep:async ms=>{
   if(stepped&&now()<opens){
    waits++
    if(after)await after(w,controller)
    if(freeze)return
   }
   await w.ctx.sleep(ms)
  }}
 const stats=()=>({opens,stepped,waits,checked,sends:w.sent.filter(x=>x.p?.kind==='send'&&x.p.src===w.dst),
  take:w.sent.filter(x=>x.p?.kind==='agent.take'),books:w.sent.filter(x=>x.p?.kind==='agent.reserve')})
 return {w,stats,run:()=>w.run(opts)}
}
test('a 493ms UTC backstep during the last grant read recovers exactly one invitation',async t=>{
 const {w,run,stats}=await rollback(t)
 const proof=await run()
 const {opens,stepped,waits,checked,sends,take,books}=stats()
 assert.equal(verifyTalk(proof,w.pins).confirmed,1)
 assert.equal(stepped,1)
 assert.equal(waits,1)
 assert.ok(checked>=2)
 assert.equal(sends.length,1)
 assert.ok(sends[0].p.at>=opens)
 assert.equal(books.length,1)
 assert.equal(take.length,1)
 assert.equal(w.calls.length,1)
})
for(const cause of ['abort','revoke','freeze','large-backstep','expiry'])test('no send after late UTC correction and '+cause,async t=>{
 const {w,stats,run}=await rollback(t,{jump:cause==='large-backstep'?3020:493,freeze:cause==='freeze',
  after:async(w,controller)=>{
   if(cause==='abort')controller.abort()
   if(cause==='revoke')await w.b.cut(w.src)
   if(cause==='expiry')w.advance(305)
  }})
 await assert.rejects(run(),e=>cause==='abort'?e.name==='AbortError':e.status===(cause==='revoke'?403:410))
 const {stepped,waits,sends,take,books}=stats()
 assert.equal(stepped,1)
 assert.ok(waits<=12)
 assert.equal(sends.length+take.length+w.calls.length,0)
 assert.equal(books.length,1)
 assert.equal(w.events.length,0)
})

test('interruption reports a fixed stage without propagating private error text',async t=>{
 const w=await setup(t)
 const diagnostics=[]
 const error=Object.assign(Error('private runtime input'),{status:599})
 await assert.rejects(w.run({turns:1,interrupted:d=>{diagnostics.push(d);throw Error('ignored observer')},
  transport:async(url,init)=>{
   if(JSON.parse(init.body).p.kind==='send')throw error
   return w.ctx.transport(url,init)
  }}),e=>e===error)
 assert.deepEqual(diagnostics,[{state:'stopped',stage:'delivery',status:null,confirmed:0,cancelled:false,localProofSaved:true}])
 assert.equal(w.calls.length,0)
})
test('time regression and revocation are distinguishable even with zero turns',async t=>{
 const {w,run}=await rollback(t,{after:async w=>w.b.cut(w.src)})
 const reports=[]
 w.ctx.interrupted=d=>reports.push(d)
 await assert.rejects(run(),e=>e.status===403)
 assert.deepEqual(reports,[{state:'stopped',stage:'recheck',status:403,confirmed:0,cancelled:false,localProofSaved:true}])
})
