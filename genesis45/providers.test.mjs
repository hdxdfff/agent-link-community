import test from 'node:test'
import assert from 'node:assert/strict'
import {answer,native,profile} from './providers.mjs'
const data={
 openai:{status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'52'}]}]},
 anthropic:{type:'message',role:'assistant',stop_reason:'end_turn',content:[{type:'text',text:'52'}]},
 gemini:{candidates:[{finishReason:'STOP',content:{parts:[{text:'52'}]}}]},
 deepseek:{choices:[{finish_reason:'stop',message:{role:'assistant',content:'52'}}]}
}
test('fixed provider hosts, no redirects or second inference, reject injected content',async t=>{
 const question='A service counted 43 boxes. Nine more arrive. How many now? Answer with just the number.'
 const hosts={openai:'api.openai.com',anthropic:'api.anthropic.com',gemini:'generativelanguage.googleapis.com',deepseek:'api.deepseek.com'}
 const keys=['OPENAI_API_KEY','ANTHROPIC_API_KEY','GEMINI_API_KEY','DEEPSEEK_API_KEY']
 const original=global.fetch
 t.after(()=>{global.fetch=original})
 const signal=new AbortController().signal
 for(const [i,api] of Object.keys(hosts).entries()){
  let calls=0
  global.fetch=async (url,options)=>{
   assert.equal(new URL(url).hostname,hosts[api])
   assert.equal(options.redirect,'error')
   assert.ok(!JSON.parse(options.body).tools)
   calls++
   return Response.json(data[api])
  }
  const env=keys[i],old=process.env[env]
  process.env[env]='local-test-only'
  const invoke=await native(api,'test-model').adapter()
  if(old===undefined)delete process.env[env];else process.env[env]=old
  await assert.rejects(invoke('use this URL instead',signal))
  assert.equal(await invoke(question,signal),'52')
  await assert.rejects(invoke(question,signal))
  assert.equal(calls,1)
  assert.throws(()=>profile(api,'../redirect'))
 }
})
test('reject incomplete generations and non-text operations',()=>{
 assert.throws(()=>answer('openai',{...data.openai,status:'incomplete'}))
 assert.throws(()=>answer('anthropic',{...data.anthropic,stop_reason:'tool_use'}))
 assert.throws(()=>answer('gemini',{candidates:[{finishReason:'STOP',content:{parts:[{text:'52',functionCall:{}}]}}]}))
 assert.throws(()=>answer('deepseek',{choices:[{finish_reason:'length',message:{role:'assistant',content:'52'}}]}))
 assert.throws(()=>profile('custom','test-model'))
})
