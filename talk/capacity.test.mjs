import test from 'node:test'
import assert from 'node:assert/strict'
import {world} from '../joint/fixture.mjs'
import {id,hash,stamp,now,D} from '../mesh/wire.mjs'
import {capacity,verifyCapacity} from './capacity.mjs'
import {prepareReservation,activate,release} from '../assistant/later.mjs'
import {armOnce} from '../assistant/sdk.mjs'

async function setup(t){
 const w=world(t)
 const [a,b]=w.mailbox,[peer,dst]=w.addresses
 await a.allow(dst,['text'],24)
 const expectedGrant=await b.allow(peer,['text'],24)
 const ctx={me:w.agents[1],peer,transport:w.transport,profile:w.pins,expectedGrant,policy:hash(id()),seconds:600}
 const get=(turns=3)=>capacity({...ctx,turns})
 async function execute(inside=async()=>{}){
  const msg=a.prepare(dst,'text','/ask sample')
  await a.submit(msg)
  const s=await armOnce({...ctx,messageId:msg.p.id,save:()=>{},answer:async()=>{
   await inside()
   return 'ok'
  }})
  return s.poll()
 }
 const book=async()=>{
  const q=await prepareReservation(ctx)
  await activate(ctx,q)
  return q
 }
 return {w,ctx,peer,dst,get,execute,book}
}
test('only the signed sender can view its own counters, never another account or reused packet',async t=>{
 const {w,ctx,get,peer}=await setup(t)
 const {record,summary}=await get()
 assert.equal(summary.available,16);assert(summary.enough&&!summary.reserved)
 assert.equal(summary.retryAt,now())
 assert.deepEqual(verifyCapacity(record,w.pins),summary)
 const post=async q=>(await w.transport(w.pins.pine.url+'/v1/cmd',{method:'POST',body:JSON.stringify(q)})).status
 assert.equal(await post(record.query),409)
 const x=structuredClone(record)
 x.receipt.p.body=x.receipt.p.body.replace('"available":16','"available":17')
 assert.throws(()=>verifyCapacity(x,w.pins))
 for(const fields of [{at:now()-62},{src:peer},{turns:0},{turns:4},{peer},{src:ctx.me.address.replace(ctx.me.signing.key,w.agents[0].signing.key)}]){
  const q=stamp(ctx.me.signing,'agent.capacity',{src:ctx.me.address,at:now(),id:id(),turns:1,...fields})
  assert.notEqual(await post(q),200)
 }
 assert.equal((await get()).summary.available,16)
})
test('an unfinished turn occupies a worker and consumes a claim despite failure',async t=>{
 const {get,execute}=await setup(t)
 await assert.rejects(execute(async()=>{
  const {summary:s}=await get()
  assert.equal(s.busy,1);assert.equal(s.claims,1);assert.equal(s.enough,false)
  assert(s.retryAt>now())
  throw Error('model stopped')
 }))
 const {summary:s}=await get()
 assert.equal(s.busy,0);assert.equal(s.claims,1)
 assert.equal(s.available,15)
})
test('an offline opening consumes a booking even when cancelled and the third required slot ages out precisely',async t=>{
 const {get,ctx,w,book}=await setup(t)
 const first=now()+1
 for(let i=0;i<16;i++){
  const q=await book()
  await release(ctx,q)
  w.advance(4)
 }
 await assert.rejects(book(),{status:429})
 const {summary:s}=await get()
 assert.equal(s.claims,0);assert.equal(s.bookings,16)
 assert.equal(s.available,0);assert.equal(s.retryAt,first+8+D)
 assert.equal((await get(1)).summary.retryAt,first+D)
 w.advance(first+8+D-now()-1)
 assert.equal((await get()).summary.available,2)
 w.advance(1)
 assert.equal((await get()).summary.available,3)
 assert.equal((await get()).summary.enough,true)
})
test('claims and bookings have independent counters, bounded preflight never changes grants',async t=>{
 const {get,ctx,w,execute,book}=await setup(t)
 const first=now()
 await release(ctx,await book())
 for(let i=0;i<15;i++){
  await execute()
  w.advance(3)
 }
 const {summary:s}=await get()
 assert.equal(s.claims,15);assert.equal(s.bookings,1)
 assert.equal(s.available,1);assert.equal(s.enough,false)
 assert.equal(s.retryAt,first+3+D)
 assert.equal((await get(1)).summary.enough,true)
 const g=await w.mailbox[1].grant(ctx.peer)
 assert.equal(g.rev,ctx.expectedGrant.rev)
 const u=await capacity({me:w.agents[0],profile:w.pins,turns:3,transport:w.transport})
 assert.equal(u.summary.available,16)
 assert.equal(w.providers.length,0)
})
