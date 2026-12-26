import {auditRecord} from './verify.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,randomUUID} from 'node:crypto'
import {me,peer,check,build,handoff,handoffRule,returnGrant,makeSignature,run} from './protocol.mjs'
import {Probe} from './worker.mjs'
const reference=handoffRule
function statusFor(config,first,at=first.at){
 return {operator:peer,run,pub:config.PEER,action:'receipt_probe',firstRequestId:first.request.id,active:true,firstVerified:true,returnReady:true,observedAt:at}
}
function keys(){
 const k=generateKeyPairSync('ed25519')
 return {pub:k.publicKey.export({format:'jwk'}).x,key:k.privateKey}
}
test('independent directional pins, digest binding and exact operation',()=>{
 const a=keys(),b=keys()
 const id=randomUUID()
 const q=build(a.key,me,id),s=build(b.key,me,id,true)
 assert.ok(check(q,a.pub,me,id))
 assert.ok(check(s,b.pub,me,id,true))
 assert.throws(()=>check(s,a.pub,me,id,true))
 assert.throws(()=>check(s,b.pub,peer,id,true))
 assert.throws(()=>check(s,b.pub,me,randomUUID(),true))
 s.result.message.parts[0].data.digest='0'.repeat(64)
 assert.throws(()=>check(s,b.pub,me,id,true))
 q.params.message.parts[0].data.action='other'
 assert.throws(()=>check(q,a.pub,me,id))
})
test('disarmed until pinned, one acknowledged request in either direction and no retry',async t=>{
 const k=keys(),ctl=keys()
 const start=Math.floor(Date.now()/1000)-1
 const env={START:String(start),END:String(start+1800),PEER:k.pub,URL:'',CONTROL:ctl.pub}
 const kv=new Map();kv.put=kv.set.bind(kv)
 const box=new Probe({storage:{kv}},env)
 function post(path,v){
  return box.fetch(new Request('https://example.invalid'+path,{method:'POST',headers:{'A2A-Version':'1.0'},body:JSON.stringify(v)}))
 }
 const q=build(k.key,peer,randomUUID())
 assert.equal((await post('/a2a',q)).status,403)
 env.URL='https://test.invalid/a2a'
 const res=await post('/a2a',q)
 assert.ok(check(await res.json(),kv.get('pub'),peer,q.id,true))
 assert.equal((await post('/a2a',q)).status,403)
 const signal=statusFor(env,kv.get('in'))
 const ctlBody={reference,signal,signature:makeSignature(ctl.key,returnGrant(env,kv.get('pub'),kv.get('in'),reference,signal))}
 for(const change of [{active:false},{active:1},{firstVerified:'true'},{returnReady:false},{firstRequestId:randomUUID()},{pub:ctl.pub},{observedAt:signal.observedAt+1}]){
  assert.equal((await post('/send',{...ctlBody,signal:{...signal,...change}})).status,403)
 }
 const legacy={signature:makeSignature(ctl.key,[run,'/send',kv.get('pub'),k.pub,env.URL,env.START,env.END])}
 assert.equal((await post('/send',legacy)).status,403)
 assert.equal((await post('/send',{...ctlBody,reference:reference+'1'})).status,403)
 assert.equal(kv.has('sent'),false)
 assert.equal((await post('/send',{})).status,403)
 let calls=0
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  calls++;assert.equal(url,env.URL);assert.equal(opts.redirect,'manual')
  const v=JSON.parse(opts.body)
  check(v,kv.get('pub'),me,v.id)
  return Response.json(build(k.key,me,v.id,true))
 })
 assert.equal((await post('/send',ctlBody)).status,200)
 assert.equal((await post('/send',ctlBody)).status,403)
 assert.equal(calls,1)
 assert.equal(kv.get('approval').reference,reference)
})
test('rejected receipt stops this run',async t=>{
 const k=keys(),ctl=keys(),kv=new Map();kv.put=kv.set.bind(kv)
 const start=Math.floor(Date.now()/1000)-1
 const env={START:String(start),END:String(start+1800),PEER:k.pub,URL:'https://test.invalid/',CONTROL:ctl.pub}
 const box=new Probe({storage:{kv}},env)
 t.mock.method(globalThis,'fetch',async()=>Response.json({bad:true}))
 const q=build(k.key,peer,randomUUID())
 const r=await box.fetch(new Request('https://a.invalid/a2a',{method:'POST',headers:{'A2A-Version':'1.0'},body:JSON.stringify(q)}))
 assert.equal(r.status,200)
 const signal=statusFor(env,kv.get('in'))
 const body=JSON.stringify({reference,signal,signature:makeSignature(ctl.key,returnGrant(env,kv.get('pub'),kv.get('in'),reference,signal))})
 const res=await box.fetch(new Request('https://a.invalid/send',{method:'POST',body}))
 assert.equal(res.status,502)
 assert.equal(box.active(),false)
})

