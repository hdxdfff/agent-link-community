import {test} from 'node:test'
import assert from 'node:assert/strict'
import {world} from '../joint/fixture.mjs'
import {id,stamp,now,ref,proof} from '../mesh/wire.mjs'
import {checksumReadbackProfile} from './readback.mjs'

const service=['request','result']

async function setup(t,part,{left=service,right=service}={}){
 let lose=false
 const w=world(t,{async intercept(e,pass){
  const answer=await pass()
  if(lose&&e?.q?.p?.op==='ack')throw Error('ack response lost')
  return answer
 }})
 const [a,b]=w.agents,[x,y]=w.mailbox
 const ga=await x.allow(b.address,left,1),gb=await y.allow(a.address,right,1)
 const request=x.prepare(b.address,'request',{service:'sha256',nonce:id()})
 await x.submit(request)
 let msg=request
 if(part==='result'){
  await y.read(a.address,request.p.id)
  msg=y.prepare(a.address,'result',{digest:'2'.repeat(64)},request.p.id)
  await y.submit(msg)
 }
 lose=true
 const [me,peer,home,other,g]=part==='result'?[a,b,'cedar','pine',ga]:[b,a,'pine','cedar',gb]
 const src=me.address,dst=peer.address,target=msg.p.id
 const ack=()=>stamp(me.signing,'read',{src,dst,id:id(),at:now(),target})
 const first=ack()
 const query=(extra={},signer=me,command='contact.service.readback')=>stamp(signer.signing,command,
  {src,dst,id:id(),at:now(),relay:w.pins[home].key,rev:g.rev,until:g.until,target,tag:ref(msg),
   intent:ref(first),repair:1,...(command==='contact.readback'?{}:{part}),...extra})
 const local=()=>w.nodes[home]
 const remote=()=>w.nodes[other]
 const lost=()=>assert.rejects(local().command(first),/ack response lost/)
 const state=()=>[local(),remote()].map(h=>h.one('SELECT state FROM mail WHERE id=?',target).state)
 const use=async q=>{
  const response=await local().command(q)
  const {hop,witness,recorded}=proof(response,local().key.key,'proof',q)
  assert.equal(hop.p.tag,ref(q))
  assert.equal(hop.p.op,'service.readback')
  const record=proof(witness,remote().key.key,'proof',hop)
  assert.equal(record.target,target)
  assert.equal(record.tag,ref(msg))
  assert.deepEqual(Object.keys(record),['target','tag','match','expires'])
  assert(!JSON.stringify(response).includes(first.p.id))
  return [record.match,recorded]
 }
 return {...w,local,remote,state,lost,use,ack,query,peer,me,src,dst,g,msg}
}

for(const part of service){
 test(part+' read survives loss on the return hop and a restart without sending another ack',async t=>{
  const w=await setup(t,part)
  const {query,state,lost,use,ack,providers,sent,remote}=w
  assert.deepEqual(checksumReadbackProfile,{version:1,mask:12,firstRead:true})
  const before=sent.filter(x=>x?.q?.p?.op==='ack').length
  const pending=query()
  assert.deepEqual(await use(pending),['pending',0])
  await assert.rejects(use(pending),{status:409})
  assert.deepEqual(state(),['delivered','delivered'])
  await lost()
  assert.deepEqual(state(),['delivered','read'])
  w.start()
  assert.deepEqual(await use(query({repair:0})),['confirmed',0])
  assert.deepEqual(await use(query({intent:ref(ack())})),['different',0])
  assert.deepEqual(state(),['delivered','read'])
  assert.deepEqual(await use(query()),['confirmed',1])
  assert.deepEqual(state(),['read','read'])
  assert.deepEqual(await use(query()),['confirmed',1])
  const intercepted=sent.filter(e=>e?.q?.p?.op==='service.readback').at(-1)
  assert.throws(()=>remote().hop(intercepted),{status:409})
  assert.equal(sent.filter(x=>x?.q?.p?.op==='ack').length,before+1)
  assert.equal(providers.length,0)
 })

 test(part+' cannot change kind, actor, scope, original envelope or grant',async t=>{
  const {use,query,peer,g,lost,state}=await setup(t,part)
  await lost()
  for(const changes of [{part:'text'},{part:part==='result'?'request':'result'},{part:undefined},
    {target:id()},{intent:'x'},{tag:ref(query())},{relay:peer.signing.key},{repair:true},
    {until:g.until+1},{rev:g.rev+1},{grant:12},{at:now()-65}]){
   await assert.rejects(async()=>use(query(changes)))
  }
  await assert.rejects(use(query({},peer)))
  await assert.rejects(use(query({},undefined,'contact.readback')))
  assert.deepEqual(state(),['delivered','read'])
 })

 for(const k of ['left','right']){
  test(part+' cannot be reconciled with a broader grant on '+k,async t=>{
   const {query,use,state}=await setup(t,part,{[k]:[...service,'text']})
   await assert.rejects(use(query()))
   assert.deepEqual(state(),['delivered','delivered'])
  })
 }

 test(part+' reconciliation stops if the receiving home closes during a query',async t=>{
  const {query,use,lost,src,dst,me,g,local,state}=await setup(t,part)
  await lost()
  const h=local(),cross=h.cross.bind(h)
  h.cross=async(...args)=>{
   const out=await cross(...args)
   await h.command(stamp(me.signing,'cut',{src,dst,id:id(),at:now(),rev:g.rev}))
   return out
  }
  await assert.rejects(use(query()))
  assert.deepEqual(state(),['revoked','read'])
 })
}
