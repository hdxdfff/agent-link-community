import test from 'node:test'
import assert from 'node:assert/strict'
import {ollama} from './ollama.mjs'
const model='qwen3:8b',controller=new AbortController()
const tags={models:[{name:model,size:10}]}
test('Ollama receives exactly one message, a fixed cap and no tools',async()=>{
 let calls=0
 const answer=await ollama(model,async(path,signal,body)=>{
  if(path==='/api/tags')return tags
  assert.equal(path,'/api/chat')
  assert.equal(signal,controller.signal)
  assert.deepEqual(body.messages,[{role:'user',content:'只回答 OK'}])
  assert.equal(body.tools,undefined)
  assert.equal(body.options.num_predict,192)
  assert.equal(body.model,model)
  assert.equal(body.stream,false)
  calls++
  return {model,done:true,message:{role:'assistant',content:'OK'}}
 })
 assert.equal(await answer('只回答 OK',controller.signal),'OK')
 assert.equal(calls,1)
})
test('reject remote, missing, partial or tool-using model',async()=>{
 for(const name of ['host/remote:123','a:b-cloud','http://else','qwen3'])await assert.rejects(ollama(name,()=>assert.fail()))
 for(const list of [{models:[]},{models:[{name:model,size:12,remote_host:'test'}]}])await assert.rejects(ollama(model,()=>list))
 for(const r of [{done:false},{done_reason:'length'},{model:'other'},{remote_model:'test'},{message:{role:'assistant',content:'abc',tool_calls:[]}}]){
  const answer=await ollama(model,p=>p==='/api/tags'?tags:{model,done:true,message:{role:'assistant',content:'abc'},...r})
  await assert.rejects(answer('hello',controller.signal))
 }
})
