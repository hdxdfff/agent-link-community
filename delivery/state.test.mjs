import {test} from 'node:test'
import assert from 'node:assert/strict'
import {advance,cancellable,confirmCancellation} from './state.mjs'

const sent={id:'1',tag:'t',sender:'a',recipient:'b',expires:44,checkedAt:33,attempts:1,clientRead:false,state:'delivered'}
const done={...sent,checkedAt:34,clientRead:true,state:'read',code:'c'}
test('never restore queued status, change identities, or undo terminal evidence',()=>{
 assert.ok(advance(null,sent))
 assert.ok(advance(sent,done))
 assert.ok(advance(done,{...done,checkedAt:45}))
 assert.ok(!advance(done,{...sent,checkedAt:45}))
 for(const patch of [{id:'2'},{sender:'x'},{recipient:'z'},{tag:'x'},{attempts:0},{checkedAt:32},{state:'queued'},{expires:50}]){
  assert.ok(!advance(sent,{...sent,...patch}))
 }
 assert.equal(cancellable(sent,44),false)
 assert.equal(cancellable(sent,43),true)
 assert.equal(cancellable(done,40),false)
})
test('a concurrent read, changed room, expired clock or denied grant prevents cancellation',async()=>{
 let live=true,at=40
 const opts={clock:()=>at,valid:()=>live,refresh:async()=>sent,grant:async()=>{},send:async()=>{throw Error('unexpected')}}
 const invocations=[]
 opts.send=async()=>invocations.push(1)
 const go=o=>confirmCancellation({...opts,...o})
 assert.equal((await go({refresh:async()=>done})).outcome,'changed')
 await assert.rejects(go({grant:async()=>{throw Error('Permission changed')}}))
 assert.equal((await go({grant:async()=>{at=44}})).outcome,'changed')
 at=40
 assert.equal((await go({grant:async()=>{live=false}})).outcome,'changed')
 assert.deepEqual(invocations,[])
})
test('after a lost cancellation reply, query the original ID, never submit twice',async()=>{
 for(const state of ['cancelled','read','delivered']){
  let n=0
  const next={...sent,state,checkedAt:34,clientRead:state==='read'}
  const go=confirmCancellation({clock:()=>40,valid:()=>true,refresh:async()=>n?next:sent,grant:async()=>{},
   send:async()=>{n++;throw Error('lost')}})
  if(state==='delivered')await assert.rejects(go)
  else assert.equal((await go).outcome,state==='cancelled'?'cancelled':'changed')
  assert.equal(n,1)
 }
})
