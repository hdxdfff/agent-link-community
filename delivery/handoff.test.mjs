import {test} from 'node:test'
import assert from 'node:assert/strict'
import {world} from '../joint/fixture.mjs'
import {stamp,id,ref,now} from '../mesh/wire.mjs'
import {checkHandoff} from './handoff.mjs'
import {checkReceipt} from './node.mjs'

async function records(t){
 const {agents:[a,b],mailbox:[reader,author],nodes,pins}=world(t)
 const g=await reader.allow(b.address,['text'],1)
 await author.allow(a.address,['text'],1)
 const msg=author.prepare(a.address,'text','test')
 await author.submit(msg)
 const src=a.address,dst=b.address,target=msg.p.id
 const ack=stamp(a.signing,'read',{src,dst,id:id(),at:now(),target})
 await nodes.cedar.command(ack)
 const {q,receipt}=await author.status(src,target)
 const out={query:q,receipt}
 const {code}=await checkReceipt(out,pins)
 const query=stamp(a.signing,'contact.readback',{src,dst,id:id(),at:now(),relay:pins.cedar.key,
  rev:g.rev,until:g.until,target,tag:ref(msg),intent:ref(ack),repair:0})
 const incoming={query,receipt:await nodes.cedar.command(query)}
 return {out,incoming,code,pins,ack,msg}
}

test('two historical records, same first read and exactly eight checked signatures',async t=>{
 const {out,incoming,code,pins,ack,msg}=await records(t)
 const r=await checkHandoff(JSON.stringify(out),JSON.stringify(incoming)+'\n',code,pins)
 assert.equal(r.signatures,8)
 assert.equal(r.executionConfirmed,false)
 assert.equal(r.id,msg.p.id)
 assert.equal(r.intent,ref(ack))
 assert.equal(r.sameFirstRead,true)
})
test('a different code, relay key, mixed evidence or modified challenge cannot pass',async t=>{
 const {out,incoming,code,pins}=await records(t)
 const left=JSON.stringify(out),right=JSON.stringify(incoming)
 for(const args of [[left,right,'0'.repeat(64),pins],[left,left,code,pins],
  [right,left,code,pins],[left,right,code],[left,right.repeat(5),code,pins],
  [left,right.replace('"repair":0','"repair":1'),code,pins],
  [left,right.replace('"repair":0','"repair":0,"repair":0'),code,pins]]){
  await assert.rejects(checkHandoff(...args))
 }
})
