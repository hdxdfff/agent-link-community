import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stamp,ref,id,now} from '../../mesh/wire.mjs'
import {checkHandoff} from '../handoff.mjs'
import {verifyRevocation} from '../../talk/closed.mjs'
import {exercise} from './fixture.mjs'
import {inspectFolio,limits} from './verify.mjs'
const load=p=>JSON.parse(readFileSync(new URL(p,import.meta.url)))
const {records,pins}=load('sample.json')
const real=load('../../messenger/pins.json')
const asFiles=r=>r.map(x=>JSON.stringify(x)+'\n')
const check=(r,t=pins)=>inspectFolio(asFiles(r),t)

test('two directions, two different local grant revisions, no extra conclusions',async()=>{
 const x=await check(records)
 assert.ok(x.complete&&x.offline&&!x.operatorsVerified&&!x.executionConfirmed&&!x.liveGrantChecked)
 assert.deepEqual([x.directions,x.signatures,x.matched],[2,31,2])
 assert.deepEqual(x.cuts.map(c=>c.rev),[3,1])
 for(const [i,r] of x.transfers.entries()){
  const files=asFiles(records.slice(2+2*i,4+2*i))
  const handoff=await checkHandoff(...files,r.code,pins)
  assert.equal(handoff.id,r.id)
  assert.equal(r.rev,x.cuts[1-i].rev)
 }
 for(const i of [0,1]){
  const c=verifyRevocation(asFiles(records)[6+i],{pins})
  assert.equal(c.revision,x.cuts[i].rev)
  assert.equal(c.addressFingerprint,x.accounts[i].fingerprint)
 }
})
test('single files, missing halves and multiple copies never imply two parties',async()=>{
 for(const r of records){
  const x=await check([r,r])
  assert.equal(x.complete,false)
  assert.deepEqual([x.matched,x.duplicates,x.entries.length],[0,1,1])
 }
 for(let i=0;i<records.length;i++){
  const x=await check(records.filter((r,j)=>j!==i))
  assert.equal(x.complete,false)
 }
 const y=await check(records.slice(0,4))
 assert.equal(y.directions,1)
 assert.equal(y.matched,1)
})
test('stable digest across permutation, duplicate files and CRLF',async()=>{
 const x=await check(records)
 const lines=asFiles([...records,...records].reverse()).map(s=>s.trim()+'\r\n')
 const y=await inspectFolio(lines,pins)
 assert.equal(x.digest,y.digest)
 assert.equal(y.signatures,31)
 assert.equal(y.duplicates,8)
 assert.notEqual(x.digest,(await check(records.slice(0,7))).digest)
})
test('public sample cannot be substituted under production trust, including partial input',async()=>{
 for(const x of records)await assert.rejects(check([x],real),{kind:'invalid',index:1})
 for(const home of ['link','summit']){
  const other=structuredClone(pins)
  other[home].key=real[home].key
  await assert.rejects(check(records,other),{kind:'invalid'})
 }
})
test('every query and response is authenticated even for partial reports',async()=>{
 for(const x of records)for(const slot of ['query','receipt']){
  const bad=structuredClone(x)
  bad[slot].p.at++
  await assert.rejects(check([bad]),{kind:'invalid'})
 }
})
test('reject duplicate keys, noncompact encodings, unsupported evidence and size overflow',async()=>{
 const s=asFiles(records)[2].trim()
 for(const f of ['','{}',s+s,'\ufeff'+s,s.replace('{','{"query":null,'),
   s.replace('"p":','"p":null,"p":'),s.replace('"id"','"\\u0069d"'),
   s.replace('"p":','"p": '),'['.repeat(2500)+']'.repeat(2500),
   s.padEnd(limits.bytes+1),'{"payload":"<img src=x>"}']){
  await assert.rejects(inspectFolio([s,f],pins),{kind:'invalid',index:2})
 }
 for(const files of [[],Array(53).fill(s)])await assert.rejects(inspectFolio(files,pins),{kind:'count'})
})
test('changing caller buffers or trust during verification has no effect',async()=>{
 const v=asFiles(records),p=structuredClone(pins),result=inspectFolio(v,p)
 v.fill('');p.link.key=''
 assert.ok((await result).complete)
})
test('a different agent on the very same relays fails the pair check',async t=>{
 const {sample,agents,nodes,mailbox}=await exercise(t)
 const {pins,records}=sample
 const {identity}=await import('../../mesh/agent.mjs')
 const dst=identity('summit').address
 const g=await mailbox[0].allow(dst,['text'],1)
 const query=stamp(agents[0].signing,'cut',{src:agents[0].address,dst,id:id(),at:now(),rev:g.rev})
 const another={format:'agentlink.revoke.1',query,receipt:await nodes.link.command(query)}
 await check([another],pins)
 await assert.rejects(check([...records.slice(0,6),another],pins),{kind:'pair'})
})
test('same addresses, two introductions or a later meeting over an earlier read',async t=>{
 const {sample,later}=await exercise(t)
 const next=later()
 const {records:r,pins:p}=sample
 await check(next,p)
 await assert.rejects(check([r[0],next[1]],p),{kind:'room'})
 await assert.rejects(check([...next,...r.slice(2)],p),{kind:'chronology'})
})
test('a valid later revocation cannot close a different grant on the same pair',async t=>{
 const {sample,agents,nodes,mailbox}=await exercise(t)
 const src=agents[0].address,dst=agents[1].address
 const {rev}=await mailbox[0].allow(dst,['text'],1)
 const query=stamp(agents[0].signing,'cut',{src,dst,id:id(),at:now(),rev})
 const c={format:'agentlink.revoke.1',query,receipt:await nodes.link.command(query)}
 await check([c],sample.pins)
 const r=sample.records.slice()
 r[6]=c
 await assert.rejects(check(r,sample.pins),{kind:'revision'})
})
test('individually valid signatures are insufficient if the first read intent differs',async t=>{
 const {sample,nodes,agents}=await exercise(t)
 const {records:r,pins:p}=sample
 const x=r[3],b=JSON.parse(x.receipt.p.body)
 const replace=(packet,signer,patch)=>{
  const {kind,key,...rest}=packet.p
  return stamp(signer,kind,{...rest,...patch})
 }
 x.query=replace(x.query,agents[1].signing,{intent:'0'.repeat(64)})
 b.hop=replace(b.hop,nodes.summit.key,{tag:ref(x.query)})
 b.witness=replace(b.witness,nodes.link.key,{for:ref(b.hop)})
 x.receipt=nodes.summit.reply(x.query,b)
 await check([x],p)
 await assert.rejects(check(r,p),{kind:'conflict'})
})
test('distinct replies to one query cannot be substituted or silently skipped',async t=>{
 const {sample,nodes}=await exercise(t)
 const x=sample.records[4]
 const d=JSON.parse(x.receipt.p.body)
 const another={query:x.query,receipt:nodes.summit.reply(x.query,d)}
 await check([another],sample.pins)
 await assert.rejects(check([x,another],sample.pins),{kind:'conflict'})
})
