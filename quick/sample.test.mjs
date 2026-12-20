import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {verifyPublic} from './protocol.mjs'
const get=f=>JSON.parse(readFileSync(new URL(f,import.meta.url),'utf8'))
const profile=get('../messenger/pins.json')
const sample=get('./sample.json')
test('the public receipt confirms the four signed read events and both closures offline',()=>{
 const v=verifyPublic(sample,profile)
 assert.deepEqual([v.requests,v.results,v.reads,v.closures,v.modelCalls],[2,2,4,2,0])
 assert.equal(v.externalParticipantConfirmed,false)
 assert.equal(v.independentOperatorConfirmed,false)
 assert.doesNotMatch(JSON.stringify(sample),/"(?:secret|signing|box|private_key|token|password)"\s*:/)
})
test('the verifier checks every top-level and nested signed record in the published receipt',()=>{
 const all=new Map()
 const walk=(v,path=[])=>{
  if(!v||typeof v!=='object')return
  if(v.p?.key&&v.sig){
   const paths=all.get(v.sig)||[]
   paths.push(path)
   all.set(v.sig,paths)
  }
  for(const [k,x] of Object.entries(v))walk(x,path.concat(k))
 }
 walk(sample)
 assert.equal(all.size,41)
 for(const [sig,paths] of all){
  for(const path of paths){
   const doc=structuredClone(sample)
   const v=path.reduce((a,k)=>a[k],doc)
   v.sig=(sig[0]==='A'?'B':'A')+sig.slice(1)
   assert.throws(()=>verifyPublic(doc,profile),undefined,path.join('/'))
  }
 }
})
