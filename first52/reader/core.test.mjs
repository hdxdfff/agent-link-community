import test from 'node:test'
import assert from 'node:assert/strict'
import sample from '../example.json' with {type:'json'}
import {verifyReceipt,verifyService} from '../first-link.mjs'
import {inspectBytes,limit,compareReceipts} from './core.mjs'

const receipt=sample.input.proof
const bytes=data=>Buffer.from(JSON.stringify(data))
const read=data=>inspectBytes(bytes(data))
const edit=async change=>{
 const doc=structuredClone(sample)
 change(doc)
 await assert.rejects(read(doc))
}

test('offline Web Crypto matches the First Link SDK on signatures, identifiers and service',async()=>{
 const [eight,ten]=await Promise.all([read(receipt),read(sample)])
 const r=verifyReceipt(receipt),s=verifyService(sample)
 assert.equal(eight.exchange,r.exchange)
 assert.equal(eight.signatures,8)
 assert.equal(ten.exchange,s.exchange)
 assert.equal(ten.serviceReceipt,s.serviceReceipt)
 assert.equal(ten.signatures,10)
 assert.equal(ten.service,'counts')
 assert.equal(eight.chain,ten.chain)
 assert.ok(/^[a-f0-9]{64}$/.test(eight.chain))
 assert.equal(ten.answered,sample.response.answer.p.at)
 assert.doesNotMatch(JSON.stringify([eight,ten]),/delivered|retry|challenge|"key"|"sig"|input|output/)
})

test('pairing is order independent and counts ten unique signatures',async()=>{
 const a=await read(receipt),b=await read(sample)
 for(const rows of [[a,b],[b,a]]){
  assert.deepEqual(compareReceipts(rows),{scope:'paired',rows:[a,b],signatures:10})
 }
 assert.equal(compareReceipts([a]).scope,'exchange')
 assert.equal(compareReceipts([b]).scope,'service')
 for(const items of [[],[a,a],[b,b],[a,b,a]])assert.throws(()=>compareReceipts(items))
 for(const altered of [{exchange:'0'.repeat(64)},{chain:'0'.repeat(64)}]){
  const out=compareReceipts([a,{...b,...altered}])
  assert.equal(out.signatures,null)
  assert.equal(out.scope,'mismatch')
 }
})

test('JSON key order and whitespace are not part of the comparison',async()=>{
 const shuffled=JSON.stringify(receipt,(_,v)=>v&&typeof v==='object'?
  Object.fromEntries(Object.entries(v).reverse()):v,2)
 const r=await inspectBytes(Buffer.from('\n '+shuffled+'\t'))
 assert.deepEqual(r,await read(receipt))
})

test('all ten signatures and pinned routes are mandatory',async()=>{
 const all=[...Object.keys(receipt).map(k=>d=>d.input.proof[k]),d=>d.input.call,d=>d.response.answer]
 assert.equal(all.length,10)
 for(const get of all){
  await edit(d=>{const m=get(d);m.sig=(m.sig[0]==='A'?'B':'A')+m.sig.slice(1)})
  await edit(d=>{delete get(d).sig})
  await edit(d=>{get(d).p.key='Y'.repeat(43)})
  await edit(d=>{get(d).p.extra=true})
  await edit(d=>{get(d).sig+='='})
 }
})

test('edited request, copied signature, unsigned metadata and inline commands are rejected',async()=>{
 for(const change of [
  d=>{d.input.proof.q.p.service='incident'},d=>{d.input.proof.r.p.model='live'},
  d=>{d.input.proof.ack.sig=d.input.proof.q.sig},d=>{d.input.proof.q.p.id=0},
  d=>{d.input.proof.done.p.at+=900},d=>{d.response.answer.p.at-=400},
  d=>{d.input.call.p.to=d.input.proof.q.p.key},d=>{d.input.call.p.service='exec'},
  d=>{d.response.output='new'},d=>{d.input.text='\ud901'},d=>{d.response.output='\udf00'},
  d=>{d.input.text='<img src=x onerror="alert(1)">'},d=>{d.response.url='remote'},
  d=>{d.input.proof['q r']=null;delete d.input.proof.q;delete d.input.proof.r},
  d=>{d.input.proof.f={p:null,sig:null}},d=>{d.input.proof.ack=null},
  d=>{d.input.proof.r.p.challenge=[]},d=>{d.response.answer.p.key=''},
  d=>{d.response.answer.p.at=-1},d=>{d.input.proof.receipt.p.complete=false},
 ])await edit(change)
})

test('duplicate keys, excessive nesting, malformed UTF-8 and excessive input fail closed',async()=>{
 const text=JSON.stringify(receipt)
 const duplicate='{"q":null,'+text.slice(1)
 const encoded='{"\\u0071":1,'+text.slice(1)
 const polluted='{"__proto__":{"tested":true},'+text.slice(1)
 const bad=Buffer.concat([Buffer.from([0xff]),Buffer.from(text)])
 for(const s of [duplicate,encoded,polluted,text.replace('"sig":','"sig":"ignored","sig":'),bad,
  text.padEnd(limit+1),'['.repeat(9000)+']'.repeat(9000),'{}','[]','null','true','','\ufeff'+text]){
  await assert.rejects(inspectBytes(Buffer.from(s)))
 }
 assert.equal(Object.hasOwn(Object.prototype,'tested'),false)
 assert.equal((await inspectBytes(Buffer.from(text.padEnd(limit)))).signatures,8)
})

test('eight signed records alone cannot stand in for a service result',async()=>{
 for(const name of Object.keys(receipt)){
  const changed=structuredClone(receipt)
  delete changed[name]
  await assert.rejects(read(changed))
 }
 for(const item of [sample.input,sample.response,{input:sample.input},{response:sample.response}]){
  await assert.rejects(read(item))
 }
})
