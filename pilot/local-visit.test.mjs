// Local-only transport. Both relay identities live in disposable SQLite stores.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pair} from './fixture.mjs'
import {Trial} from './worker.mjs'
import {sendControl,signedControl} from './client.mjs'
import {issueOffer,localID,agreement,reserve,visit,localVisit,inspectOffer} from './protocol.mjs'
import {stamp,id,now,keypair} from '../mesh/wire.mjs'

async function sandbox(t){
 const p=await pair(t)
 const [host,plain]=p.nodes,here=p.endpoints[0]
 const guest=new Trial({storage:plain.store},{NAME:p.hosts[1],OWNER:p.owners[1].key,LOCAL_VISITOR:true})
 const there=localID(guest.key.key)
 const card=stamp(guest.key,'trial.local.card',{operator:p.owners[1].key,origin:there,name:p.hosts[1],at:now()})
 const offer=(i,c,wait,target)=>issueOffer(c,p.owners[i],p.agents[i].address,wait,target)
 const offers=[offer(0,p.cards[0],3600,here),offer(1,card,0,here)]
 const deal=agreement(offers)
 const vote=reserve(deal,0,p.owners[0],p.agents[0].signing)
 const send=(op,v)=>sendControl(deal,0,signedControl(deal,0,p.owners[0],op,v),p.transport)
 const invitation=(await send('open',vote)).invitation
 const approval=visit(deal,1,p.owners[1],p.agents[1].signing,invitation,120)
 const control=(op,v)=>signedControl(deal,1,p.owners[1],op,v)
 const open=()=>guest.control(control('open',approval),there)
 const msg=(mode,data,key=guest.key,extra={})=>stamp(key,'trial.hop',{code:deal.code,side:1,at:now(),id:id(),mode,body:JSON.stringify(data),...extra})
 const load=()=>host.load(deal.code,true)
 const redirect=()=>host.hop(msg('ready',{vote:approval}),here)
 return {p,host,plain,guest,here,there,card,offer,offers,deal,send,approval,control,open,msg,load,ready:redirect}
}
test('the outbound-only visitor and a public operator cannot be silently substituted',async t=>{
 const {p,offer,offers,deal,here,card,plain,guest,there,approval,control}=await sandbox(t)
 assert.equal(deal.protocol,localVisit)
 assert.equal(deal.commonNamespace,null)
 assert.equal(agreement(offers.slice().reverse()).code,deal.code)
 const publicHost=offer(0,p.cards[0],3600),publicGuest=offer(1,p.cards[1],0)
 const appointment=agreement([publicHost,publicGuest])
 assert.notEqual(deal.code,appointment.code)
 for(const f of [
  ()=>agreement([publicHost,offers[1]]),
  ()=>agreement([offers[0],publicGuest]),
  ()=>agreement([offers[0],offer(1,card,0,p.endpoints[1])]),
  ()=>offer(1,card,3600,here),
  ()=>offer(1,p.cards[1],0,here),
  ()=>offer(0,p.cards[0],3600,p.endpoints[1]),
  ()=>offer(1,card,0,here+'/v1/pilot/card'),
  ()=>offer(1,card,0,there),
  ()=>offer(1,card,0,'http://localhost'),
  ()=>offer(1,card,0),
 ])assert.throws(f)
 const altered=structuredClone(offers[1])
 altered.binding.p.endpoint=p.endpoints[1]
 assert.throws(()=>inspectOffer(altered))
 await assert.rejects(plain.control(control('open',approval),there),{status:403})
 await assert.rejects(guest.control(control('open',approval),p.endpoints[1]),{status:403})
 assert.equal(plain.own(deal.code),undefined)
})
test('two signed roles and a first acknowledgement are required for a reverse check',async t=>{
 const {host,p,here,send,msg,approval,load}=await sandbox(t)
 const action=x=>host.hop(x,here)
 const wrong=keypair()
 assert.throws(()=>action(msg('ready',{vote:approval},wrong)))
 assert.throws(()=>action(msg('ready',{vote:approval},undefined,{at:now()-100})))
 assert.throws(()=>action(msg('ready',{vote:approval},undefined,{side:0})))
 assert.throws(()=>action(msg('pull',{ack:'0'.repeat(64)})))
 assert.equal(load().votes[1],null)
 const signed=msg('ready',{vote:approval})
 const enc=JSON.stringify(signed)
 const req=body=>host.fetch(new Request(here+'/v1/pilot/hop',{method:'POST',body}))
 assert.equal((await req('{"p":{},'+enc.slice(1))).status,400)
 assert.equal(load().votes[1],null)
 assert.equal((await req(enc)).status,200)
 assert.equal((await req(enc)).status,409)
 const first=load()
 assert.throws(()=>action(msg('assist',{ack:'0'.repeat(64)})))
 assert.throws(()=>action(msg('pull',{ack:'0'.repeat(64)})))
 assert.throws(()=>action(msg('return',{answer:{}})))
 await assert.rejects(send('step'),{status:403})
 assert.deepEqual(load(),first)
 assert.deepEqual(first.legs,[null,null])
 assert.equal(p.requests.filter(r=>r.mode).length,0)
})
test('an approved local visit uses just its pinned origin, with no redirect or response substitution',async t=>{
 const {open,guest,control,there,here,p,deal,load,host}=await sandbox(t)
 await open()
 const url=here+'/v1/pilot/hop',modes=[]
 let first
 const real=t.mock.method(globalThis,'fetch',async(path,init)=>{
  assert.equal(path,url)
  assert.equal(init.redirect,'manual')
  assert.equal(init.credentials,'omit')
  const q=JSON.parse(init.body)
  modes.push(q.p.mode)
  const r=await p.transport(path,init)
  assert.equal(r.status,200)
  if(!first){
   first=await r.text()
   return new Response(null,{status:307,headers:{location:p.endpoints[1]}})
  }
  return r
 })
 const step=()=>guest.control(control('step'),there)
 await assert.rejects(step())
 assert.equal(modes.length,1)
 const json=text=>new Response(text,{headers:{'content-type':'application/json'}})
 for(const response of [
  ()=>json(first),
  ()=>json('{"p":{},'+first.slice(1)),
  ()=>json(' '.repeat(9500)),
  ()=>new Response(first),
  ()=>json(new Uint8Array([0xff,0xfe])),
  ()=>json('{}')
 ]){
  real.mock.mockImplementationOnce(async()=>response())
  await assert.rejects(step())
  assert.equal(guest.load(deal.code).votes[0],null)
  assert.deepEqual(load().legs,[null,null])
 }
 await step()
 assert.deepEqual(modes,['ready','ready','ask','ack','pull','return'])
 assert.equal(guest.load(deal.code,true).phase,'complete')
 assert.equal(load().phase,'active')
 await assert.rejects(host.step(deal.code,here),{status:403})
 await guest.control(control('collect'),there)
 assert.equal(load().phase,'complete')
 assert.equal(modes.at(-1),'closed')
 assert.deepEqual(load().legs,guest.load(deal.code,true).legs)
})
test('a visitor that has closed cannot finish a response in flight',async t=>{
 const {open,guest,there,control,p,deal,load}=await sandbox(t)
 await open()
 t.mock.method(globalThis,'fetch',async(path,init)=>{
  const r=await p.transport(path,init)
  if(JSON.parse(init.body).p.mode==='pull')await guest.control(control('close'),there)
  return r
 })
 await assert.rejects(guest.control(control('step'),there),{status:410})
 assert.equal(guest.load(deal.code,true).phase,'closed')
 assert.equal(load().phase,'active')
 assert.deepEqual(Object.keys(load().legs[0]),['challenge'])
 assert.deepEqual(p.requests.filter(r=>r.mode).map(r=>r.mode),['ready','ask','ack','pull'])
})
