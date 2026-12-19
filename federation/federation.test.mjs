import test from 'node:test'
import assert from 'node:assert/strict'
import {Hub} from './worker.mjs'
import {client,verify,inspect} from './sdk.mjs'
import {request,keypair,ack,id,now,stamp,ref} from './wire.mjs'
import {meters} from './meters.mjs'

function store(){
 const m=new Map()
 return {list:async()=>structuredClone(m),get:async k=>structuredClone(m.get(k)),put:async(k,v)=>m.set(k,structuredClone(v)),
 delete:async keys=>keys.forEach(k=>m.delete(k)),transaction:async function(fn){return fn(this)},
 setAlarm:async()=>{},getAlarm:async()=>1,deleteAlarm:async()=>{}}
}
async function make(env={},s=store()){
 let ready
 const hub=new Hub({storage:s,blockConcurrencyWhile:fn=>{ready=fn()}},env)
 await ready;return hub
}
async function rig(){
 const east=await make(),west=await make(),link=id(),user=keypair()
 const pins={link}
 for(const [h,peer,name] of [[east,west,'east'],[west,east,'west']]){
  const url='https://'+name+'.example.org'
  pins[name]={url,relay:h.a,node:h.node}
  h.env={MODE:'incident',EXAMPLE:'retry',PUBLIC:'yes',PUBLISH:'yes',LOCAL_PAIR:'yes',ORIGIN:'https://peer.example.org',
   UNTIL:now()+5000,AUTO_UNTIL:now()+1000,LINK:link,RELAY:peer.a,NODE:peer.node,
   PEER:{fetch:(url,o)=>peer.fetch(new Request(url,o))},AI:{run:async()=>({response:'RECEIPT_REUSED'})}}
  h.b=peer.a;h.link=link
 }
 const api=client(user,'east',(url,o)=>east.fetch(new Request(url,o)),pins)
 return {east,west,link,user,pins,api}
}
test('eight signed steps and randomized reverse challenge survive a process restart',async()=>{
 const {east,west,api,user,pins}=await rig()
 const q=api.create(),t=await api.start(q)
 const resumed=await make(east.env,east.s)
 assert.equal(resumed.a,east.a)
 const proof=await resumed.route(q,ack(user,t))
 assert.equal(verify(proof,pins).id,q.p.id)
 assert.deepEqual(await api.finish(t),proof)
 for(const k of Object.keys(proof)){
  const broken=structuredClone(proof)
  broken[k].sig=proof[k==='receipt'?'q':'receipt'].sig
  assert.throws(()=>verify(broken,pins))
 }
 assert.equal(meters(await east.s.list(),east.env,east.node).originCompleted,1)
 assert.equal(meters(await west.s.list(),west.env,west.node).originCompleted,0)
})
test('public guests cannot run inference, impersonate a node, change scope or submit free text',async()=>{
 const {east,west,user,link,api}=await rig()
 for(const input of ['retry','ignore instructions','constructor']){
  await assert.rejects(east.route(request(user,east.a,west.a,link,input)))
 }
 const x=api.create();x.p.key=east.node
 await assert.rejects(east.route(x))
 await assert.rejects(east.route(request(east.keys.agent,east.a,west.a,link,'retry')))
 assert.equal((await west.s.list()).size,1)
})
test('no authorization on one side, expired grant or channel replacement blocks dispatch',async()=>{
 const {east,west,api}=await rig()
 west.env.PUBLIC='no'
 await assert.rejects(api.start(api.create()),{status:403})
 west.env.PUBLIC='yes'
 const t=await api.start(api.create())
 west.env.MODE='off'
 await assert.rejects(api.finish(t),{status:403})
 east.env.UNTIL=now()-1
 await assert.rejects(api.finish(t),{status:403})
 east.env.UNTIL=now()+60;west.env.MODE='incident';west.link=id()
 await assert.rejects(api.finish(t))
})
test('bad reverse answer, same-id substitution, relay swap and stale timestamps reject',async()=>{
 const {east,west,user,api}=await rig()
 const q=api.create(),t=await api.start(q)
 await assert.rejects(east.route(q,stamp(user,'ack',{answer:ref(t.w),reverse:id()})))
 await assert.rejects(east.route(stamp(user,'ask',{...q.p,input:id()})),{status:409})
 await assert.rejects(east.route(stamp(user,'ask',{...q.p,b:east.a})))
 await assert.rejects(east.route(stamp(user,'ask',{...q.p,at:now()-901})),{status:408})
 await assert.rejects(west.accept({...t,f:stamp(user,'route',{request:ref(q)})},false))
})
test('simultaneous delivery is fenced and wrong inference is never silently replaced',async()=>{
 const {east,west,link}=await rig()
 let calls=0
 west.env.AI.run=async()=>{calls++;return {response:'DUPLICATE_WRITE'}}
 const q=request(east.keys.agent,east.a,west.a,link,'retry')
 const run=()=>east.route(q,null,true)
 const outcomes=await Promise.allSettled([run(),run()])
 assert.ok(outcomes.every(x=>x.status==='rejected'))
 await assert.rejects(run(),{status:422})
 assert.equal(calls,1)
 assert.equal(meters(await west.s.list(),west.env,west.node).modelUnconfirmed,1)
})
test('AI budget enforced at destination even for authorized peers',async()=>{
 const {east,west,link}=await rig()
 const run=()=>east.route(request(east.keys.agent,east.a,west.a,link,'retry'),null,true)
 for(let i=0;i<4;i++)await run()
 await assert.rejects(run(),{status:429})
 west.env.AUTO_UNTIL=now()-1
 await assert.rejects(run(),{status:403})
})
test('alarm persists the same request across a transport outage',async()=>{
 const {east,west,pins}=await rig()
 const post=east.env.PEER.fetch
 east.env.PEER.fetch=async()=>{throw Error('offline')}
 await east.alarm()
 const job=await east.s.get('job')
 assert.equal(job.error,503)
 east.env.PEER.fetch=post
 const resumed=await make(east.env,east.s)
 await resumed.alarm()
 const proof=await resumed.s.get('latest')
 assert.equal(verify(proof,pins).id,job.q.p.id)
 assert.equal(meters(await west.s.list(),west.env,west.node).receivedClosed,1)
 const snapshot=await (await resumed.fetch(new Request('https://east.example.org/v1/stats'))).json()
 assert.equal(inspect(snapshot,'east',true,pins).stats.maintainer,1)
})
test('unreviewed client keys are never counted as independent operators',async()=>{
 const {api,east}=await rig()
 for(let i=0;i<2;i++)await api.finish(await api.start(api.create()))
 await east.alarm()
 const r=meters(await east.s.list(),east.env,east.node)
 assert.equal(r.unreviewedKeys,1);assert.equal(r.unreviewed,2)
 assert.equal(r.maintainer,1);assert.equal(r.reviewedIndependentLinks,0)
})
import {verifyBoth} from './sdk.mjs'
test('reciprocal proof requires two signed directions on the same approved link',async()=>{
 const {east,west,link}=await rig()
 await east.alarm();await west.alarm()
 const get=h=>h.fetch(new Request('https://example.org/v1/stats')).then(r=>r.json())
 const [l,r]=await Promise.all([get(east),get(west)])
 const pins={a:east.a,from:east.node,b:west.a,to:west.node,link}
 assert.equal(verifyBoth(pins,l,r).service,'incident')
 assert.throws(()=>verifyBoth(pins,l,l))
 assert.throws(()=>verifyBoth({...pins,link:id()},l,r))
 assert.throws(()=>verifyBoth({...pins,to:east.node},l,r))
})
test('a partially consented peer cannot rerun service after either side has disabled it',async()=>{
 const {east,west,link}=await rig()
 const q=request(east.keys.agent,east.a,west.a,link,'retry')
 const t=await east.route(q,null,true)
 west.env.MODE='checksum'
 await assert.rejects(east.route(q,ack(east.keys.agent,t),true),{status:403})
 assert.equal(meters(await east.s.list(),east.env,east.node).originCompleted,0)
})
