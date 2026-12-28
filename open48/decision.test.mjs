import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {keypair,ref,now} from '../federation/wire.mjs'
import {sign} from './protocol.mjs'
import {Desk} from './worker.mjs'
import {auditDelivery} from './decision.mjs'

function setup(t,vote='accept',ttl=900){
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const storage={sql:{exec:(q,...args)=>({toArray:()=>db.prepare(q).all(...args)})},getAlarm:()=>true,
  transactionSync:fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}}
 let desk
 const boot=()=>{desk=new Desk({storage})}
 boot()
 const at=now()
 const send=(op,m,t=at)=>storage.transactionSync(()=>desk.handle(op,m,t))
 const caller=keypair(),provider=keypair(),foreign=keypair()
 const offer=sign(provider,'publish',{label:'example',peer:caller.key,limit:1,listed:0,until:at+ttl},at)
 const {service}=send('publish',offer)
 const call=sign(caller,'call',{service,text:'input-must-not-appear'},at)
 const {job}=send('call',call)
 const claim=sign(provider,'claim',{job},at)
 send('claim',claim)
 const answer=sign(provider,'answer',{job,claim:ref(claim),text:'result-must-not-appear'},at)
 const first=send('answer',answer)
 const confirm=sign(caller,'confirm',{job,answer:ref(answer),decision:vote},at)
 const keys={job,answer:ref(answer),confirm:ref(confirm)}
 const commit=()=>send('confirm',confirm).record
 const record={offer,call,claim,answer,confirm}
 const share=(until=at+75,key=caller,fields={},when=at)=>sign(key,'sharedecision',
  {...keys,provider:provider.key,until,...fields},when)
 const hide=(key=caller,when=at)=>sign(key,'closedecision',keys,when)
 const status=(key=caller,when=at)=>sign(key,'decisionstatus',keys,when)
 const read=(key=provider,fields={},when=at)=>sign(key,'readdecision',{job,answer:ref(answer),claim:ref(claim),...fields},when)
 const ack=(grant,key=provider,fields={},when=at)=>sign(key,'seendecision',{...keys,share:ref(grant),...fields},when)
 const audit=d=>auditDelivery(record,d,service,provider.key,caller.key)
 const counts=()=>[desk.sql('SELECT count(*) n FROM ratings')[0].n,
  desk.sql('SELECT quota FROM offers')[0]?.quota,desk.sql('SELECT count(*) n FROM decision_sharing')[0].n]
 const withdraw=()=>send('withdraw',sign(provider,'withdraw',{service},at))
 return {boot,at,send,caller,provider,foreign,service,job,answer,first,commit,record,share,hide,status,read,ack,audit,counts,
  withdraw,store:()=>desk,net:(url,opt)=>desk.fetch(new Request(url,opt))}
}
function unavailable(w,m=w.read(),at=w.at){
 const output=w.send('readdecision',m,at)
 assert.deepEqual(output,{request:ref(m),job:w.job,service:w.service,state:'unavailable'})
}
test('before and after the private decision providers see no vote until a separate release',async t=>{
 for(const vote of ['accept','dispute'])await t.test(vote,t=>{
  const w=setup(t,vote)
  unavailable(w)
  assert.throws(()=>w.send('sharedecision',w.share()))
  assert.deepEqual(w.counts(),[0,0,0])
  assert.deepEqual(w.commit(),w.record)
  unavailable(w)
  const initial=w.send('decisionstatus',w.status()).delivery
  assert.deepEqual(initial,{share:null,seen:null,closed:null})
  assert(!w.audit(initial).providerSigned)
  assert.deepEqual(w.counts(),[1,0,0])
  const share=w.share()
  const shared=w.send('sharedecision',share)
  w.boot()
  assert.deepEqual(w.send('sharedecision',share),shared)
  assert.throws(()=>w.send('sharedecision',w.share(w.at+300)))
  const q=w.read()
  const read=w.send('readdecision',q)
  assert.deepEqual(Object.keys(read).sort(),['confirm','job','request','seen','service','share','state'])
  assert.deepEqual(read.confirm,w.record.confirm)
  assert(!JSON.stringify(read).includes('must-not-appear'))
  assert.throws(()=>w.send('readdecision',q))
  assert.equal(w.audit(w.send('decisionstatus',w.status()).delivery).providerSigned,false)
  const received=w.ack(share)
  const first=w.send('seendecision',received)
  w.boot()
  assert.deepEqual(w.send('seendecision',received),first)
  assert.deepEqual(w.send('seendecision',w.ack(share)).seen,received)
  const report=w.audit(w.send('decisionstatus',w.status()).delivery)
  assert.equal(report.signatures,7)
  assert.equal(report.decision,vote)
  assert(report.providerSigned&&!report.humanReadConfirmed&&!report.modelExecutionConfirmed&&!report.workAuthorized)
  assert.deepEqual(w.counts(),[1,0,1])
  const close=w.hide()
  const stopped=w.send('closedecision',close)
  w.boot()
  assert.deepEqual(w.send('closedecision',close),stopped)
  assert.deepEqual(w.send('closedecision',w.hide()).delivery.closed,close)
  assert(w.audit(stopped.delivery).providerSigned&&w.audit(stopped.delivery).stopSigned)
  unavailable(w)
  assert.throws(()=>w.send('seendecision',received))
  assert.throws(()=>w.send('sharedecision',share))
  assert.deepEqual(w.send('answer',w.answer),w.first)
  assert.deepEqual(w.commit(),w.record)
  w.withdraw()
  assert.deepEqual(w.counts(),[1,0,0])
  assert.throws(()=>w.send('readdecision',w.read()))
  assert.throws(()=>w.send('decisionstatus',w.status()))
 })
})
test('closing wins before a delayed release, and does not change the signed decision',t=>{
 const w=setup(t)
 w.commit()
 const late=w.share()
 const close=w.send('closedecision',w.hide())
 assert(w.audit(close.delivery).stopSigned&&!w.audit(close.delivery).releaseSigned)
 w.boot()
 assert.throws(()=>w.send('sharedecision',late),{status:410})
 unavailable(w)
 assert.deepEqual(w.counts(),[1,0,1])
 assert.deepEqual(w.commit(),w.record)
})
test('expiration, refresh, stale reads and off-by-one boundaries',t=>{
 const w=setup(t,'accept',1000)
 w.commit()
 for(const until of [w.at,w.at-1,w.at+601,w.at+901])assert.throws(()=>w.send('sharedecision',w.share(until)))
 const end=w.at+600
 const grant=w.share(end)
 w.send('sharedecision',grant)
 assert.equal(w.send('readdecision',w.read(w.provider,{},end-1),end-1).state,'shared')
 unavailable(w,w.read(w.provider,{},end),end)
 assert.throws(()=>w.send('seendecision',w.ack(grant,w.provider,{},end-1),end))
 assert.throws(()=>w.send('sharedecision',w.share(end+20,w.caller,{},end),end))
 const q=w.status(w.caller,end)
 assert.deepEqual(w.send('decisionstatus',q,end).delivery.share,grant)
 assert.throws(()=>w.send('decisionstatus',q,end))
 assert.throws(()=>w.send('readdecision',w.read(),end))
 w.store().prune(w.at+1000)
 assert.deepEqual(w.counts(),[1,undefined,0])
})
test('caller identity, job, claim, return address, signature type and decision are inseparable',t=>{
 const w=setup(t,'accept',80)
 w.commit()
 for(const k of [w.foreign,w.provider]){
  assert.throws(()=>w.send('sharedecision',w.share(undefined,k)))
  assert.throws(()=>w.send('closedecision',w.hide(k)))
  assert.throws(()=>w.send('decisionstatus',w.status(k)))
 }
 assert.throws(()=>w.send('sharedecision',w.share(w.at+81)))
 for(const patch of [{job:'f'.repeat(64)},{answer:'a'.repeat(64)},{confirm:'a'.repeat(64)},
  {provider:w.foreign.key},{decision:'accept'},{service:w.service}]){
  assert.throws(()=>w.send('sharedecision',w.share(undefined,w.caller,patch)))
 }
 const s=w.share()
 w.send('sharedecision',s)
 for(const k of [w.caller,w.foreign]){
  assert.throws(()=>w.send('readdecision',w.read(k)))
  assert.throws(()=>w.send('seendecision',w.ack(s,k)))
 }
 for(const key of ['job','answer','claim','share','confirm']){
  assert.throws(()=>w.send('readdecision',w.read(w.provider,{[key]:'b'.repeat(64)})))
  assert.throws(()=>w.send('seendecision',w.ack(s,w.provider,{[key]:'b'.repeat(64)})))
 }
 assert.throws(()=>w.send('readdecision',w.status()))
 assert.throws(()=>w.send('closedecision',w.status()))
 assert(!w.send('decisionstatus',w.status()).delivery.seen)
})

