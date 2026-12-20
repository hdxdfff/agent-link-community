import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,existsSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {hash,now,id,keypair,stamp,ref} from '../mesh/wire.mjs'
import {identity} from '../mesh/agent.mjs'
import {verifyLink,checkLinkText} from './review.mjs'

function sample(){
 const a=identity('link'),b=identity('summit'),first=keypair(),second=keypair()
 const profile={link:{key:first.key},summit:{key:second.key}}
 const expected={booking:hash(id()),target:id(),reply:id()}
 const at=now()
 const query=stamp(a.signing,'talk.review',{id:id(),src:a.address,dst:b.address,at,rev:1,other:2,
  until:at+80,...expected})
 const hop=stamp(first,'hop',{op:'review',nonce:id(),at,tag:ref(query),version:2,from:'link',to:'summit',claim:''})
 function envelope(fields={},changed=hop,change={}){
  const data={state:'linked',tag:hash(id()),answerTag:hash(id()),code:'',...fields}
  const witness=stamp(second,'proof',{for:ref(changed),at,body:JSON.stringify(data),...change})
  const receipt=stamp(first,'proof',{for:ref(query),at,body:JSON.stringify({hop:changed,witness})})
  return {query,receipt}
 }
 return {profile,expected,record:envelope(),envelope,first,hop}
}
test('offline answer check binds the requester, two homes, booking and both IDs',()=>{
 const {profile,expected,record}=sample()
 const v=checkLinkText(JSON.stringify(record)+'\n',expected,profile)
 assert.equal(v.signatures,4)
 assert.equal(v.modelVerified,false)
 assert.equal(v.request,expected.target)
 assert.equal(v.answer,expected.reply)
 for(const k of Object.keys(expected))assert.throws(()=>verifyLink(record,{...expected,[k]:id()},profile))
 for(const key of ['query','receipt']){
  const other=structuredClone(record)
  other[key].p.at-=1
  assert.throws(()=>verifyLink(other,expected,profile))
 }
 assert.throws(()=>verifyLink(record,expected,{...profile,summit:profile.link}))
 assert.throws(()=>checkLinkText(JSON.stringify(record)+' ',expected,profile))
})
test('correctly signed mismatched hops, tags, stale witnesses and alternative semantics are refused',()=>{
 const {profile,expected,envelope,hop,first}=sample()
 for(const bad of [{state:'open'},{state:'read'},{code:id()},{answerTag:''},{tag:id()},
     {tag:hash('x'),answerTag:hash('x')},{extra:'x'}]){
  assert.throws(()=>verifyLink(envelope(bad),expected,profile))
 }
 for(const bad of [{from:'summit'},{op:'live'},{nonce:''},{claim:'x'},{at:now()-100},{version:3}]){
  const altered=stamp(first,'hop',{...hop.p,...bad})
  assert.throws(()=>verifyLink(envelope({},altered),expected,profile))
 }
 for(const bad of [{at:now()+95},{at:now()-95},{for:hash(id())}]){
  assert.throws(()=>verifyLink(envelope({},hop,bad),expected,profile))
 }
})
test('direct addresses preserve case, require the right home and never create or publish identity during lookup',t=>{
 const root=mkdtempSync(join(tmpdir(),'agent-link-test-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const dir=join(root,'identity')
 const run=(...args)=>spawnSync(process.execPath,[
    fileURLToPath(new URL('../assistant/cli.mjs',import.meta.url)),...args],
    {env:{...process.env,AL42_HOME:dir},encoding:'utf8',timeout:12000})
 const {address}=identity('link')
 const found=run('resolve',address)
 assert.equal(found.status,0)
 assert.deepEqual(JSON.parse(found.stdout),{peer:address,fingerprint:hash(address),directoryLookup:false})
 for(const bad of [identity('summit').address,address+' ',address+':extra',address.slice(0,-1)]){
  assert.notEqual(run('resolve',bad).status,0)
 }
 assert(!existsSync(dir))
 const a=run('init-local')
 assert.equal(a.status,0)
 const me=JSON.parse(a.stdout)
 assert.deepEqual(Object.keys(me).sort(),['address','fingerprint'])
 assert.ok(me.address.startsWith('al38:summit:'))
 assert.equal(me.fingerprint,hash(me.address))
 assert.equal(run('init-local').stdout,a.stdout)
 assert.equal(run('address').stdout,a.stdout)
 assert.notEqual(run('allow',address,hash('wrong fingerprint')).status,0)
 assert.notEqual(run('talk',address,'qwen3:8b','1','5').status,0)
})

import nacl from '../mesh/vendor/nacl-fast.cjs'
import {verifyAnswer} from './card.mjs'
function browser(){
 const {profile:pins,expected,record,envelope,hop,first}=sample()
 const value=verifyLink(record,expected,pins)
 const {id:queryId,src,dst,rev,other,until,at}=record.query.p
 const scope={...expected,src,dst,rev,other,until,queryId,questionTag:value.questionTag,answerTag:value.answerTag}
 return {options:{pins,nacl,expected:scope,now:at},record,value,hop,envelope,first}
}
test('the phone checks the exact two local ciphertexts and the fresh question window',async()=>{
 const {options,record,value}=browser()
 assert.deepEqual(await verifyAnswer(record,options),value)
 assert.equal(Object.isFrozen(await verifyAnswer(record,options)),true)
 for(const name of Object.keys(options.expected)){
  const v=options.expected[name]
  const expected={...options.expected,[name]:typeof v==='number'?v+1:v.slice(1)+v[0]}
  await assert.rejects(verifyAnswer(record,{...options,expected}))
 }
 for(const now of [undefined,options.now+60,options.now-60,options.expected.until])
  await assert.rejects(verifyAnswer(record,{...options,now}))
 const copy=structuredClone(record)
 const received=verifyAnswer(copy,options)
 copy.query.p.reply=id()
 assert.deepEqual(await received,value)
})
test('a forged, replayed or different node transcript does not become an answer receipt in the phone',async()=>{
 const {options,record,first,hop,envelope}=browser()
 for(const key of ['query','receipt']){
  const bad=structuredClone(record)
  bad[key].sig=bad[key].sig.slice(1)
  await assert.rejects(verifyAnswer(bad,options))
 }
 const other=browser()
 await assert.rejects(verifyAnswer(other.record,{...options,pins:other.options.pins}))
 for(const change of [{claim:'x'},{from:'other'},{version:1},{tag:hash(id())}]){
  const altered=stamp(first,'hop',{...hop.p,...change})
  const alt=envelope({},altered)
  const v=JSON.parse(JSON.parse(alt.receipt.p.body).witness.p.body)
  await assert.rejects(verifyAnswer(alt,{...options,expected:{...options.expected,
   questionTag:v.tag,answerTag:v.answerTag}}))
 }
 for(const bad of [envelope({state:'open'}),envelope({unused:'x'}),envelope({},hop,{for:hash(id())})]){
  await assert.rejects(verifyAnswer(bad,options))
 }
 await assert.rejects(verifyAnswer(record,{...options,pins:{...options.pins,summit:options.pins.link}}))
})
