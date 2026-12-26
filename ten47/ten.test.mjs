import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {keypair,request,ref,now,stamp,ack,id,hash} from '../federation/wire.mjs'
import pins from '../federation/pins.json' with {type:'json'}
import {order,inspect,summarize,fingerprint} from './protocol.mjs'
import {compute} from '../first46/public/tools.mjs'
import {History} from '../first46/worker.mjs'
import {audit,digest} from '../first46/service.mjs'
import native from './native.json' with {type:'json'}
const key=keypair()
function fixture(t){
 const old=structuredClone(pins)
 t.after(()=>Object.assign(pins,old))
 const a=keypair(),b=keypair(),k=keypair()
 pins.east={relay:a.key};pins.west={relay:b.key,node:k.key};pins.link=id()
 const q=request(key,a.key,b.key,pins.link)
 const f=stamp(a,'route',{request:ref(q)})
 const r=stamp(k,'answer',{route:ref(f),model:'none',challenge:id(),output:hash(q.p.input)})
 const w=stamp(b,'witness',{answer:ref(r)}),proof={q,f,r,w}
 proof.ack=ack(key,proof);proof.pass=stamp(a,'pass',{ack:ref(proof.ack)})
 proof.done=stamp(b,'complete',{pass:ref(proof.pass),at:now()})
 proof.receipt=stamp(a,'receipt',{complete:ref(proof.done)})
 return proof
}
async function engine(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close())
 const kv=new Map()
 let ready
 const h=new History({blockConcurrencyWhile:f=>ready=f(),storage:{
  sql:{exec:(q,...a)=>({toArray:()=>db.prepare(q).all(...a)})},get:k=>kv.get(k),put:(k,v)=>kv.set(k,v),transactionSync:f=>f()
 }},{})
 await ready
 return h
}
test('signed receipt gates execution, replay is stable, conflicts rejected and plaintext not retained',async t=>{
 const proof=fixture(t),h=await engine(t),pub=h.identity.key
 const send=x=>h.execute(new Request('https://local/api/run',{method:'POST',body:JSON.stringify(x)}))
 const x=order(key,proof,'unique','example42\na\nexample42',pub)
 const r=await (await send(x)).json()
 assert.equal(inspect(x,r,pub).output,'example42\na')
 assert.deepEqual(await (await send(x)).json(),r)
 const change=(p)=>({...x,call:stamp(key,'call47',{...x.call.p,...p})})
 assert.equal((await send(change({service:'counts'}))).status,409)
 for(const v of [change({at:now()-122}),change({to:key.key}),{...x,text:'b'},order(keypair(),proof,'unique','abc',pub),{...x,proof:{}}])assert.ok((await send(v)).status>=400)
 assert.throws(()=>inspect(x,{...r,output:'b'},pub))
 assert.throws(()=>inspect(x,r,key.key))
 for(const tbl of ['replay47','cohort47']){
  const data=h.sql('SELECT * FROM '+tbl);assert.equal(data.length,1)
  assert(!JSON.stringify(data).includes('example42'))
 }
})
test('funnel deduplicates and expires, membership can be withdrawn without inflating verification',async t=>{
 const h=await engine(t)
 h.event(key.key,true,true);h.event(key.key,false,false);h.event(keypair().key,false,false)
 const cohort=h.sql('SELECT * FROM cohort47')
 const members={available:true,rows:[{key:key.key,reviewed:true}]}
 const s=summarize(cohort,members)
 assert.equal(s.started,2);assert.equal(s.reviewed,1);assert.equal(s.confirmationPct,50);assert.equal(s.servicePct,100)
 assert.equal(summarize(cohort,{...members,partial:true}).listed,null)
 assert.equal(summarize(cohort,{...members,rows:[]}).reviewed,0)
 assert.equal(summarize([{at:now()-2592000,tag:fingerprint(key.key)}],members).listingPct,null)
})
test('strict bounds, unicode, median and safe event labels',()=>{
 assert.equal(compute('counts','__proto__\n中文\n中文'),'[["中文",2],["__proto__",1]]')
 assert.equal(JSON.parse(compute('latency','1,3,4,7')).medianMs,3.5)
 for(const x of ['','-2','NaN','1e10','1\u0000','9'.repeat(2049)])assert.throws(()=>compute('latency',x))
 assert.throws(()=>compute('unique','人'.repeat(683)))
 assert.throws(()=>compute('shell','x'))
})
test('Qwen / GPT-OSS uses signed model selection and cannot downgrade or substitute a model',()=>{
 const {bundle,rows,result}=native
 assert.deepEqual(audit(bundle,rows,digest(bundle.plan)),result)
 const b=structuredClone(bundle);delete b.plan.pair
 assert.throws(()=>audit(b,rows,digest(b.plan)))
 b.plan.pair='unknown';assert.throws(()=>digest(b.plan))
})
