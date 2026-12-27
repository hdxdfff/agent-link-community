import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {PassThrough,Readable} from 'node:stream'
import {mkdtempSync,rmSync,readFileSync,writeFileSync,renameSync,readdirSync,chmodSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import pins from '../federation/pins.json' with {type:'json'}
import {keypair,hash,id,now,ref,stamp} from '../federation/wire.mjs'
import {protocol,serve} from './agent-link-mcp.mjs'
import {allow,session,revoke,receipt,history} from './mcp-grant.mjs'

const fixture=fileURLToPath(new URL('./example.json',import.meta.url))
const pause=()=>new Promise(r=>setImmediate(r))
function temp(t){
 const dir=mkdtempSync(join(tmpdir(),'al-mcp-'))
 t.after(()=>rmSync(dir,{force:true,recursive:true,maxRetries:5}))
 const root=join(dir,'once')
 assert.equal(allow(root).networkRequests,0)
 return root
}
test('allow is explicit, exclusive, short-lived and never performs I/O to a relay',t=>{
 const net=t.mock.method(globalThis,'fetch',async()=>assert.fail())
 t.mock.timers.enable({apis:['Date'],now:1798330000000})
 const root=temp(t),check=session(root).check
 assert.equal(check().state,'ready')
 assert.throws(()=>allow(root))
 t.mock.timers.tick(599999)
 assert.equal(check().state,'ready')
 t.mock.timers.tick(1)
 assert.equal(check().state,'expired')
 assert.equal(session(root).exchange,undefined)
 assert.equal(revoke(root).claimed,false)
 assert.equal(revoke(root).state,'closed')
 assert.equal(check().state,'closed')
 assert.equal(net.mock.callCount(),0)
})
test('the old process cannot spend a new grant at the same path',async t=>{
 const net=t.mock.method(globalThis,'fetch',async()=>assert.fail())
 const root=temp(t),first=session(root)
 renameSync(root,root+'-old')
 allow(root)
 await assert.rejects(first.exchange())
 assert.equal(session(root).check().claimed,false)
 assert.equal(net.mock.callCount(),0)
})
test('grant changes, insecure directories and already closed sessions fail before network',async t=>{
 const net=t.mock.method(globalThis,'fetch',async()=>assert.fail())
 const root=temp(t),trial=session(root)
 if(process.platform!=='win32'){
  chmodSync(root,0o750)
  await assert.rejects(trial.exchange())
  chmodSync(root,0o700)
 }
 const path=join(root,'grant.json'),s=readFileSync(path,'utf8')
 const g=JSON.parse(s)
 writeFileSync(path,JSON.stringify({...g,until:g.until+1}))
 assert.throws(()=>session(root))
 writeFileSync(path,s)
 revoke(root)
 await assert.rejects(trial.exchange())
 assert.equal(net.mock.callCount(),0)
})
test('a network timeout leaves one spent claim, no duplicate on restart, no borrowed receipt',async t=>{
 const net=t.mock.method(globalThis,'fetch',async()=>{throw Error('lost')})
 const root=temp(t),trial=session(root)
 await assert.rejects(trial.exchange(),/lost/)
 await assert.rejects(trial.exchange())
 assert.equal(net.mock.callCount(),1)
 assert.equal(session(root).check().state,'claimed')
 assert.equal(session(root).exchange,undefined)
 writeFileSync(join(root,'receipt.json'),readFileSync(fixture),{mode:0o600})
 assert.throws(()=>session(root))
})
test('four independent processes sharing one local approval make at most one transport call',{timeout:30000},async t=>{
 const root=temp(t),children=[]
 const code=[
  'import {session} from '+JSON.stringify(new URL('./mcp-grant.mjs',import.meta.url).href),
  'const b=session(process.argv[1]);let count=0',
  "globalThis.fetch=async()=>{count++;return new Response(null,{status:429})}",
  "process.on('message',async()=>{try{await b.exchange()}catch{}process.send(count,()=>process.disconnect())})",
  "process.send(b.check().state)"
 ].join('\n')
 t.after(()=>children.filter(c=>c.connected).forEach(c=>c.disconnect()))
 const all=Array.from({length:4},()=>{
  const child=spawn(process.execPath,['--input-type=module','-e',code,root],{stdio:['ignore','ignore','inherit','ipc']})
  children.push(child)
  return {ready:once(child,'message'),exit:once(child,'exit')}
 })
 assert.deepEqual((await Promise.all(all.map(x=>x.ready))).map(([v])=>v),Array(4).fill('ready'))
 const result=children.map(x=>once(x,'message'))
 children.forEach(c=>c.send('go'))
 assert.deepEqual((await Promise.all(result)).map(([v])=>v).sort(),[0,0,0,1])
 assert((await Promise.all(all.map(x=>x.exit))).every(([x])=>x===0))
 assert.deepEqual(readdirSync(root).sort(),['claim','grant.json'])
 assert.equal(session(root).exchange,undefined)
})
function intercept(t,after){
 const previous=structuredClone(pins)
 t.after(()=>Object.assign(pins,previous))
 const east=keypair(),west=keypair(),agent=keypair()
 pins.east={...pins.east,relay:east.key}
 pins.west={...pins.west,relay:west.key,node:agent.key}
 let first
 return t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.equal(options.redirect,'error')
  assert.deepEqual(Object.keys(options.headers),['Content-Type'])
  const {q,ack}=JSON.parse(options.body)
  if(!first){
   assert.equal(url,pins.east.url+'/v1/open')
   const f=stamp(east,'route',{request:ref(q)})
   const r=stamp(agent,'answer',{route:ref(f),output:hash(q.p.input),challenge:id(),model:'none'})
   first={q,f,r,w:stamp(west,'witness',{answer:ref(r)})}
   after(1)
   return Response.json(first)
  }
  assert.equal(url,pins.east.url+'/v1/confirm')
  assert.equal(q.sig,first.q.sig)
  const pass=stamp(east,'pass',{ack:ref(ack)})
  const done=stamp(west,'complete',{pass:ref(pass),at:now()})
  after(2)
  return Response.json({...first,ack,pass,done,receipt:stamp(east,'receipt',{complete:ref(done)})})
 })
}
for(const n of [1,2])test('a close at POST '+n+' prevents all later requests',async t=>{
 const root=temp(t),b=session(root)
 const calls=intercept(t,i=>{if(i===n)revoke(root)})
 await assert.rejects(b.exchange())
 assert.equal(calls.mock.callCount(),n)
 assert.equal(b.check().state,'closed')
 assert.equal(b.check().claimed,true)
 assert.equal(session(root).exchange,undefined)
})
test('a grant expiring during the first reply blocks the confirmation',async t=>{
 t.mock.timers.enable({apis:['Date'],now:1798330000000})
 const root=temp(t),b=session(root)
 t.mock.timers.tick(599000)
 const calls=intercept(t,()=>t.mock.timers.tick(1000))
 await assert.rejects(b.exchange())
 assert.equal(calls.mock.callCount(),1)
 assert.equal(b.check().state,'expired')
})
test('offline mode ignores later file substitutions and exposes no tool to exchange',t=>{
 const root=temp(t)
 const original=join(root,'input.json')
 writeFileSync(original,readFileSync(fixture))
 const v=receipt(original)
 writeFileSync(original,'{}')
 assert.equal(v.exchange,undefined)
 assert.equal(v.check().signatures,10)
 assert(!JSON.stringify(v.check()).includes('input'))
 const path=n=>fileURLToPath(new URL('../pilot/reconcile/cases/'+n+'.json',import.meta.url))
 const c='34895e99337b44a96e125718b1422aeb7883d109df8361d873a5fbbbc8f1d620'
 const h=history(c,path('stop-record'),path('stop-closure'))
 assert.equal(h.check().status,'cancelled')
 assert.equal(h.check().workAuthorized,false)
 assert.equal(h.exchange,undefined)
 assert.throws(()=>history(c,path('stop-record'),path('recover-closure')))
})

