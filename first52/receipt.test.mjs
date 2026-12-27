import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import sample from './example.json' with {type:'json'}
import {verifyReceipt,verifyTrial,verifyService} from './first-link.mjs'
const proof=sample.input.proof
const clone=()=>structuredClone(sample)

test('the public browser export alone verifies eight envelopes, with no inference or service assertion',()=>{
 const r=verifyReceipt(proof)
 assert.equal(r.verified,true)
 assert.equal(r.signatures,8)
 assert.equal(r.service,null)
 assert.equal(r.resultVerified,false)
 assert.equal(r.authorization,'none')
 assert.equal(r.scope,'exchange')
 assert.throws(()=>verifyTrial(proof))
})
test('an attached service contributes two additional signatures and no duplicate count',()=>{
 const service=verifyService(sample),pair=verifyReceipt(proof,sample)
 assert.equal(service.scope,'service')
 assert.deepEqual(pair,{...service,scope:'paired'})
 assert.equal(pair.serviceReceipt,verifyTrial(sample).receipt)
 assert.equal(pair.exchange,verifyReceipt(proof).exchange)
 assert.equal(pair.signatures,10)
 assert.equal(pair.resultVerified,true)
 assert.doesNotMatch(JSON.stringify(pair),/delivered|\bretry\b|input|output/)
 const reordered=Object.fromEntries(Object.entries(proof).reverse())
 assert.deepEqual(verifyReceipt(reordered,sample),pair)
})
test('a malformed companion is never treated as a successful standalone exchange',()=>{
 for(const bad of [null,false,proof,{},[],{input:sample.input},'']){
  assert.throws(()=>verifyReceipt(proof,bad))
 }
 for(const edit of [x=>x.input.text+='!',x=>x.input.call.p.service='latency',x=>x.response.output='',
    x=>x.response.answer.p.at++,x=>x.input.proof.q.p.id='0'.repeat(32),x=>x.extra=true]){
  const c=clone();edit(c)
  assert.throws(()=>verifyService(c))
  assert.throws(()=>verifyReceipt(proof,c))
 }
})
test('tampering with any one of the signed steps rejects both standalone and paired verification',()=>{
 for(const part of Object.keys(proof)){
  const q=structuredClone(proof)
  q[part].sig=(q[part].sig.startsWith('A')?'B':'A')+q[part].sig.slice(1)
  assert.throws(()=>verifyReceipt(q))
  assert.throws(()=>verifyReceipt(q,sample))
 }
})
test('offline commands reject duplicate members, extra files and oversized attachments without sending',t=>{
 const dir=mkdtempSync(join(tmpdir(),'first-link-receipts-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const save=(file,text)=>{const p=join(dir,file);writeFileSync(p,text);return p}
 const command=fileURLToPath(new URL('first-link.mjs',import.meta.url))
 const run=(...args)=>spawnSync(process.execPath,[command,...args],{encoding:'utf8'})
 const a=save('a.json',JSON.stringify(proof)),b=save('b.json',JSON.stringify(sample))
 const dup=save('bad.json','{"q":null,'+JSON.stringify(proof).slice(1))
 const huge=save('long.json',JSON.stringify(sample)+' '.repeat(32768))
 assert.equal(JSON.parse(run('receipt',a).stdout).signatures,8)
 assert.equal(JSON.parse(run('receipt',a,b).stdout).scope,'paired')
 assert.equal(JSON.parse(run('service',b).stdout).service,'counts')
 for(const args of [['receipt',dup],['receipt',a,huge],['receipt',a,b,b],['verify',a],['service',a]]){
  const result=run(...args)
  assert.notEqual(result.status,0)
  assert.doesNotMatch(result.stdout+result.stderr,/delivered|\bsig\b/)
 }
})
