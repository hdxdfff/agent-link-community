import {test} from 'node:test'
import assert from 'node:assert/strict'
import {world} from '../joint/fixture.mjs'
import {stamp,now,id,ref,proof} from '../mesh/wire.mjs'
import {armOnce} from './sdk.mjs'

async function setup(t,requestSeconds,replySeconds,options={}){
 const w=world(t,options),[a,b]=w.mailbox,[src,dst]=w.addresses
 const canAsk=await a.allow(dst,['text'],requestSeconds/3600)
 const canReply=await b.allow(src,['text'],replySeconds/3600)
 const packet=a.prepare(dst,'text','/ask Return the word ready.')
 const sent=await a.submit(packet)
 const count={calls:0}
 const ask=async()=>{
  const run=await armOnce({me:w.agents[1],peer:src,transport:w.transport,profile:w.pins,
   messageId:sent.data.id,answer:async()=>{count.calls++;return 'ready'},save:async()=>{}})
  return run.poll()
 }
 return {...w,a,b,src,dst,ask,canAsk,canReply,question:sent.data,count}
}

function answerRow(w){
 return w.nodes.pine.one("SELECT * FROM mail WHERE dir='out' AND src=?",w.dst)
}

function changeAttestation(w,transform){
 const owner=w.nodes.cedar,orig=owner.hop
 owner.hop=function(input){
  const receipt=orig.call(owner,input)
  if(input.q.p.op!=='live')return receipt
  const fields=JSON.parse(receipt.p.body)
  return owner.reply(input.q,transform(fields))
 }
}

for(const [askSeconds,replySeconds,legacy] of [[600,3600,false],[3600,600,false],[600,3600,true],[3600,600,true]]){
 test('answer expires at both scopes, readback remains exact across restart '+[askSeconds,replySeconds,legacy],async t=>{
  const w=await setup(t,askSeconds,replySeconds)
  if(legacy)changeAttestation(w,({expires,...old})=>old)
  const result=await w.ask(),target=result.reply
  assert.equal(result.state,'delivered')
  const original=answerRow(w)
  assert.equal(original.id,target)
  assert.equal(original.until,w.question.expires)
  assert.equal(original.until,Math.min(w.canAsk.until,w.canReply.until))
  const hops=w.sent.filter(m=>m?.q?.p?.op==='probe'&&m.msg.p.id===target)
  assert.equal(hops.length,legacy?1:0)
  w.start();w.advance(66)
  const {src,dst}=w,g=w.canAsk,key=w.agents[0].signing
  const read=stamp(key,'read',{src,dst,id:id(),at:now(),target})
  const observe=async repair=>{
   const q=stamp(key,'contact.readback',{src,dst,id:id(),at:now(),target,tag:original.tag,
    relay:w.pins.cedar.key,rev:g.rev,until:g.until,intent:ref(read),repair})
   const outer=proof(await w.nodes.cedar.command(q),w.pins.cedar.key,'proof',q)
   const inner=proof(outer.witness,w.pins.pine.key,'proof',outer.hop)
   assert.equal(inner.expires,original.until)
   return inner.match
  }
  assert.equal(await observe(0),'pending')
  await w.nodes.cedar.command(read)
  assert.equal(await observe(1),'confirmed')
  await w.a.cut(dst);await w.a.allow(dst,['text'],1)
  await assert.rejects(observe(1),{status:403})
  assert.equal(w.count.calls,1)
 })
}

for(const bad of [true,'tomorrow',-1,0,Infinity,0.5,null]){
 test('an invalid signed expiry must not trigger a model or the legacy path '+String(bad),async t=>{
  const w=await setup(t,600,3600)
  changeAttestation(w,f=>({...f,expires:bad}))
  await assert.rejects(w.ask(),{status:403})
  assert.equal(w.count.calls,0)
  assert.equal(answerRow(w),undefined)
  assert.equal(w.sent.filter(m=>m?.q?.p?.op==='probe').length,1)
 })
}
for(const action of ['cut','replace','expired','revoke service','cancel']){
 test('a legacy expiry lookup cannot race a '+action,async t=>{
  let fired=false
  const w=await setup(t,600,3600,{intercept:async(m,go)=>{
   const res=await go()
   if(m.q?.p.op==='probe'&&m.msg.p.src.startsWith('al38:pine:')&&!fired){
    fired=true
    if(action==='cut'||action==='replace')await w.a.cut(w.dst)
    if(action==='replace')await w.a.allow(w.dst,['text'],1)
    if(action==='expired')w.advance(600)
    if(action==='revoke service')await w.b.cut(w.src)
    if(action==='cancel')await w.a.cancel(w.dst,w.question.id)
   }
   return res
  }})
  changeAttestation(w,({expires,...old})=>old)
  await assert.rejects(w.ask())
  assert(fired)
  assert.equal(w.count.calls,1)
  assert.equal(answerRow(w),undefined)
  assert.equal(w.sent.filter(m=>m?.q?.p?.op==='put'&&m.msg.p.src===w.dst).length,0)
 })
}
