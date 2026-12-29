import test from 'node:test'
import assert from 'node:assert/strict'
import {keypair, stamp} from '../federation/wire.mjs'
import {observation, publication, verifyObservation} from './freshness.mjs'
import {directoryHistory} from './directory-history.mjs'

const t=1798353207
const identity=keypair()
const schedule={source:'schedule',run:'1234567',revision:'1'.repeat(40)}
const manual={...schedule,source:'workflow_dispatch',run:'1234568'}
const issue={...schedule,source:'issues',run:'1234569'}
const snap=(at,extra={})=>({at,partial:false,limited:false,verified:0,goal:10,rows:[],...extra})
const a=publication(null,snap(t),schedule,t+1)
const b=publication(a,snap(t+8098),manual,t+8100)
const c=publication(b,snap(t+8120),issue,t+8122)
const observe=(s,at)=>observation(identity,s,at)
const check=(items,at=t+9000)=>directoryHistory(items,{at,key:identity.key})
function reissue(record,delta){
 const {kind,key,...fields}=record.p
 return stamp(identity,kind,{...fields,...delta})
}

test('arbitrary file order, signed time, repeated observations and duplicate files',()=>{
 const first=observe(a,t+1),again=observe(a,t+77),then=observe(b,t+8100),last=observe(c,t+8130)
 const x=check([then,last,again,then,first])
 assert.equal(x.files,5)
 assert.equal(x.duplicateFiles,1)
 assert.equal(x.observations,4)
 assert.equal(x.repeatObservations,1)
 assert.equal(x.firstObservedAt,t+1)
 assert.equal(x.lastObservedAt,t+8130)
 assert.equal(x.distinctSnapshots,3)
 assert.equal(x.linkedTransitions,2)
 assert.equal(x.missingPredecessors,0)
 assert.deepEqual(x.sources,{issues:1,schedule:1,workflow_dispatch:1,legacy:0})
 assert.deepEqual(x.gaps,[{previous:t,accepted:t+8100,seconds:899}])
 assert.equal(x.linkedRefreshGapSeconds,899)
 assert.equal(x.authorization,'none')
 assert.equal(x.continuousAvailabilityVerified,false)
 assert.equal(x.currentListed,null)
 assert.equal(x.currentReviewed,null)
 assert.equal(x.historicalOnly,true)
 assert.deepEqual(x,check([first,then,last,then,again]))
 assert.equal(verifyObservation(first,{key:identity.key,at:t+9000}).reviewed,null)
})
test('a signed predecessor timestamp alone cannot stand in for its missing record',()=>{
 const x=check([observe(a,t+60),observe(c,t+8200)])
 assert.equal(x.missingPredecessors,1)
 assert.deepEqual(x.unlinked,[{snapshot:t+8120,missingPredecessor:t+8098}])
 assert.equal(x.linkedTransitions,0)
 assert.equal(x.linkedRefreshGapSeconds,0)
 assert.equal(x.continuousAvailabilityVerified,false)
 const y=check([observe(b,t+8100)])
 assert.equal(y.missingPredecessors,1)
 assert.deepEqual(y.gaps,[])
})
test('same snapshot across the due and expired boundaries never extends its window',()=>{
 const x=check([observe(a,t+6280),observe(a,t+6300),observe(a,t+7200),observe(a,t+7201)])
 assert.deepEqual(x.statesAtObservation,{current:1,due:2,expired:1})
 assert.equal(x.distinctSnapshots,1)
 assert.equal(x.repeatObservations,3)
})
test('missing and partial observations stay distinct from complete legacy records',()=>{
 const legacy=snap(t)
 const next=publication(legacy,snap(t+30,{partial:true}),manual,t+31)
 const x=check([observe(legacy,t+18),observe(next,t+60),observe(undefined,t+25)])
 assert.deepEqual(x.statesAtObservation,{current:1,missing:1,partial:1})
 assert.equal(x.observationsWithoutSnapshot,1)
 assert.equal(x.sources.legacy,1)
 assert.equal(x.linkedTransitions,1)
 assert.equal(x.currentReviewed,null)
})
test('same snapshot cannot change issuer metadata even on a separately signed read',()=>{
 const first=observe(a,t+1)
 for(const patch of [{revision:'2'.repeat(40)},{accepted:t+2},{run:'7654321'},{previous:t-2}]){
  const second=reissue(observe(a,t+5),patch)
  assert.throws(()=>check([first,second]))
 }
})
test('fixed snapshots can lose active approvals and listings but cannot acquire new ones',()=>{
 const first=observe(a,t+1),second=observe(a,t+5)
 const richer=reissue(first,{listed:1,verified:1,validUntil:t+2})
 const lesser=reissue(second,{listed:1,verified:0})
 assert.equal(check([richer,lesser]).repeatObservations,1)
 assert.equal(check([richer,second]).repeatObservations,1)
 assert.throws(()=>check([reissue(first,{listed:1,validUntil:t+6}),second]))
 assert.throws(()=>check([first,reissue(second,{validUntil:t+123})]))
 assert.throws(()=>check([first,lesser]))
 assert.throws(()=>check([reissue(first,{listed:1}),reissue(second,{listed:1,verified:1})]))
})
test('a second version in the same second is ambiguous',()=>{
 const first=observe(a,t+2)
 assert.throws(()=>check([first,reissue(first,{listed:2})]))
})
test('bad duplicate or untrusted key stops the entire report',()=>{
 const good=observe(a,t+1)
 const other=observation(keypair(),a,t+1)
 const bad={...good,sig:other.sig}
 for(const packet of [other,bad,{...good,p:{...good.p,extra:1}},{...good,p:{...good.p,at:t+2}}]){
  assert.throws(()=>check([good,packet]))
 }
})
test('reject rollback, inconsistent predecessor, last scheduled rollback and future issuance',()=>{
 const one=observe(a,t+3),two=observe(b,t+8100)
 assert.throws(()=>check([two,observe(a,t+8200)]))
 assert.throws(()=>check([one,reissue(two,{previous:t-10})]))
 assert.throws(()=>check([one,reissue(two,{scheduled:0})]))
 assert.throws(()=>check([one,reissue(two,{scheduled:t+400})]))
 assert.throws(()=>check([one],t-18))
 assert.equal(check([one],t-17).observations,1)
})
test('bounded archive only',()=>{
 for(const value of [[],null,{},Array(513).fill(observe(a,t+1))])assert.throws(()=>check(value))
})
