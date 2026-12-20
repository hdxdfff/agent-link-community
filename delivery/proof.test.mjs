import test from 'node:test'
import assert from 'node:assert/strict'
import {world} from '../joint/fixture.mjs'
import {id,now,ref} from '../mesh/wire.mjs'
import {armOnce} from '../assistant/sdk.mjs'
import {capture,checkReceipt,encodeDelivery} from './node.mjs'
import {parseDelivery} from './proof.mjs'
async function setup(t,options={},text='an example that must never appear in a receipt'){
 const w=world(t,options)
 const [a,b]=w.mailbox,[src,dst]=w.addresses
 await a.allow(dst,['text'],1)
 const grant=await b.allow(src,['text'],1)
 const sent=a.prepare(dst,'text',text)
 await a.submit(sent)
 const match={src,dst,id:sent.p.id,tag:ref(sent),pins:w.pins}
 const current=()=>a.status(dst,match.id)
 const check=async()=>capture(await current(),match)
 return {...w,a,b,src,dst,check,current,match,grant,mid:match.id}
}
test('delivery and read are different attestations linked to one ciphertext, no execution inferred',async t=>{
 const w=await setup(t)
 const {record,result}=await w.check()
 assert.equal(result.state,'delivered')
 assert.equal(result.signatures,4)
 assert(!result.clientRead&&result.deliveredAt===now()&&!result.executionConfirmed)
 assert(!encodeDelivery(record).includes('an example'))
 assert.deepEqual(await checkReceipt(parseDelivery(encodeDelivery(record)),w.pins),result)
 assert.equal((await w.b.inbox(w.src)).length,1)
 assert.equal((await w.check()).result.code,result.code)
 w.advance(2)
 await w.b.read(w.src,w.mid)
 const read=await w.check()
 assert.equal(read.result.readAt,now())
 assert.notEqual(read.result.code,result.code)
 assert(read.result.clientRead&&!read.result.executionConfirmed)
 await assert.rejects(w.a.cancel(w.dst,w.mid),{status:409})
 w.advance(3);w.start()
 assert.equal((await w.check()).result.code,read.result.code)
 await w.a.cut(w.dst)
 await w.b.cut(w.src)
 w.advance(200000)
 assert.deepEqual(await checkReceipt(read.record,w.pins),read.result)
 assert.equal(w.providers.length,0)
})
test('cancel before inbox stops retrieval, with historical delivery still explicit',async t=>{
 const w=await setup(t)
 const d=await w.check()
 assert.equal((await w.a.cancel(w.dst,w.mid)).state,'cancelled')
 const s=await w.check()
 assert.equal(s.result.state,'cancelled')
 assert.equal(s.result.deliveredAt,d.result.deliveredAt)
 assert(!s.result.clientRead)
 assert.deepEqual(await w.b.inbox(w.src),[])
 assert.equal(w.providers.length,0)
})
test('a cancelled downloaded text is not erased and can no longer be acknowledged as a new read',async t=>{
 const w=await setup(t)
 assert.equal((await w.b.inbox(w.src)).length,1)
 await w.a.cancel(w.dst,w.mid)
 await assert.rejects(w.b.read(w.src,w.mid))
 assert.equal((await w.check()).result.state,'cancelled')
 assert.equal(w.providers.length,0)
})
test('until delivery only two signatures exist, cancellation prevents delayed delivery after restart',async t=>{
 let offline=true
 const w=await setup(t,{intercept:(msg,exec)=>offline&&msg.q?.p.op==='put'?new Response(null,{status:503}):exec()})
 const queued=await w.check()
 assert.equal(queued.result.state,'queued')
 assert.equal(queued.result.signatures,2)
 assert.equal(queued.result.deliveredAt,null)
 await w.a.cancel(w.dst,w.mid)
 offline=false;w.start();w.advance(100)
 await w.nodes.cedar.alarm()
 assert.deepEqual(await w.b.inbox(w.src),[])
 const c=await w.check()
 assert.equal(c.result.signatures,2)
 assert.equal(c.result.state,'cancelled')
 assert.equal(c.result.deliveredAt,null)
})
test('repolling a different ID, peer, ciphertext tag, home or stale live packet fails',async t=>{
 const w=await setup(t)
 const response=await w.current()
 for(const diff of [{id:id()},{tag:'0'.repeat(64)},{dst:w.src},{src:w.dst},{pins:{...w.pins,cedar:w.pins.pine}}]){
  await assert.rejects(capture(response,{...w.match,...diff}))
 }
 const {record}=await capture(response,w.match)
 w.advance(121)
 await assert.rejects(capture(response,w.match))
 assert.equal((await checkReceipt(record,w.pins)).state,'delivered')
 await assert.rejects(checkReceipt(record))
 await assert.rejects(checkReceipt({...record,annotation:'forged'},w.pins))
 assert.throws(()=>parseDelivery(encodeDelivery(record).replace('{"query":','{"query":1,"query":')))
 assert.throws(()=>parseDelivery('a'.repeat(12289)))
})
test('a signed local status alone cannot substitute for the recipient or receiving node',async t=>{
 const w=await setup(t)
 const before=(await w.check()).record
 await w.b.read(w.src,w.mid)
 const {record}=await w.check()
 const replace=(packet,change)=>{
  const d=JSON.parse(packet.receipt.p.body)
  change(d)
  return {query:packet.query,receipt:w.nodes.cedar.reply(packet.query,d)}
 }
 for(const bad of [
   replace(before,d=>d.state='read'),
   replace(before,d=>d.notice.data.id=id()),
   replace(before,d=>d.notice.q.p.version++),
   replace(record,d=>d.notice=null),
   replace(record,d=>d.state='executed'),
   replace(record,d=>d.tag='0'.repeat(64)),
   replace(record,d=>d.id=id()),
   replace(record,d=>d.notice.p.claim='{}'),
   replace(record,d=>d.notice.p.nonce=id()),
   replace(record,d=>d.attempts=-1),
   replace(record,d=>d.executed=true),
 ]){
  await assert.rejects(checkReceipt(bad,w.pins))
 }
})
test('expired and revoked mail cannot be upgraded to a client read by cancelling an old receipt',async t=>{
 const w=await setup(t)
 await w.a.cut(w.dst)
 assert.equal((await w.check()).result.state,'revoked')
 await assert.rejects(w.a.cancel(w.dst,w.mid))
 const r=await setupSeparate(w)
 w.advance(3601)
 assert.equal((await r()).result.state,'expired')
 async function setupSeparate(w){
  await w.a.allow(w.dst,['text'],1)
  const q=w.a.prepare(w.dst,'text','timeout')
  await w.a.submit(q)
  return async()=>capture(await w.a.status(w.dst,q.p.id),{...w.match,id:q.p.id,tag:ref(q)})
 }
})
test('cancelled explicit questions cannot start inference and checking a receipt does not consume it',async t=>{
 const w=await setup(t,{},'/ask test')
 const opts={me:w.agents[1],peer:w.src,transport:w.transport,profile:w.pins,messageId:w.mid,expectedGrant:w.grant,save:()=>{},answer:async()=>{calls++;return 'reply'}}
 let calls=0
 const sub=await armOnce(opts)
 await w.check()
 await w.a.cancel(w.dst,w.mid)
 await assert.rejects(sub.poll())
 assert.equal(calls,0)
 assert.equal((await w.check()).result.state,'cancelled')
})
test('model-side reply linkage in put is allowed but not counted as model attestation',async t=>{
 const w=await setup(t,{},'/ask test')
 const sub=await armOnce({me:w.agents[1],peer:w.src,transport:w.transport,profile:w.pins,messageId:w.mid,expectedGrant:w.grant,save:()=>{},answer:async()=> 'ok'})
 const result=await sub.poll()
 const {record,result:s}=await capture(await w.b.status(w.src,result.reply),{src:w.dst,dst:w.src,id:result.reply,tag:result.evidence.data.tag,pins:w.pins})
 assert(!s.executionConfirmed&&!s.clientRead)
 assert.equal(s.state,'delivered')
 assert.equal(JSON.parse(JSON.parse(record.receipt.p.body).notice.q.p.claim).reply,w.mid)
})
test('an expired delivery cannot be relabelled by a late cancellation',async t=>{
 const w=await setup(t)
 w.advance(3601)
 const before=await w.check()
 assert.equal(before.result.state,'expired')
 await assert.rejects(w.a.cancel(w.dst,w.mid),e=>[409,410].includes(e.status))
 assert.equal((await w.check()).result.code,before.result.code)
})
test('read and cancellation are mutually exclusive at the origin when their responses overlap',async t=>{
 let before,after
 const w=await setup(t,{intercept:async(msg,go)=>{
  if(msg.q?.p.op!=='ack')return go()
  if(before)await before()
  const response=await go()
  if(after)await after()
  return response
 }})
 before=async()=>{assert.equal((await w.a.cancel(w.dst,w.mid)).state,'cancelled')}
 await assert.rejects(w.b.read(w.src,w.mid))
 assert.equal((await w.check()).result.state,'cancelled')
 before=null
 const packet=w.a.prepare(w.dst,'text','second')
 await w.a.submit(packet)
 const target=packet.p.id
 after=()=>assert.rejects(w.a.cancel(w.dst,target),{status:409})
 await w.b.read(w.src,target)
 const r=await capture(await w.a.status(w.dst,target),{...w.match,id:target,tag:ref(packet)})
 assert.equal(r.result.state,'read')
 assert.equal(w.providers.length,0)
})
test('a model already started at cancel time cannot hand the answer to the transport',async t=>{
 const w=await setup(t,{},'/ask cancel while working')
 let calls=0,writes=0
 const sub=await armOnce({me:w.agents[1],peer:w.src,transport:w.transport,profile:w.pins,messageId:w.mid,
  expectedGrant:w.grant,save:()=>{writes++},answer:async()=>{
   calls++
   assert.equal((await w.a.cancel(w.dst,w.mid)).state,'cancelled')
   return 'unpublished'
  }})
 await assert.rejects(sub.poll())
 assert.equal(calls,1)
 assert.equal(writes,0)
 assert.deepEqual(await w.a.inbox(w.dst),[])
 const receipt=await w.check()
 assert(!receipt.result.clientRead&&!receipt.result.executionConfirmed)
})
