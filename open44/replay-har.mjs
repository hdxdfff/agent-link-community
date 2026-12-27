// Recheck the archived results using the unchanged synthetic evaluator.
// No transport, private keys, real clock or execution adapter.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {evaluate} from './har.mjs'

function pinned(name,digest){
 const bytes=readFileSync(new URL(name,import.meta.url))
 assert.equal(createHash('sha256').update(bytes).digest('hex'),digest,name)
 return JSON.parse(bytes)
}
const fixture=pinned('har.json','b68cbbda51e8710379469c8172b7c29733e4c66cc3fb48f1b8981eb87b1c75b9')
const prior=pinned('har-local.json','2ec3fcdaefb99403b231ff26a1d3f1da1bb00971ead394bf3283c59f5777e411')
assert.equal(fixture.cases.length,5)
assert.equal(new Set(fixture.cases.map(x=>x.id)).size,5)
const observed=fixture.cases.map(x=>evaluate(fixture,x))
assert.deepStrictEqual(observed,prior)
// Change all labels in the entire input, including those available from
// fixture.cases, and check every output field except the echoed label.
for(const label of ['not-disclosed',undefined]){
 const copy=structuredClone(fixture)
 for(const x of copy.cases){
  if(label===undefined)delete x.expected
  else x.expected=label
 }
 const masked=copy.cases.map(x=>evaluate(copy,x))
 assert.deepStrictEqual(masked,prior.map(row=>({...row,expected:label})))
}
assert.equal(observed.reduce((n,r)=>n+r.simulatedEffects,0),1)
console.log(JSON.stringify({cases:observed.length,originalMatches:observed.length,
 changedLabels:observed.length,omittedLabels:observed.length,
 realSideEffects:0,scope:'offline-synthetic',observed},null,2))
