import test from 'node:test'
import assert from 'node:assert/strict'
import {world} from '../joint/fixture.mjs'
import {verifyRevocation} from './closed.mjs'
import {hash,id,stamp,now} from '../mesh/wire.mjs'

test('a cut binds exactly one old revision even if the same contact returns',async t=>{
 const {pins,mailbox:[a],addresses:[src,dst],sent}=world(t)
 const one=await a.allow(dst,['text'],1)
 const file=JSON.stringify(await a.cutWithReceipt(dst,one))
 await assert.rejects(a.cutWithReceipt(dst,one))
 const fresh=await a.allow(dst,['text'],1)
 assert.equal(fresh.rev,3)
 await assert.rejects(a.cutWithReceipt(dst,one))
 assert.equal(sent.filter(q=>q.p?.kind==='cut').length,1)
 const item=verifyRevocation(file,{pins})
 assert.equal(item.revision,1)
 assert.equal(item.closedRevision,2)
 assert.equal(item.addressFingerprint,hash(src))
 assert.equal(item.peerFingerprint,hash(dst))
 assert.equal(item.signatures,2)
 assert.deepEqual(await a.grant(dst),fresh)
})

test('signature alone cannot turn a wrong revision or an active grant into a cut',async t=>{
 const w=world(t)
 const [src,dst]=w.addresses,pins=w.pins
 const query=stamp(w.agents[0].signing,'cut',{id:id(),at:now(),src,dst,rev:1})
 const text=body=>JSON.stringify({format:'agentlink.revoke.1',query,receipt:w.nodes.cedar.reply(query,body)})
 const ok={rev:2,mask:0,until:0}
 assert.equal(verifyRevocation(text(ok),{pins}).revision,1)
 for(const obj of [{...ok,mask:true},{...ok,mask:1},{...ok,until:now()},{...ok,rev:4},{...ok,until:false},{...ok,other:1}])
  assert.throws(()=>verifyRevocation(text(obj),{pins}))
 const s=text(ok)
 for(const bad of [s+s,s.replace('"rev":1','"rev":1,"rev":1'),s.replace('"rev":1','"rev":1.0'),s.replace('cut','grant')])
  assert.throws(()=>verifyRevocation(bad,{pins}))
})

test('demo trust is confined to the shipped test vector',async()=>{
 const {sampleContact}=await import('./closed-example.mjs')
 const {verifyContactConversation}=await import('./closed.mjs')
 const {default:d}=await import('../python/agentlink_messenger/sample-contact-talk.json',{with:{type:'json'}})
 const {default:pins}=await import('../messenger/pins.json',{with:{type:'json'}})
 const sample=await sampleContact()
 assert.equal(sample.confirmed,3)
 assert.equal(sample.signedRevocations,2)
 assert(sample.sample&&sample.offline&&!sample.publicNetwork&&!sample.modelUsed)
 const packet=k=>JSON.stringify(d[k])
 await assert.rejects(verifyContactConversation({meetings:['host','guest'].map(packet),
  owner:packet('owner'),requester:packet('requester'),revocations:['first','second'].map(packet)},
  {pins,hostCode:d.codes.host_code,guestCode:d.codes.guest_code,conversationCode:d.codes.conversation_code}))
})
