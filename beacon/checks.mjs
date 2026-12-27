// Uses the official SDK against an in-memory service. No live traffic.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {beaconFetch, main, run} from './sdk_trial.mjs'

const base = 'https://agent-link-connect.agentlink-lab.workers.dev'
const cardURL = base + '/.well-known/agent-card.json'
const rpcURL = base + '/a2a'
const headers = {'A2A-Version':'1.0'}
const reply = (o, status=200, type='application/json') => new Response(
  typeof o === 'string' ? o : JSON.stringify(o),{status,headers:{'content-type':type}})
function valid() {
  return {name:'Beacon',version:'1.0',description:'Checksum',capabilities:{streaming:true},
    supportedInterfaces:[{url:rpcURL,protocolBinding:'JSONRPC',protocolVersion:'1.0'}]}
}
const fixture = new URL('sample-trial.ndjson',import.meta.url)
const sample = readFileSync(fixture)

test('live flag and fresh output path required before network',async t=>{
  let count = 0
  t.mock.method(globalThis,'fetch',async()=>{count++;throw Error('unexpected fetch')})
  for (const args of [[],['--live','--save'],['--live','--save',fileURLToPath(fixture)],
    ['--save','new'],['--live','--save','-'],['--live','--url','https://example.invalid']]) {
    await assert.rejects(main(args))
  }
  assert.equal(count,0)
  assert.deepEqual(readFileSync(fixture),sample)
})
for (const [label,change] of Object.entries({
  redirect:card=>card.supportedInterfaces[0].url='https://unlisted.invalid/a2a',
  binding:card=>card.supportedInterfaces[0].protocolBinding='HTTP+JSON',
  tenant:card=>card.supportedInterfaces[0].tenant='other',
  version:card=>card.supportedInterfaces[0].protocolVersion='0.3',
  ambiguous:card=>card.supportedInterfaces.push({...card.supportedInterfaces[0]}),
  streaming:card=>card.capabilities.streaming=false
})) test('no public text sent after invalid discovery: '+label,async()=>{
  let calls=0
  await assert.rejects(run(async(url,init)=>{
    calls++
    assert.equal(String(url),cardURL)
    assert.equal(init.redirect,'error')
    assert.equal(init.credentials,'omit')
    const card=valid()
    change(card)
    return reply(card)
  }))
  assert.equal(calls,1)
})
test('refuse credentials, other paths, out-of-order calls and wrong versions before fetch',async()=>{
  let calls=0
  const send=beaconFetch(async()=>{calls++;return reply(valid())})
  for (const [path,init] of [[rpcURL,{method:'POST',headers}],[cardURL+'?a=1',{headers}],[cardURL,{}],
    [cardURL,{headers:{...headers,Authorization:'blocked'}}],[cardURL,{headers:{...headers,Cookie:'blocked'}}]]) {
    await assert.rejects(send(path,init))
  }
  await send(cardURL,{headers})
  for(const method of ['SendStreamingMessage','ListTasks','SendMessageOther']) {
    await assert.rejects(send(rpcURL,{headers,method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method})}))
  }
  assert.equal(calls,1)
})
test('oversized responses, incorrect media and redirects fail',async()=>{
  for (const r of [reply('x'.repeat(65537)),reply('{}',302),reply('{}',200,'text/html')]) {
    const send=beaconFetch(async()=>r)
    await assert.rejects(async()=>{const res=await send(cardURL,{headers});await res.text()})
  }
})
test('SDK path rejects an unrelated outer JSON-RPC id before emitting a record',async()=>{
  const history=[]
  await assert.rejects(run(async(url,init)=>{
    if(String(url)===cardURL)return reply(valid())
    return reply({jsonrpc:'2.0',id:JSON.parse(init.body).id+10,result:{}})
  },value=>history.push(value)),/does not match|ID mismatch/i)
  assert.deepEqual(history,[])
})
test('no receipt for a Task or for a different context, incorrect role or input',async()=>{
  const [archived] = sample.toString().split('\n')
  for(const mismatch of ['task','context','role','input','parts']) {
    const history=[]
    let n=0
    await assert.rejects(run(async(url,init)=>{
      n++
      if(String(url)===cardURL)return reply(valid())
      const {id,params}=JSON.parse(init.body)
      const message={messageId:'a',contextId:params.message.contextId,role:'ROLE_AGENT',
        parts:[{text:JSON.stringify(JSON.parse(archived).receipt)}]}
      if(mismatch==='context')message.contextId='other'
      if(mismatch==='role')message.role='ROLE_USER'
      if(mismatch==='parts')message.parts.push({...message.parts[0]})
      const result=mismatch==='task'?{task:{id:'bad'}}:{message}
      return reply({jsonrpc:'2.0',id,result})
    },v=>history.push(v)))
    assert.equal(n,2)
    assert.deepEqual(history,[])
  }
})
test('stream requests require the event-stream media type',async()=>{
  const send=beaconFetch(async(url,init)=>{
    if(String(url)===cardURL)return reply(valid())
    const req=JSON.parse(init.body)
    const response={jsonrpc:'2.0',id:req.id, result:{}}
    if(req.method==='SendStreamingMessage')return reply('data: '+JSON.stringify(response)+'\n\n',200,'application/json')
    return reply(response)
  })
  await send(cardURL,{headers})
  const request=method=>send(rpcURL,{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:1,method})})
  await request('SendMessage')
  await assert.rejects(request('SendStreamingMessage'))
})
test('split SSE frames complete once, duplicate or partial events never pass',async()=>{
  const good = 'data: {"jsonrpc":"2.0","id":2,"result":{}}\r\n\r\n'
  for(const data of [good,good+good,good.slice(0,-3),good.replace('"id":2','"id":3'),
    good.replace('"id":2','"id":3,"id":2')]) {
    const send=beaconFetch(async(url,init)=>{
      if(String(url)===cardURL)return reply(valid())
      if(JSON.parse(init.body).method==='SendMessage')return reply({jsonrpc:'2.0',id:1,result:{}})
      return new Response(new ReadableStream({start(controller){
        for(const byte of Buffer.from(data))controller.enqueue(Uint8Array.of(byte))
        controller.close()
      }}),{headers:{'content-type':'text/event-stream'}})
    })
    await (await send(cardURL,{headers})).json()
    const request=(method,id)=>send(rpcURL,{headers,method:'POST',body:JSON.stringify({jsonrpc:'2.0',id,method})})
    await (await request('SendMessage',1)).json()
    const response=await request('SendStreamingMessage',2)
    if (data===good) assert.equal(await response.text(),data)
    else await assert.rejects(response.text())
  }
})
