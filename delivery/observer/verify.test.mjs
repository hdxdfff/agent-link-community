import test from 'node:test'
import assert from 'node:assert/strict'
import demo from './example.json' with {type:'json'}
import trust from '../../messenger/pins.json' with {type:'json'}
import {inspectDownloads,readDownloads} from './verify.mjs'
import {bounds} from '../pair/check.mjs'
const {link,summit,pins,code}=demo
const fail=(promise,kind)=>assert.rejects(promise,e=>e.kind===kind)
const wrong=code[0]==='0'?'1'+code.slice(1):'0'+code.slice(1)

test('a signature, a compared code, and two observers are separate evidence',async()=>{
 for(const key of ['link','summit']){
  const s=await inspectDownloads([demo[key]],pins)
  assert.deepEqual([s.state,s.expectedCompared,s.matched,s.observers[0].side,s.observers[0].checks],['one',false,false,key,37])
  assert.equal(s.cuts.length,2)
  assert.equal(s.reads,2)
  const t=await inspectDownloads([demo[key]],pins,code)
  assert.deepEqual([t.state,t.expectedCompared,t.matched],['one-code',true,false])
 }
 for(const pair of [[link,summit],[summit,link]]){
  const s=await inspectDownloads(pair,pins)
  assert.deepEqual([s.state,s.expectedCompared,s.matched],['awaiting',false,false])
  const r=await inspectDownloads(pair,pins,code)
  assert.deepEqual([r.state,r.expectedCompared,r.matched],['matched',true,true])
  assert.deepEqual(r.observers.map(x=>x.side).sort(),['link','summit'])
  assert.equal(r.receipts,8)
  assert.equal(r.reads,2)
  assert.equal(r.digest,s.digest)
  assert.ok(r.offline&&!r.operatorsVerified&&!r.executionConfirmed&&!r.liveGrantChecked)
 }
})
test('public sample has no authority under the live trust roots',async()=>{
 for(const text of [link,summit])await fail(inspectDownloads([text],trust,code),'invalid')
 for(const side of ['link','summit']){
  await fail(inspectDownloads([demo[side]],{...pins,[side]:trust[side]}),'invalid')
 }
})
test('two views, even with a perfect joint code, require different observers',async()=>{
 for(const side of [link,summit]){
  await fail(inspectDownloads([side,side],pins,code),'observer')
  await fail(inspectDownloads([side,side.trimEnd()],pins),'observer')
 }
 for(const value of [wrong,'',code+' ',code.toUpperCase(),code.slice(1),[code]]){
  await fail(inspectDownloads([link,summit],pins,value),'code')
 }
})
test('strict file bounds precede opening any selected file',async()=>{
 let calls=0
 const first={size:10,async arrayBuffer(){calls++;throw Error('never')}}
 for(const files of [[],[first,first,first]])await fail(readDownloads(files),'count')
 for(const n of [0,-1,0.5,bounds.archive+1,undefined,'2']){
  await fail(readDownloads([first,{size:n}]),'size')
 }
 assert.equal(calls,0)
 await fail(readDownloads([first]),'read')
 assert.equal(calls,1)
 await fail(readDownloads([{size:2,async arrayBuffer(){return new ArrayBuffer(1)}}]),'read')
 await fail(readDownloads([new Blob([Uint8Array.of(255)])]),'invalid')
 const list=await readDownloads([new Blob([link]),new Blob([summit])])
 assert.deepEqual(list,[link,summit])
 const bom=await readDownloads([new Blob(['\ufeff',summit])])
 await fail(inspectDownloads(bom,pins),'invalid')
})
test('tampering, raw originals, concatenated files and re-encoding are rejected',async()=>{
 const x=JSON.parse(link)
 const fake=structuredClone(x)
 fake.receipt=JSON.parse(summit).receipt
 for(const file of [JSON.stringify(fake),JSON.stringify(x,null,1),x.link[0],link+link,
   '{"format":"agentlink.folio-pair.1","format":"agentlink.folio-pair.1"}',link.slice(0,-7)]){
  await fail(inspectDownloads([file],pins),'invalid')
 }
 await fail(inspectDownloads([link.repeat(9)],pins),'size')
})
test('inputs cannot be swapped in a suspended file or verification pass',async()=>{
 const files=[new Blob([link]),new Blob([summit])]
 const promise=readDownloads(files)
 files[1]=new Blob([link])
 assert.deepEqual(await promise,[link,summit])
 const pair=[link,summit]
 const inspect=inspectDownloads(pair,pins,code)
 pair[1]=link
 assert.equal((await inspect).state,'matched')
})
