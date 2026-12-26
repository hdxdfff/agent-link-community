import {test} from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,randomUUID} from 'node:crypto'
import {me,peer,check,build,makeSignature,run} from './protocol.mjs'
import {Probe} from './worker.mjs'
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
 const ctlBody={signature:makeSignature(ctl.key,[run,'/send',kv.get('pub'),k.pub,env.URL,env.START,env.END])}
 assert.equal((await post('/send',{})).status,403)
 let calls=0
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  calls++;assert.equal(url,env.URL)
  const v=JSON.parse(opts.body)
  check(v,kv.get('pub'),me,v.id)
  return Response.json(build(k.key,me,v.id,true))
 })
 assert.equal((await post('/send',ctlBody)).status,200)
 assert.equal((await post('/send',ctlBody)).status,403)
 assert.equal(calls,1)
})
test('rejected receipt stops this run',async t=>{
 const k=keys(),ctl=keys(),kv=new Map();kv.put=kv.set.bind(kv)
 const start=Math.floor(Date.now()/1000)-1
 const env={START:String(start),END:String(start+1800),PEER:k.pub,URL:'https://test.invalid/',CONTROL:ctl.pub}
 const box=new Probe({storage:{kv}},env)
 t.mock.method(globalThis,'fetch',async()=>Response.json({bad:true}))
 const body=JSON.stringify({signature:makeSignature(ctl.key,[run,'/send',kv.get('pub'),k.pub,env.URL,env.START,env.END])})
 const res=await box.fetch(new Request('https://a.invalid/send',{method:'POST',body}))
 assert.equal(res.status,502)
 assert.equal(box.active(),false)
})
