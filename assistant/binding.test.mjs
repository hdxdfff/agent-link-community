import test from 'node:test'
import assert from 'node:assert/strict'
import {localPolicy,boundOllama} from './binding.mjs'
import {id} from '../mesh/wire.mjs'

const model='qwen3:8b'
function fake(){
 const item={name:model,size:160,digest:'2'.repeat(64)},calls=[]
 const run=async(path,signal,data)=>{
  if(path==='/api/tags')return {models:[{...item}]}
  assert.equal(path,'/api/chat')
  assert.equal(data.model,model)
  assert.equal(data.messages.length,1)
  assert.equal(data.tools,undefined)
  calls.push(data)
  return {model,done:true,message:{role:'assistant',content:'done'}}
 }
 return {item,run,calls}
}
test('the same installed weights, tag and private policy salt are required',async()=>{
 const {item,run,calls}=fake(),salt=id(),controller=new AbortController()
 const policy=await localPolicy(model,salt,run)
 assert.notEqual(await localPolicy(model,id(),run),policy)
 const answer=boundOllama({model,salt,policy},run)
 assert.equal(await answer('question',controller.signal),'done')
 assert.equal(calls.length,1)
 for(const digest of ['','a'.repeat(64),'2'.repeat(65),undefined]){
  item.digest=digest
  await assert.rejects(answer('question',controller.signal))
 }
 item.digest='2'.repeat(64)
 item.remote_host='example.invalid'
 await assert.rejects(answer('question',controller.signal))
 assert.equal(calls.length,1)
})
test('a local model tag changed during inference cannot send the result',async()=>{
 const {item,run,calls}=fake(),salt=id()
 const policy=await localPolicy(model,salt,run)
 const answer=boundOllama({model,salt,policy},async(...args)=>{
  const result=await run(...args)
  if(args[0]==='/api/chat')item.digest='5'.repeat(64)
  return result
 })
 await assert.rejects(answer('question',AbortSignal.timeout(1000)),{status:403})
 assert.equal(calls.length,1)
})
