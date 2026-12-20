import {readFileSync} from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {verifyLater} from './later.mjs'

const sample=JSON.parse(readFileSync(new URL('./deferred.json',import.meta.url)))
test('archived delivery is signed by both sides and begins after the live window',()=>{
 const r=verifyLater(sample)
 assert.equal(r.state,'read')
 assert(r.waitingSeconds>600)
 assert(r.started>=r.received&&r.received>=r.opens&&r.started<r.until)
 assert.equal(r.modelExecutionIndependentlyVerified,false)
 assert.equal(r.signatures,8)
 for(const n of ['approval','report','read']){
  for(const k of ['query','receipt']){
   const c=structuredClone(sample)
   c[n][k].p.at++
   assert.throws(()=>verifyLater(c))
  }
 }
})
test('published record contains no prompt, journal or local model name',()=>{
 const encoded=JSON.stringify(sample)
 assert.doesNotMatch(encoded,/qwen|Ollama|\/later |教室|privateKey|secretKey|password|api_key|\bpacket\b/iu)
 const mixed=structuredClone(sample)
 mixed.read=sample.approval
 assert.throws(()=>verifyLater(mixed))
})
