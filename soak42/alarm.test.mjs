import test from 'node:test'
import assert from 'node:assert/strict'
import {Week} from './worker.mjs'
import {hour} from './protocol.mjs'
function fixture(){
 const store=new Map()
 let next=null,count=0
 const storage={
  get:k=>structuredClone(store.get(k)),put:(k,v)=>store.set(k,structuredClone(v)),
  transaction:fn=>fn(storage),getAlarm:()=>next,setAlarm:v=>{next=v},
  list:()=>new Map([...store].filter(([k])=>k.startsWith('r')))
 }
 const service={async fetch(){return new Response('',{status:503})}}
 const make=()=>new Week({storage},{BEACON:{fetch(){count++;return service.fetch()}},WEST:service,EAST:service})
 return {make,next:()=>next,fire:async()=>{next=null;await make().alarm()},count:()=>count}
}
test('169 simulated fixed slots, including restart and duplicate dispatch, do not retry failed sends',async t=>{
 const f=fixture()
 let clock=100000000
 t.mock.method(Date,'now',()=>clock)
 const start=(await (await f.make().fetch()).json()).start
 for(let i=0;i<=168;i++){
  clock=start+i*hour
  assert.equal(f.next(),clock)
  await f.fire()
  await f.make().alarm()
 }
 const {rows}=await (await f.make().fetch()).json()
 assert.equal(rows.length,169)
 assert.ok(rows.every((x,i)=>x.state==='failed'&&x.i===i&&x.site==='beacon'))
 assert.equal(f.count(),169)
 assert.equal(f.next(),null)
})
test('alarm after two missing hours retains two misses without backfilling sends',async t=>{
 const f=fixture()
 let clock=100000000
 t.mock.method(Date,'now',()=>clock)
 await f.make().fetch()
 clock=f.next()+2*hour
 await f.fire()
 assert.equal(f.count(),1)
 assert.deepEqual((await (await f.make().fetch()).json()).rows.map(r=>r.state),['missed','missed','failed'])
 assert.equal(f.next(),clock+hour)
})
