import {test} from 'node:test'
import assert from 'node:assert/strict'
import {world} from '../joint/fixture.mjs'
import {stamp,id,now,proof,ref} from '../mesh/wire.mjs'
import {exchangeReceiptProfile} from './exchange-receipt.mjs'

async function setup(t,{scopes=['request','result'],read=true}={}){
 const w=world(t),[a,b]=w.agents,[x,y]=w.mailbox
 const ga=await x.allow(b.address,scopes,1),gb=await y.allow(a.address,scopes,2)
 const {cedar:l,pine:r}=w.nodes
 const exchange=async()=>{
  const q=x.prepare(b.address,'request',{service:'sha256',nonce:id()})
  await x.submit(q)
  await y.read(a.address,q.p.id)
  const s=y.prepare(a.address,'result',{digest:'1'.repeat(64)},q.p.id)
  await y.submit(s)
  if(read)await x.read(b.address,s.p.id)
  return {request:q.p.id,requestTag:ref(q),result:s.p.id,resultTag:ref(s)}
 }
 const facts=await exchange()
 const packet=(role='request',fields={},signer)=>{
  const [src,dst,h,g]=role==='request'?[a,b,l,ga]:[b,a,r,gb]
  return stamp((signer||src).signing,'contact.exchange',{src:src.address,dst:dst.address,
    id:id(),at:now(),relay:h.key.key,rev:g.rev,until:g.until,role,...facts,...fields})
 }
 return {...w,l,r,a,b,x,y,ga,gb,packet,facts,exchange}
}

test('both signed observations agree on the same two reads and never include the encrypted packets',async t=>{
 const {l,r,packet,facts,providers}=await setup(t)
 assert.deepEqual(exchangeReceiptProfile,{version:1,mask:12,requireBothReads:true})
 let previous
 for(const [h,other,role] of [[l,r,'request'],[r,l,'result']]){
  const q=packet(role),receipt=await h.command(q),v=proof(receipt,h.key.key,'proof',q)
  const opposite=proof(v.witness,other.key.key,'proof',v.hop)
  assert.equal(v.hop.p.tag,ref(q))
  assert.equal(v.hop.p.op,'exchange')
  assert.equal(v.view.rev,opposite.other)
  assert.equal(v.view.other,opposite.rev)
  assert.equal(v.view.ack,ref(JSON.parse(h.one('SELECT notice FROM mail WHERE id=?',facts[role]).notice)))
  assert.equal(v.view.until,q.p.until)
  assert.ok(v.view.until!==opposite.until)
  if(previous)assert.deepEqual([opposite,v.view],previous)
  previous=[v.view,opposite]
  for(const row of h.db('SELECT packet,state FROM mail')){
   assert.equal(row.state,'read')
   assert.equal(JSON.stringify(v).includes(JSON.parse(row.packet).p.body),false)
  }
  await assert.rejects(h.command(q),{status:409})
  assert.throws(()=>other.hop({q:v.hop,msg:q}),{status:409})
 }
 assert.equal(providers.length,0)
})

test('one read is not a completed exchange and asking cannot read the second leg',async t=>{
 const {l,r,a,b,x,packet,facts,providers}=await setup(t,{read:false})
 for(const [h,q] of [[l,packet()],[r,packet('result')]]){
  await assert.rejects(h.command(q))
  assert.equal(h.one('SELECT state FROM mail WHERE id=?',facts.result).state,'delivered')
 }
 assert.equal(providers.length,0)
 await x.read(b.address,facts.result)
 assert.ok(await l.command(packet()))
})

test('input must authenticate exactly one identity, home, grant and pair',async t=>{
 const {l,packet,a,b,ga,facts,exchange}=await setup(t)
 const other=await exchange()
 for(const changes of [{at:now()-60},{at:now()+60},{rev:2},{until:ga.until+1},
     {relay:b.signing.key},{id:facts.request},{id:'short'},{dst:a.address},
     {src:b.address},{role:'result'},{role:'unknown'},{op:'cut'},{intent:1},
     {result:facts.request},{requestTag:facts.resultTag},{resultTag:'e'.repeat(64)},
     {result:other.result,resultTag:other.resultTag},
     {request:other.request,requestTag:other.requestTag}]){
  await assert.rejects(l.command(packet('request',changes)))
 }
 await assert.rejects(l.command(packet('request',{},b)))
 const modified=packet()
 modified.p.request=id()
 await assert.rejects(l.command(modified),{status:403})
 assert.equal(l.one('SELECT COUNT(*) AS n FROM mail').n,4)
})

test('two reads under a wider grant never qualify as a scoped exchange',async t=>{
 const {l,packet}=await setup(t,{scopes:['request','result','text']})
 await assert.rejects(l.command(packet()),{status:403})
})

test('fresh permission never restores evidence issuance for a revoked exchange',async t=>{
 const {l,r,a,b,x,y,packet,gb}=await setup(t)
 await y.cut(a.address)
 await assert.rejects(l.command(packet()))
 await assert.rejects(r.command(packet('result')))
 const live=await y.allow(a.address,['request','result'],2)
 assert.equal(live.rev,gb.rev+2)
 await assert.rejects(r.command(packet('result',{rev:live.rev,until:live.until})))
 await assert.rejects(l.command(packet()))
 await x.cut(b.address)
 await assert.rejects(l.command(packet()))
})

test('a duplicate in flight or withdrawal while awaiting the witness cannot finish',async t=>{
 const {l,x,b,packet}=await setup(t)
 const q=packet(),cross=l.cross.bind(l)
 l.cross=async(...args)=>{
  const remote=await cross(...args)
  await assert.rejects(l.command(q),{status:409})
  await x.cut(b.address)
  return remote
 }
 await assert.rejects(l.command(q),{status:403})
 assert.equal((await x.grant(b.address)).mask,0)
})

test('a valid witness from another observation cannot be substituted',async t=>{
 const {l,packet}=await setup(t)
 const p=packet(),result=proof(await l.command(p),l.key.key,'proof',p)
 const cross=l.cross.bind(l)
 l.cross=async(...args)=>{
  const remote=await cross(...args)
  return {...remote,receipt:result.witness}
 }
 await assert.rejects(l.command(packet()))
})

test('even a complete stale hop and witness from the same home do not match a fresh challenge',async t=>{
 const {l,packet}=await setup(t)
 const p=packet(),result=proof(await l.command(p),l.key.key,'proof',p)
 l.cross=async()=>({q:result.hop,receipt:result.witness,data:JSON.parse(result.witness.p.body)})
 await assert.rejects(l.command(packet()))
})

test('renewal while crossing, timeout, and incomplete counterpart do not issue a record',async t=>{
 const {l,r,advance,packet,facts}=await setup(t)
 const cross=l.cross.bind(l)
 l.cross=async(...args)=>{
  const out=await cross(...args)
  advance(60)
  return out
 }
 await assert.rejects(l.command(packet()),{status:408})
 l.cross=cross
 r.db("UPDATE mail SET parent='' WHERE id=?",facts.result)
 await assert.rejects(l.command(packet()))
 advance(3601)
 await assert.rejects(l.command(packet()))
})

test('relay reboot retains observations and consumed challenges',async t=>{
 const {nodes,start,packet,providers}=await setup(t)
 const p=packet()
 await nodes.cedar.command(p)
 start()
 await assert.rejects(nodes.cedar.command(p),{status:409})
 assert.ok(await nodes.cedar.command(packet()))
 assert.ok(await nodes.pine.command(packet('result')))
 assert.equal(providers.length,0)
})