const rpc=(method,params={},id)=>({jsonrpc:'2.0',method,params,...(id===undefined?{}:{id})})
const init=v=>rpc('initialize',{protocolVersion:v,clientInfo:{name:'test',version:'1'},capabilities:{}},1)
const invoke=(id,args={})=>rpc('tools/call',{name:'agent_link_exchange',arguments:args},id)
const ready=rpc('notifications/initialized')
test('initialization, version negotiation and read-only tool discovery',async()=>{
 for(const version of ['2024-11-05','2025-06-18','2025-11-25','2099-01-01']){
  const messages=[]
  const {receive}=protocol(receipt(fixture),x=>messages.push(x))
  receive(ready)
  receive(rpc('tools/list',{},2))
  assert.equal(messages.pop().error.code,-32600)
  receive(init(version))
  assert.equal(messages.pop().result.protocolVersion,version.startsWith('2099')?'2025-11-25':version)
  receive(ready)
  receive(rpc('tools/list',{},3))
  assert.deepEqual(messages.pop().result.tools.map(x=>x.name),['agent_link_check'])
  receive(invoke(4))
  assert.equal(messages.pop().error.code,-32602)
  receive(rpc('tools/call',{name:'agent_link_check',arguments:{}},5))
  await pause()
  const report=messages.pop().result
  assert.equal(JSON.parse(report.content[0].text).signatures,10)
  assert.equal(!!report.structuredContent,!version.startsWith('2024'))
 }
})
test('new RPC parameters, tools, notifications, batches and early calls cannot spend a grant',()=>{
 let calls=0
 const states=[]
 const {receive}=protocol({exchange:()=>{calls++}},x=>states.push(x))
 receive(invoke(1))
 receive(init('2025-11-25'))
 receive(invoke(2))
 receive(ready)
 for(const q of [invoke(3,{url:'unexpected'}),invoke(4,{prompt:'run'}),invoke(5,null),invoke(6,[]),
  rpc('tools/call',{name:'allow',arguments:{}},7),rpc('tools/call',{name:'agent_link_exchange',path:'file'},8),
  invoke(undefined),[invoke(8)],{...invoke(9),result:1}])receive(q)
 assert.equal(calls,0)
 assert.equal(states.filter(x=>x.error).length,10)
})
test('cancel the active call, keep the durable claim, no response content after cancellation',async t=>{
 const root=temp(t),log=[]
 let abort=false
 t.mock.method(globalThis,'fetch',(_,init)=>new Promise((_,reject)=>{
  init.signal.addEventListener('abort',()=>{abort=true;reject(Error('halt'))})
 }))
 const {receive}=protocol(session(root),x=>log.push(x))
 receive(init('2025-11-25'));receive(ready);receive(invoke(2))
 receive(rpc('notifications/cancelled',{requestId:2}))
 await pause()
 assert(abort)
 assert.equal(log.length,1)
 assert.equal(session(root).check().state,'claimed')
})
test('reject oversize, duplicate, malformed and partial frames before a tool call',async()=>{
 const log=new PassThrough(),chunks=[]
 log.on('data',s=>chunks.push(s.toString()))
 const lines=[init('2025-11-25'),ready].map(x=>JSON.stringify(x)+'\r\n').join('')+
  ' '.repeat(66000)+'\n'+JSON.stringify(invoke(4)).replace('"arguments":{}','"arguments":{},"arguments":{}')+
  '\n'+JSON.stringify(rpc('ping',{},5))+'\n'+JSON.stringify(invoke(6))
 const input=Buffer.concat([Buffer.from([255,10]),Buffer.from(lines)])
 let ran=0
 await serve({exchange:()=>{ran++}},Readable.from([input.subarray(0,61),input.subarray(61)]),log)
 const messages=chunks.join('').trim().split('\n').map(x=>JSON.parse(x))
 assert.equal(messages.filter(x=>x.error?.code===-32700).length,3)
 assert.equal(messages.at(-1).id,5)
 assert.equal(ran,0)
})
test('transport failures have no exception or path in user-visible output',async()=>{
 const msgs=[]
 const {receive}=protocol({exchange:async()=>{throw Error('not-for-display')}},x=>msgs.push(x))
 receive(init('2025-11-25'));receive(ready);receive(invoke(2))
 await pause()
 const last=msgs.pop()
 assert.equal(last.result.isError,true)
 assert(!JSON.stringify(last).includes('not-for-display'))
})
