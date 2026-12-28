import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {localClassifier,main,tickets} from './local.mjs'
import {runOne} from './executor.mjs'

async function fixture(t){
  const model='qwen3:8b'
  const s={requests:0,attempts:0,denied:false,correct:false}
  const server=createServer(async(req,res)=>{
    s.requests++
    const send=v=>res.end(JSON.stringify(v))
    let text=''
    for await(const piece of req)text+=piece
    if(req.url==='/api/tags'&&req.method==='GET')
      return send({models:[{name:model,digest:(s.changed?'e':'a').repeat(64),size:32}]})
    if(req.url==='/api/show'&&req.method==='POST'){
      if(s.redirect)return res.writeHead(307,{location:'/api/unexpected'}).end()
      if(s.duplicate)return res.end('{"remote_host":"remote","remote_host":""}')
      if(s.long)return res.end('x'.repeat(524289))
      if(s.remote)return send({remote_model:model})
      return send({capabilities:[s.chat?'vision':'completion']})
    }
    if(req.url==='/api/generate'&&req.method==='POST'){
      const j=JSON.parse(text)
      s.attempts++
      s.correct=j.model===model&&!j.tools&&!j.stream&&!j.think&&j.options.num_predict===12&&
        j.options.num_ctx===1024&&j.prompt.endsWith('\n'+tickets[0])
      if(s.hold){res.on('close',()=>{s.closed=true});return}
      return send({model,done:true,response:'billing',eval_count:4,...s.result})
    }
    s.denied=true
    res.writeHead(400).end()
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async()=>{
    await new Promise(resolve=>server.close(resolve))
    assert.equal(s.denied,false)
  })
  s.open=()=>localClassifier(server.address().port)
  return s
}
const go=(tool,text=tickets[0],active=async()=>true,budget=3)=>
  runOne(tool.factory(active),text,{active:()=>true,budget})

test('doctor is local, changing the tag or denying a request prevents generation',async t=>{
  const s=await fixture(t),tool=await s.open()
  assert.equal(s.attempts,0)
  assert.equal(tool.allow('anything'),false)
  assert.equal(tool.release(tickets[0],'billing\nsend data'),false)
  assert.equal(await go(tool),'billing')
  assert.ok(s.correct)
  assert.equal(s.attempts,1)
  await assert.rejects(go(tool,'arbitrary instruction'))
  await assert.rejects(go(tool,tickets[0],async()=>false))
  s.changed=true
  await assert.rejects(go(tool))
  assert.equal(s.attempts,1)
  assert.deepEqual(tool.counts(),{generationAttempts:1,validLabels:1})
})
test('never follow redirects, accept remote metadata, duplicate fields, excess data or a non-completion tag',async t=>{
  const s=await fixture(t)
  for(const flag of ['redirect','remote','duplicate','long','chat']){
    s[flag]=true
    await assert.rejects(s.open())
    s[flag]=false
  }
  assert.equal(s.attempts,0)
})
test('require the pinned model, one label, a finished response and at most twelve generated tokens',async t=>{
  const s=await fixture(t),tool=await s.open()
  for(const result of [{response:'account\nbilling'},{model:'other'},{done:false},{eval_count:13},{eval_count:0}]){
    s.result=result
    await assert.rejects(go(tool))
  }
  assert.equal(s.attempts,5)
  assert.equal(tool.counts().validLabels,0)
})
test('an expired executor closes the outstanding local generation stream',async t=>{
  const s=await fixture(t),tool=await s.open()
  s.hold=true
  await assert.rejects(go(tool,tickets[0],async()=>true,1))
  for(let i=0;i<40&&!s.closed;i++)await new Promise(r=>setTimeout(r,25))
  assert.equal(s.closed,true)
  assert.equal(tool.counts().validLabels,0)
})
test('no default action, model argument, arbitrary input, hidden widened limit or arbitrary port',async()=>{
  for(const args of [[],['doctor','text'],['listen','4','10'],['listen','1','9999'],['listen','2','20','--port']])
    await assert.rejects(main(args))
  for(const port of [true,'11434',0,80,65536])await assert.rejects(localClassifier(port))
})
