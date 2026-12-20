import {test} from 'node:test'
import assert from 'node:assert/strict'
import {world} from '../joint/fixture.mjs'
import {id,stamp,now,ref,proof} from '../mesh/wire.mjs'
import {readbackProfile} from './readback.mjs'

async function setup(t,options={}){
 const w=world(t,options),[a,b]=w.agents,[reader,author]=w.mailbox
 const g=await reader.allow(b.address,options.reader||['text'],1)
 await author.allow(a.address,options.author||['text'],1)
 const msg=author.prepare(a.address,'text','only visible to these two identities')
 await author.submit(msg)
 const m=msg.p.id,src=a.address,dst=b.address
 const ack=()=>stamp(a.signing,'read',{src,dst,id:id(),at:now(),target:m})
 const first=ack()
 const q=(changes={},signer=a)=>stamp(signer.signing,'contact.readback',{
  src,dst,id:id(),at:now(),relay:w.pins.cedar.key,rev:g.rev,until:g.until,
  target:m,tag:ref(msg),intent:ref(first),repair:0,...changes})
 const state=()=>Object.values(w.nodes).map(h=>h.one('SELECT state FROM mail WHERE id=?',m).state)
 async function use(cmd){
  const outer=await w.nodes.cedar.command(cmd)
  const {hop,witness,recorded}=proof(outer,w.pins.cedar.key,'proof',cmd)
  assert.equal(hop.p.tag,ref(cmd))
  const inner=proof(witness,w.pins.pine.key,'proof',hop)
  assert.equal(inner.tag,ref(msg))
  assert.equal(inner.target,m)
  assert.deepEqual(Object.keys(inner),['target','tag','match','expires'])
  assert.equal(JSON.stringify(outer).includes(msg.p.body),false)
  assert.equal(JSON.stringify(outer).includes(first.p.id),false)
  return [inner.match,recorded]
 }
 return {...w,a,b,g,reader,author,msg,first,ack,q,state,use}
}
test('pending and matching repair requests can never originate a read',async t=>{
 const {q,state,use,providers,sent,nodes}=await setup(t)
 assert.deepEqual(readbackProfile,{version:1,textOnly:true,firstRead:true})
 const check=q({repair:1})
 assert.deepEqual(await use(check),['pending',0])
 await assert.rejects(use(check),{status:409})
 assert.deepEqual(await use(q()),['pending',0])
 assert.deepEqual(state(),['delivered','delivered'])
 assert.equal(providers.length,0)
 assert.equal(sent.filter(e=>e?.q?.p?.op==='ack').length,0)
 const replay=sent.find(e=>e?.q?.p?.op==='readback')
 assert.throws(()=>nodes.pine.hop(replay),{status:409})
})
test('lost return hop is repaired only for the original intent, after relay restart',async t=>{
 const {q,state,nodes,use,first,ack,start,providers,sent}=await setup(t,{
  async intercept(e,run){
   const r=await run()
   if(e?.q?.p?.op==='ack')throw Error('reply lost')
   return r
  }})
 await assert.rejects(nodes.cedar.command(first),/reply lost/)
 assert.deepEqual(state(),['delivered','read'])
 start()
 assert.deepEqual(await use(q()),['confirmed',0])
 assert.deepEqual(await use(q({repair:1,intent:ref(ack())})),['different',0])
 assert.deepEqual(state(),['delivered','read'])
 assert.deepEqual(await use(q({repair:1})),['confirmed',1])
 assert.deepEqual(state(),['read','read'])
 assert.deepEqual(await use(q({repair:1})),['confirmed',1])
 assert.deepEqual(await use(q({intent:ref(ack())})),['different',1])
 assert.equal(providers.length,0)
 assert.equal(sent.filter(e=>e?.q?.p?.op==='ack').length,1)
})
test('the first read wins even when a second device has a signed copy',async t=>{
 const {q,nodes,use,first,ack,state}=await setup(t)
 await nodes.cedar.command(first)
 const other=ack()
 await nodes.cedar.command(other)
 assert.deepEqual(await use(q({intent:ref(other),repair:1})),['different',1])
 assert.deepEqual(await use(q()),['confirmed',1])
 assert.deepEqual(state(),['read','read'])
})
test('no access with a changed target, contact, intent format, scope, relay or expiry',async t=>{
 const {a,b,msg,q,use,state,g}=await setup(t)
 for(const fields of [{relay:a.signing.key},{rev:g.rev+1},{until:g.until-1},{tag:ref(q())},
  {target:id()},{target:q().p.dst},{intent:'unknown'},{repair:true},{repair:2},{id:msg.p.id},
  {src:b.address},{dst:a.address},{at:now()-60},{at:now()+60},{mask:1},{value:'hi'}]){
  await assert.rejects(async()=>use(q(fields)))
 }
 await assert.rejects(use(q({},b)))
 const bad=q()
 bad.p.repair=1
 await assert.rejects(use(bad))
 assert.deepEqual(state(),['delivered','delivered'])
})
for(const field of ['author','reader']){
 test('refuse broader '+field+' grants',async t=>{
  const {q,use}=await setup(t,{[field]:['text','request','result']})
  await assert.rejects(use(q({repair:1})),{status:403})
 })
 test('refuse re-authorized '+field+' grants, even after both reads',async t=>{
  const {nodes,q,use,first,a,b,reader,author}=await setup(t)
  await nodes.cedar.command(first)
  const cmd=q({repair:1}),[side,peer]=field==='author'?[author,a]:[reader,b]
  await side.cut(peer.address)
  await side.allow(peer.address,['text'],1)
  await assert.rejects(use(cmd),{status:403})
 })
}
test('refuse a withdrawal during remote verification and a parallel replay',async t=>{
 const {b,nodes,reader,q,use,first}=await setup(t)
 await nodes.cedar.command(first)
 const h=nodes.cedar,send=h.cross.bind(h)
 let enter,release
 const waiting=new Promise(r=>{enter=r}),gate=new Promise(r=>{release=r})
 h.cross=async(...args)=>{const r=await send(...args);enter();await gate;return r}
 const cmd=q({repair:1}),task=use(cmd)
 await waiting
 await assert.rejects(use(cmd),{status:409})
 await reader.cut(b.address)
 release()
 await assert.rejects(task,{status:403})
})
test('cancellation and corrupted read witnesses cannot release a queued item',async t=>{
 const {msg,author,a,use,q,state}=await setup(t)
 await author.cancel(a.address,msg.p.id)
 await assert.rejects(use(q({repair:1})),{status:403})
 assert.deepEqual(state(),['delivered','cancelled'])
})
test('tampering with the original claim is detected on the sender side',async t=>{
 const {nodes,msg,first,use,q}=await setup(t)
 await nodes.cedar.command(first)
 const h=nodes.pine
 const n=JSON.parse(h.one('SELECT notice FROM mail WHERE id=?',msg.p.id).notice)
 n.p.claim='{}'
 h.db('UPDATE mail SET notice=? WHERE id=?',JSON.stringify(n),msg.p.id)
 await assert.rejects(use(q({repair:1})),{status:403})
})
test('observation freshness is checked after waiting for the witness',async t=>{
 const {advance,nodes,q,use}=await setup(t)
 const h=nodes.cedar,send=h.cross.bind(h)
 h.cross=async (...a)=>{const r=await send(...a);advance(60);return r}
 await assert.rejects(use(q()),{status:403})
})