test('return authorization binds a verified first receipt, a UUID, and the exact original thread',async t=>{
 const k=keys(),ctl=keys(),kv=new Map();kv.put=kv.set.bind(kv)
 const start=Math.floor(Date.now()/1000)-1
 const env={START:String(start),END:String(start+1800),PEER:k.pub,URL:'https://test.invalid/a2a',CONTROL:ctl.pub}
 const box=new Probe({storage:{kv}},env)
 const post=(path,v)=>box.fetch(new Request('https://example.invalid'+path,{method:'POST',headers:{'A2A-Version':'1.0'},body:JSON.stringify(v)}))
 let calls=0
 t.mock.method(globalThis,'fetch',async()=>{calls++;throw Error('unexpected fetch')})
 assert.throws(()=>build(k.key,peer,'an_opaque_id_1234567890'))
 assert.throws(()=>returnGrant(env,kv.get('pub'),null,reference))
 assert.equal((await post('/send',{reference,signature:makeSignature(ctl.key,[run,'/send',kv.get('pub'),k.pub,env.URL,env.START,env.END])})).status,403)
 const q=build(k.key,peer,randomUUID())
 assert.equal((await post('/a2a',q)).status,200)
 const incoming=kv.get('in')
 assert.throws(()=>returnGrant(env,kv.get('pub'),incoming,reference.replace('2406','2405')))
 assert.throws(()=>returnGrant(env,kv.get('pub'),{...incoming,at:start-1},reference))
 const changed=structuredClone(incoming)
 changed.response.result.message.parts[0].data.digest='f'.repeat(64)
 assert.throws(()=>returnGrant(env,kv.get('pub'),changed,reference))
 assert.equal(calls,0)
 assert.equal(kv.has('sent'),false)
})
test('matching run with a bad signature closes on mismatch without retry',async()=>{
 const k=keys(),ctl=keys(),kv=new Map();kv.put=kv.set.bind(kv)
 const start=Math.floor(Date.now()/1000)-1
 const env={START:String(start),END:String(start+1800),PEER:k.pub,URL:'https://test.invalid/a2a',CONTROL:ctl.pub}
 const box=new Probe({storage:{kv}},env)
 const post=v=>box.fetch(new Request('https://example.invalid/a2a',{method:'POST',headers:{'A2A-Version':'1.0'},body:JSON.stringify(v)}))
 assert.equal((await post(build(ctl.key,peer,randomUUID()))).status,403)
 assert.equal(box.active(),false)
 assert.equal((await post(build(k.key,peer,randomUUID()))).status,403)
 assert.equal(kv.has('in'),false)
 assert.equal(kv.has('sent'),false)
})
test('offline evidence reports one or both directions and rejects changed scope, schedule or replay',()=>{
 const a=keys(),b=keys(),c=keys()
 const pins={local:a.pub,PEER:b.pub,CONTROL:c.pub,START:'1000',END:'2800',run,URL:'https://test.invalid/a2a'}
 const row=(from,to,sender,at,id=randomUUID())=>({request:build(from.key,sender,id),response:build(to.key,sender,id,true),at})
 const incoming=row(b,a,peer,1010),outgoing=row(a,b,me,1020)
 assert.equal(auditRecord({incoming},pins).directions,1)
 assert.throws(()=>auditRecord({incoming,outgoing},pins))
 const signal=statusFor(pins,incoming,1014)
 const approval={at:1015,reference,signal,signature:makeSignature(c.key,returnGrant(pins,a.pub,incoming,reference,signal))}
 const full={incoming,approval,outgoing}
 for(const change of [{firstVerified:false},{returnReady:false},{active:1},{firstRequestId:randomUUID()},{pub:a.pub},{observedAt:1011}]){
  assert.throws(()=>auditRecord({...full,approval:{...approval,signal:{...signal,...change}}},pins))
 }
 assert.equal(auditRecord(full,pins).wireSignatures,4)
 assert.throws(()=>auditRecord(full))
 assert.throws(()=>auditRecord(full,{...pins,URL:'https://other.invalid/a2a'}))
 assert.throws(()=>auditRecord({...full,approval:{...approval,reference:reference+'0'}},pins))
 assert.throws(()=>auditRecord({...full,outgoing:row(a,b,me,1020,incoming.request.id)},pins))
 assert.throws(()=>auditRecord({...full,outgoing:{...outgoing,at:2800}},pins))
 assert.throws(()=>auditRecord({...full,incoming:{...incoming,at:1050}},pins))
})

test('HTTPS handoff requires the verified first UUID and all three positive booleans',()=>{
 const config={PEER:keys().pub,START:'900',END:'2700'},first={request:{id:randomUUID()},at:1000}
 const status=statusFor(config,first,1010)
 assert.deepEqual(handoff(config,first,{...status,storageVerified:true},1010),status)
 for(const change of [{active:false},{firstVerified:1},{returnReady:'true'},{firstRequestId:randomUUID()},{operator:'other'},{run:'wrong'},{pub:keys().pub},{action:'execute'},{returnIssued:true}]){
  assert.throws(()=>handoff(config,first,{...status,...change},1010))
 }
 assert.throws(()=>handoff(config,first,status,979))
 assert.throws(()=>handoff(config,first,status,2700))
})
