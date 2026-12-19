import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {agreement,audit,compare} from './protocol.mjs'

const get=p=>JSON.parse(readFileSync(new URL(p,import.meta.url)))
const {ids,proofs}=get('./sample.json')
const pins=get('../messenger/pins.json')
const pair=agreement(pins,...ids)
test('the public controlled trial checks both sides against external pins offline',()=>{
 const expected='6713bf59bb76622e46933c821f177b9f8cb4bf5abdaa67faec7f31a59b269527'
 const r=compare(pair,proofs)
 assert.equal(r.summary,expected)
 assert.equal(r.closures,2)
 assert.equal(r.reads,4)
 assert.equal(r.independentOperatorConfirmed,false)
 assert.equal(compare(agreement(pins,ids[1],ids[0]),[proofs[1],proofs[0]]).summary,expected)
})
test('both records are required to confirm closure of two grants',()=>{
 const r=audit(pair,proofs[0])
 assert(r.locallyClosed&&!r.closures)
 assert.throws(()=>compare(pair,[proofs[0],proofs[0]]))
 const bad=structuredClone(proofs)
 bad[1].closed=proofs[0].closed
 assert.throws(()=>compare(pair,bad))
})