import {Agent} from './sdk.mjs'
import {localTicket} from './decision-client.mjs'

test('both SDK roles can restart from their own saved record, with no automatic share or ACK',async t=>{
 const w=setup(t)
 const caller=keypair(),provider=keypair(),actions=[]
 const network=(addr,opts)=>{
  actions.push(addr.split('/').at(-1))
  return w.net(addr,opts)
 }
 const client=new Agent(caller,network),server=new Agent(provider,network)
 const service=await server.publish('test',caller.key)
 const job=await client.call(service,provider.key,'one fixed string')
 let ticket,runs=0
 const result=await server.serveTracked(service,caller.key,()=>{
  runs++
  return 'one fixed answer'
 },saved=>{ticket=saved})
 assert.equal(result,job)
 assert.equal(runs,1)
 assert.equal(actions.filter(s=>s==='working').length,2)
 assert(!JSON.stringify(ticket).includes('one fixed'))
 assert(!actions.some(x=>x.includes('decision')))
 w.boot()
 const providerSide=new Agent(provider,network).decisions()
 assert.equal(await providerSide.read(ticket),null)
 const original=await client.finish(service,provider.key,job,()=> 'accept')
 assert.equal(await providerSide.read(ticket),null)
 const side=new Agent(caller,network).decisions()
 const control=[original,service,provider.key]
 const deadline=now()+120
 const release=await side.share(...control,deadline)
 assert.equal(release.share.p.until,deadline)
 assert(!release.seen)
 const view=await providerSide.read(ticket)
 assert.equal(view.confirm.p.decision,'accept')
 assert(!view.seen)
 assert(!actions.includes('seendecision'))
 assert(!(await side.status(...control)).seen)
 w.boot()
 const signed=await providerSide.acknowledge(ticket,view)
 w.boot()
 assert.deepEqual((await providerSide.read(ticket)).seen,signed.seen)
 const r=await side.status(...control)
 assert.deepEqual(r.seen,signed.seen)
 const out=auditDelivery(original,r,service,provider.key,caller.key)
 assert(out.providerSigned&&!out.workAuthorized&&out.signatures===7)
 const closed=await side.close(...control)
 assert(closed.closed&&closed.seen)
 assert.equal(await providerSide.read(ticket),null)
 await assert.rejects(providerSide.acknowledge(ticket,view),{status:410})
 await assert.rejects(side.share(...control,deadline),{status:410})
 assert.equal(actions.filter(s=>s==='answer').length,1)
 assert.equal(actions.filter(s=>s==='confirm').length,1)
 assert.equal(runs,1)
})
test('no second execution or inference on lost grant, acknowledgement or close responses',async t=>{
 const w=setup(t)
 w.commit()
 const ticket=localTicket(w.provider,w.record,w.service,w.caller.key)
 const ops=[]
 const drop=async(url,opts)=>{
  ops.push(url.split('/').at(-1))
  const r=await w.net(url,opts)
  assert.equal(r.status,200)
  await r.body.cancel()
  throw new Error('lost')
 }
 const sender=new Agent(w.caller,drop).decisions()
 const recipient=new Agent(w.provider,drop).decisions()
 const caller=new Agent(w.caller,w.net).decisions()
 const provider=new Agent(w.provider,w.net).decisions()
 const args=[w.record,w.service,w.provider.key]
 await assert.rejects(sender.share(...args,w.at+60),/lost/)
 w.boot()
 assert((await caller.status(...args)).share)
 const view=await provider.read(ticket)
 await assert.rejects(recipient.acknowledge(ticket,view),/lost/)
 w.boot()
 assert((await provider.read(ticket)).seen)
 await assert.rejects(sender.close(...args),/lost/)
 w.boot()
 const final=await caller.status(...args)
 assert(final.closed&&final.seen)
 assert.equal(await provider.read(ticket),null)
 assert.deepEqual(ops,['sharedecision','seendecision','closedecision'])
 assert.deepEqual(w.counts(),[1,0,1])
})
test('a cancelled or undurable provider handoff cannot post an answer',async t=>{
 for(const where of ['before','after','storage','declined'])await t.test(where,async t=>{
  const w=setup(t)
  const caller=keypair(),provider=keypair()
  const a=new Agent(caller,w.net),b=new Agent(provider,w.net)
  const service=await b.publish('test',caller.key)
  const job=await a.call(service,provider.key,'fixed')
  let runs=0,saves=0
  const proxy=new Agent(provider,async(url,opt)=>{
   const r=await w.net(url,opt)
   if(url.endsWith('/claim')&&where==='before')await a.cancel(job)
   return r
  })
  await assert.rejects(proxy.serveTracked(service,caller.key,()=>{
   runs++
   return 'fixed'
  },async()=>{
   saves++
   if(where==='declined')return false
   if(where==='after')await a.cancel(job)
   else throw new Error('cannot save')
  }))
  assert.equal(runs,where==='before'?0:1)
  assert.equal(saves,runs)
  assert.equal(w.store().sql('SELECT COUNT(*) n FROM jobs WHERE state=?','answered')[0].n,1)
  assert.deepEqual(w.counts(),[0,0,0])
 })
})
test('the SDK rejects a mismatched ticket or participant before connecting',async t=>{
 const w=setup(t)
 w.commit()
 let count=0
 const fail=async()=>{count++;throw Error('network')}
 const caller=new Agent(w.caller,fail).decisions()
 const provider=new Agent(w.provider,fail).decisions()
 const ticket=localTicket(w.provider,w.record,w.service,w.caller.key)
 await assert.rejects(caller.read(ticket))
 await assert.rejects(provider.share(w.record,w.service,w.provider.key,w.at+60))
 await assert.rejects(caller.share(w.record,w.service,w.foreign.key,w.at+60))
 await assert.rejects(caller.share(w.record,w.service,w.provider.key,w.at+601))
 await assert.rejects(caller.share(w.record,w.service,w.provider.key,w.at+901))
 for(const key of ['until','caller','claim','job','answer','answerAt','service']){
  const modified=structuredClone(ticket)
  modified.p[key]='0'.repeat(64)
  await assert.rejects(provider.read(modified))
 }
 assert.equal(count,0)
})
test('no implicit acknowledgement for empty, altered, wrapped or stale replies',async t=>{
 const w=setup(t)
 w.commit()
 const share=w.share()
 w.send('sharedecision',share)
 const tix=localTicket(w.provider,w.record,w.service,w.caller.key)
 for(const patch of [x=>({...x,extra:null}),x=>({...x,request:'a'.repeat(64)}),
  x=>({...x,confirm:x.share}),x=>({...x,seen:x.confirm}),x=>({...x,state:'unavailable'})]){
  const a=new Agent(w.provider,async(url,init)=>Response.json(patch(await (await w.net(url,init)).json())))
  await assert.rejects(a.decisions().read(tix))
 }
 const json={'content-type':'application/json'}
 for(const r of [new Response('{"request":1,"request":2}',{headers:json}),
  new Response('x'.repeat(6001),{headers:json}),Response.redirect('https://example.org/'),
  new Response('null'),new Response('bad data',{headers:json})]){
  const client=new Agent(w.provider,async()=>r)
  await assert.rejects(client.decisions().read(tix))
 }
 assert(!w.send('decisionstatus',w.status()).delivery.seen)
})
