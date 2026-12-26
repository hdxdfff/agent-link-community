import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {trial} from './worker.mjs'
import {messages} from './models.mjs'
import {request,keypair,stamp,now} from '../federation/wire.mjs'
import pins from '../federation/pins.json' with {type:'json'}
const origin='https://agent-link-genesis.agentlink-lab.workers.dev'
const k=keypair()
const q=request(k,pins.east.relay,pins.west.relay,pins.link)
async function send(body,originHeader=origin,path='open',quota=true){
 const raw=JSON.stringify(body),req=new Request(origin+'/trial/'+path,{method:'POST',body:raw,
 headers:{'content-type':'application/json',origin:originHeader,'content-length':String(Buffer.byteLength(raw))}})
 let calls=0
 const response=await trial(req,{LIMIT:{limit:async()=>({success:quota})},EAST:{fetch:async(url,options)=>{
  calls++;assert.equal(url,pins.east.url+'/v1/open')
  assert.equal(options.redirect,'manual')
  return Response.json({q:body.q})
 }}})
 return [response.status,calls]
}
test('browser proxy pins a signed checksum and rejects custom relay, input or origin',async()=>{
 assert.deepEqual(await send({q}),[200,1])
 assert.deepEqual(await send({q},'https://external.example'),[403,0])
 assert.deepEqual(await send({q},origin,'open',false),[429,0])
 for(const body of [{q,url:'https://bad.example'}, {q:request(k,pins.east.relay,pins.west.relay,pins.link,'retry')},
 {q:request(k,keypair().key,pins.west.relay,pins.link)}, {q:{...q,p:{...q.p,id:'a'.repeat(32)}}},
 {q:stamp(k,'ask',{...q.p,at:now()-1000})},{q:stamp(k,'ask',{...q.p,input:'shell'})}]){
  const [code,n]=await send(body);assert.ok(code>=400);assert.equal(n,0)
 }
 assert.equal((await send({q},origin,'confirm'))[1],0)
 assert.equal((await send({q},origin,'forward'))[1],0)
})
test('Messages accepts a final text block and excludes reasoning, tools and partial output',async()=>{
 const model='qwen3:8b',t={type:'text',text:'52'},signal=new AbortController().signal
 const invoke=async content=>{
  const f=await messages(model,async path=>path==='/api/tags'?{models:[{name:model,size:10}]}:
   {model,type:'message',role:'assistant',stop_reason:'end_turn',content})
  return f('question',signal)
 }
 assert.equal(await invoke([t]),'52')
 assert.equal(await invoke([{type:'thinking'},t]),'52')
 for(const body of [[],[{type:'tool_use'},t],[t,t],[{type:'text',text:'<think>'}]])await assert.rejects(invoke(body))
})
test('offline browser verifier checks every hop of the pinned transcript',async()=>{
 const {validate}=await import('./public/trial.js')
 const t=JSON.parse(readFileSync(new URL('sample.json',import.meta.url)))
 await validate(t,t.q,true)
 for(const field of Object.keys(t)){
  const x=structuredClone(t);x[field].sig='invalid'
  await assert.rejects(validate(x,t.q,true))
 }
})
