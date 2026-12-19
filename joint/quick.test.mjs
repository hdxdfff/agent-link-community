import {test} from 'node:test'
import assert from 'node:assert/strict'
import {runCheck} from '../check.mjs'

test('quick check never uses the network without explicit opt-in, including unknown flags',async()=>{
 let count=0
 const stop=()=>{count++;throw Error('unexpected network access')}
 for(const lang of [[],['--zh']]){
  const log=[]
  await runCheck(lang,stop,s=>log.push(s))
  assert.match(log[0],/14 /);assert.match(log[1],/12 /);assert.match(log[2],/1 /)
 }
 await assert.rejects(runCheck(['--livel'],stop),{stage:'input'})
 await assert.rejects(runCheck(['--live','--live'],stop),{stage:'input'})
 assert.equal(count,0)
})
test('a mismatched discovery key never triggers a live call',async()=>{
 const calls=[]
 const check=runCheck(['--live'],async(url,options)=>{
  calls.push({url,method:options.method||'GET',redirect:options.redirect})
  return Response.json({supportedInterfaces:[{protocolVersion:'1.0',protocolBinding:'JSONRPC',
   url:'https://agent-link-connect.agentlink-lab.workers.dev/a2a'}],capabilities:{extensions:[{required:false,
    uri:'https://agent-link-connect.agentlink-lab.workers.dev/.well-known/beacon-receipt-v1.json',
    params:{pin:'different'}}]}})
 },()=>{})
 await assert.rejects(check,{stage:'Beacon card'})
 assert.deepEqual(calls,[{url:'https://agent-link-connect.agentlink-lab.workers.dev/.well-known/agent-card.json',method:'GET',redirect:'error'}])
})
