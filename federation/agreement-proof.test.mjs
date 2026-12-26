import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {evidence} from './agreement-proof.mjs'
import {review} from './agreement.mjs'
const sample=JSON.parse(readFileSync(new URL('round42.json',import.meta.url)))
test('two real signed snapshots require both approvals, direction, bound input and final receipt',()=>{
 const {agreement:a,stats:{left:l,right:r}}=sample
 const d=review(a.plan)
 const result=evidence(a,d,l,r)
 assert.notEqual(result.forward,result.reverse)
 assert.equal(result.operatorIdentities,'unreviewed')
 for(const bad of [()=>evidence(a,d,l,l),()=>evidence(a,d,r,l),
   ()=>evidence({...a,right:null},d,l,r),()=>evidence(a,'0'.repeat(64),l,r),
   ()=>evidence(a,d,l,{...r,p:{...r.p,data:r.p.data+' '}})])assert.throws(bad)
})
