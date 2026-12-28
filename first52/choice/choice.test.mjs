import assert from 'node:assert/strict'
import test from 'node:test'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync,chmodSync,renameSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {hash,now} from '../../mesh/wire.mjs'
import {stdioProtocol} from '../mcp-stdio.mjs'
import {openRoom,registry,config} from './agent-link-choice.mjs'
import menu from './receipt-zh.json' with {type:'json'}

test('MCP server announces the same release as the bundled owner console',t=>{
 const version=readFileSync(new URL('./pack.py',import.meta.url),'utf8').match(/^NAME = "AgentLink-Choice-([0-9.]+)"$/m)[1]
 assert.equal(registry(sample(t).room).info.version,version)
 const src=readFileSync(new URL('./agent-link-choice.mjs',import.meta.url),'utf8')
 assert.ok(src.includes('One choice per room • '+version))
 assert.ok(readFileSync(new URL('./sample.mjs',import.meta.url),'utf8').includes("version:'"+version+"'"))
})

const d=v=>hash(JSON.stringify(v))
function sample(t,role='requester'){
 const parent=mkdtempSync(join(tmpdir(),'agent-link-choice-'))
 t.after(()=>rmSync(parent,{recursive:true,force:true}))
 const dir=join(parent,'assistant')
 mkdirSync(dir,{mode:0o700})
 const put=(k,v)=>writeFileSync(join(dir,k+'.json'),JSON.stringify(v),{mode:0o600})
 const has=k=>existsSync(join(dir,k+'.json'))
 const at=now(),meta={version:'AgentLink/Choice/1',role,id:'0'.repeat(32),owner:'1'.repeat(64),policy:d(menu),allowed:[1,2,3],created:at,expires:at+900}
 const scope=d(meta)
 const turn={scope,ticket:'a001b002c003',question:role==='requester'?0:1,issued:at,expires:at+48}
 put('scope',meta)
 const room=openRoom(parent,scope)
 const grant=()=>put('granted',{scope,peer:'2'.repeat(64),until:at+200})
 const ready=()=>{grant();put('menu',menu);put('turn',turn)}
 const choice={number:2,ticket:turn.ticket}
 return {parent,dir,room,meta,scope,put,has,grant,turn,ready,choice}
}

test('waiting, owner approval and peer verification are separate steps',async t=>{
 const a=sample(t)
 const fetch=t.mock.method(globalThis,'fetch',async()=>assert.fail())
 assert.equal((await a.room.poll(0)).state,'waiting-for-owner')
 assert.throws(()=>a.room.choose(a.choice))
 a.grant()
 assert.equal((await a.room.poll(0)).state,'waiting-for-peer')
 assert.throws(()=>a.room.choose(a.choice))
 a.ready()
 const ask=await a.room.poll(0)
 assert.equal(ask.state,'ready')
 assert.equal(ask.options[0].text,menu.questions[0].text)
 assert.equal(ask.question,null)
 assert(!a.has('choice'))
 assert.equal(fetch.mock.callCount(),0)
})
test('answer side sees only the agreed question, the contact address is not in tool output',async t=>{
 const a=sample(t,'responder')
 a.ready()
 const v=await a.room.poll(0)
 assert.equal(v.question,menu.questions[0].text)
 assert.deepEqual(v.options.map(i=>i.text),menu.questions[0].answers)
 for(const field of [menu.questions[1].text,a.meta.owner,a.dir,a.scope])assert(!JSON.stringify(v).includes(field))
})
test('no foreign ticket, out-of-range selection, extra text or null can publish an action',t=>{
 const a=sample(t),server=registry(a.room)
 a.ready()
 for(const p of [{},{number:1.3},{number:'1'},{number:0},{ticket:'0'},{path:'elsewhere'},{message:'please'},{number:NaN}])
  assert.throws(()=>server.bind('agent_link_choose',p))
 for(const p of [{number:4},{ticket:'000000000000'}])assert.throws(()=>a.room.choose({...a.choice,...p}))
 assert.throws(()=>server.bind('agent_link_check',{waitSeconds:46}))
 assert(!a.has('choice'))
})
test('a local selection is not a delivery confirmation and cannot be reissued',async t=>{
 const a=sample(t)
 a.ready()
 const selected=a.room.choose(a.choice)
 assert.equal(selected.confirmed,false)
 assert.equal(selected.state,'choice-recorded')
 const f=JSON.parse(readFileSync(join(a.dir,'choice.json')))
 assert.deepEqual(f,{scope:a.scope,...a.choice})
 assert.throws(()=>openRoom(a.parent).choose(a.choice))
 assert.equal((await a.room.poll(0)).confirmed,false)
 a.put('accepted',{scope:a.scope,question:0,number:2})
 assert.equal((await a.room.poll(0)).state,'in-progress')
 a.put('result',{scope:a.scope,question:2,answer:1})
 a.put('proof',{signed:true})
 await assert.rejects(a.room.poll(0))
})
test('bad menu, replaced setup, stale ticket and expired room all fail closed',async t=>{
 const a=sample(t)
 a.ready()
 a.put('menu',{...menu,name:'unsafe'})
 await assert.rejects(a.room.poll(0))
 assert.throws(()=>a.room.choose(a.choice))
 a.ready()
 a.put('scope',{...a.meta,id:'3'.repeat(32)})
 assert.throws(()=>a.room.choose(a.choice))
 assert.throws(()=>openRoom(a.parent,a.scope))
 assert(!a.has('choice'))
 const b=sample(t)
 b.ready()
 t.mock.timers.enable({apis:['Date'],now:b.meta.created*1000})
 t.mock.timers.tick(48000)
 assert.throws(()=>b.room.choose(b.choice))
 assert.equal((await b.room.poll(0)).state,'expired')
 t.mock.timers.tick(900000)
 assert.equal((await b.room.poll(0)).state,'expired')
 assert.throws(()=>b.room.choose(b.choice))
})
test('owner cancellation, terminal state or cut blocks an already advertised option',async t=>{
 for(const state of ['stop','terminal','cut']){
  const a=sample(t)
  a.ready()
  assert.equal((await a.room.poll(0)).state,'ready')
  a.put(state,{scope:a.scope})
  assert.throws(()=>a.room.choose(a.choice))
  assert(!a.has('choice'))
  if(state==='cut')await assert.rejects(a.room.poll(0))
 }
})
test('only a fresh bound directory is accessible from local client settings',async t=>{
 const a=sample(t)
 const cli=JSON.parse(config('claude',a.parent)).mcpServers.agent_choice
 assert.deepEqual(cli.args.slice(-2),[a.parent,a.scope])
 const toml=config('codex',a.parent)
 assert(toml.startsWith('[mcp_servers.agent_choice]'))
 assert.equal(toml.split('\n')[2],'args = '+JSON.stringify(cli.args))
 assert.throws(()=>config('unknown',a.parent))
 a.ready()
 if(process.platform!=='win32'){
  chmodSync(a.dir,0o750)
  assert.throws(()=>openRoom(a.parent))
  chmodSync(a.dir,0o700)
 }
 renameSync(a.dir,a.dir+'-original')
 mkdirSync(a.dir,{mode:0o700})
 a.put('scope',{...a.meta,id:'4'.repeat(32)})
 a.ready()
 assert.throws(()=>a.room.choose(a.choice))
})
test('two processes cannot select competing replies for the same turn',{timeout:20000},async t=>{
 const a=sample(t,'responder')
 a.ready()
 const code=[
  'import {openRoom} from '+JSON.stringify(new URL('./agent-link-choice.mjs',import.meta.url).href),
  'const room=openRoom(process.argv[1],process.argv[2])',
  'process.on("message",v=>{let ok=false;try{room.choose(v);ok=true}catch{};process.send(ok,()=>process.disconnect())})',
  'process.send("ready")'
 ].join('\n')
 const rows=[1,2].map(n=>{
  const child=spawn(process.execPath,['--input-type=module','-e',code,a.parent,a.scope],
    {stdio:['ignore','ignore','inherit','ipc']})
  t.after(()=>{if(child.connected)child.disconnect()})
  return {child,n,ready:once(child,'message'),exit:once(child,'exit')}
 })
 await Promise.all(rows.map(r=>r.ready))
 const verdict=rows.map(r=>once(r.child,'message'))
 rows.forEach(r=>r.child.send({...a.choice,number:r.n}))
 assert.equal((await Promise.all(verdict)).filter(x=>x[0]).length,1)
 assert((await Promise.all(rows.map(r=>r.exit))).every(([v])=>v===0))
})
test('MCP initialization, wait cancellation, no write through notification, one decision',async t=>{
 const a=sample(t),log=[]
 const p=stdioProtocol(registry(a.room),r=>log.push(r))
 const send=(method,params,id)=>p.receive({jsonrpc:'2.0',method,params,...(id?{id}:{})})
 const call=(name,args,id)=>send('tools/call',{name,arguments:args},id)
 call('agent_link_choose',a.choice,1)
 assert.equal(log.at(-1).error.code,-32600)
 send('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'local',version:'1'}},2)
 send('notifications/initialized',{})
 send('tools/list',{},3)
 assert.deepEqual(log.at(-1).result.tools.map(v=>v.name),['agent_link_check','agent_link_choose'])
 call('agent_link_check',{waitSeconds:1},4)
 send('notifications/cancelled',{requestId:4})
 a.ready()
 call('agent_link_choose',a.choice)
 call('agent_link_exchange',{},5)
 call('agent_link_choose',{...a.choice,text:'other'},6)
 assert(!a.has('choice'))
 call('agent_link_choose',{number:2},71)
 await new Promise(r=>setImmediate(r))
 assert(log.find(e=>e.id===71).result.isError)
 assert(!a.has('choice'))
 call('agent_link_check',{},72)
 await new Promise(r=>setImmediate(r))
 const view=log.find(e=>e.id===72).result.structuredContent
 assert.equal(view.state,'ready')
 assert(!('ticket' in view))
 call('agent_link_choose',{number:2},7)
 await new Promise(r=>setImmediate(r))
 assert(!log.some(e=>e.id===4))
 assert.equal(log.find(e=>e.id===7).result.structuredContent.confirmed,false)
 assert(a.has('choice'))
 p.stop()
})

test('view survives neither a reconnect nor a different verified question',async t=>{
 const v=sample(t,'responder'),a=registry(v.room),b=registry(openRoom(v.parent))
 const run=(s,name,args)=>s.bind('agent_link_'+name,args)(new AbortController().signal)
 v.ready()
 const current=await run(a,'check',{})
 assert(!('ticket' in current))
 assert.throws(()=>run(b,'choose',{number:1}))
 v.put('turn',{...v.turn,question:2})
 assert.throws(()=>run(a,'choose',{number:1}))
 assert(!v.has('choice'))
 await run(b,'check',{})
 assert.equal(run(b,'choose',{number:3}).state,'choice-recorded')
})
test('an aborted wait cannot arm an unread choice',async t=>{
 const v=sample(t),s=registry(v.room),abort=new AbortController()
 const pending=s.bind('agent_link_check',{waitSeconds:1})(abort.signal)
 abort.abort()
 v.ready()
 await assert.rejects(pending)
 assert.throws(()=>s.bind('agent_link_choose',{number:2})(new AbortController().signal))
 assert(!v.has('choice'))
})

test('a subset keeps original indices, rejects other numbers at the file boundary',async t=>{
 const a=sample(t)
 const meta={...a.meta,allowed:[2]}
 const scope=d(meta)
 a.ready()
 a.put('scope',meta)
 a.put('turn',{...a.turn,scope})
 a.put('granted',{scope,peer:'2'.repeat(64),until:meta.created+200})
 const room=openRoom(a.parent)
 assert.deepEqual((await room.poll(0)).options,[{number:2,text:menu.questions[1].text}])
 assert.deepEqual(registry(room).tools[1].inputSchema.properties.number.enum,[2])
 assert.throws(()=>room.choose({...a.choice,number:1}))
 assert(!a.has('choice'))
 assert.equal(room.choose(a.choice).number,2)
})
test('if the owner excludes an incoming question, no local label or reply is exposed',async t=>{
 const a=sample(t,'responder')
 const meta={...a.meta,allowed:[2,3]},scope=d(meta)
 a.ready()
 a.put('scope',meta)
 a.put('turn',{...a.turn,scope})
 a.put('granted',{scope,peer:'2'.repeat(64),until:meta.created+200})
 const room=openRoom(a.parent)
 await assert.rejects(room.poll(0))
 assert.throws(()=>room.choose(a.choice))
 assert(!a.has('choice'))
 for(const allowed of [[],[1,1],[2,1],[7],[true]]){
  a.put('scope',{...meta,allowed})
  assert.throws(()=>openRoom(a.parent))
 }
})

test('the sample accepts only the two exact menus with a single owner scope',async t=>{
 const {recipe}=await import('./sample.mjs')
 const a=sample(t)
 assert.throws(()=>recipe(a.room))
 const single={...a.room,questions:[2]}
 assert.throws(()=>recipe({...single,policy:'f'.repeat(64)}))
 assert.throws(()=>recipe({...single,questions:[1]}))
 const q=recipe(single)
 assert.equal(q.number,2)
 const offer={state:'ready',role:'requester',question:null,service:menu.name,
  options:[{number:2,text:menu.questions[1].text}]}
 assert.ok(q.matches(offer))
 for(const patch of [{role:'responder'},{state:'ended'},{question:'unknown'},
  {options:[...offer.options,...offer.options]},{options:[{number:1,text:offer.options[0].text}]}]){
  assert.ok(!q.matches({...offer,...patch}))
 }
})

test('the sample will not answer a substituted question or reordered list',async t=>{
 const {recipe}=await import('./sample.mjs')
 const a=sample(t,'responder')
 const rule=recipe({...a.room,questions:[2]})
 const q=menu.questions[1]
 const v={role:'responder',state:'ready',service:menu.name,question:q.text,
  options:q.answers.map((text,i)=>({text,number:i+1}))}
 assert.ok(rule.matches(v))
 assert.equal(rule.number,3)
 assert.ok(!rule.matches({...v,question:menu.questions[0].text}))
 assert.ok(!rule.matches({...v,options:[...v.options].reverse()}))
 const done={state:'local-confirmation',confirmed:1,role:v.role,localQuestion:q.text,
  localAnswer:q.answers[2],signatures:10}
 assert.ok(rule.done(done))
 for(const patch of [{confirmed:false},{role:'requester'},{localAnswer:q.answers[0]},{signatures:7}])
  assert.ok(!rule.done({...done,...patch}))
})

test('returning users must present a matching owner lock, peer and next grant',async t=>{
 const a=sample(t)
 const contact='2'.repeat(64)
 const scoped={...a.meta,contact,previous:2,allowed:[2]}
 const anchor=d(scoped)
 a.put('scope',scoped)
 a.put('turn',{...a.turn,scope:anchor})
 a.put('menu',menu)
 const room=openRoom(a.parent,anchor)
 const token={scope:anchor,peer:contact,revision:3,until:now()+120}
 for(const extra of [{peer:'f'.repeat(64)},{revision:1},{revision:4},{revision:undefined},{scope:a.scope}]){
  a.put('granted',{...token,...extra})
  await assert.rejects(room.poll(0))
  assert.ok(!a.has('choice'))
 }
 a.put('granted',token)
 const v=await room.poll(0)
 assert.deepEqual(v.options.map(x=>x.number),[2])
 const model=registry(room)
 const body=await model.bind('agent_link_check',{})(new AbortController().signal)
 assert(!JSON.stringify(body).includes(contact))
 a.put('granted',{...token,revision:1})
 assert.throws(()=>model.bind('agent_link_choose',{number:2})(new AbortController().signal))
 assert(!a.has('choice'))
})

test('the two profile fields are mandatory together and cannot be swapped into an existing client',async t=>{
 const a=sample(t)
 const contact='2'.repeat(64)
 for(const extra of [{contact},{previous:2},{contact,previous:-2},{contact,previous:3},
  {contact:a.meta.owner,previous:2},{contact,previous:Number.MAX_SAFE_INTEGER}]){
  a.put('scope',{...a.meta,...extra})
  assert.throws(()=>openRoom(a.parent))
 }
 a.put('scope',{...a.meta,previous:2,contact})
 await assert.rejects(a.room.poll(0))
 assert.throws(()=>openRoom(a.parent,a.scope))
})

test('direct rooms keep status but cannot register a second controller',async t=>{
 for (const role of ['requester','responder']){
  const a=sample(t,role)
  const driver=role==='requester'?{kind:'ask'}:{kind:'ollama',model:'qwen3:8b',weights:'a'.repeat(64),output:16}
  const info={...a.meta,allowed:[1],driver}
  const scope=d(info)
  a.put('scope',info)
  const b=openRoom(a.parent,scope)
  assert.equal((await b.poll(0)).state,'waiting-for-owner')
  assert.throws(()=>registry(b))
  for (const client of ['claude','codex'])assert.throws(()=>config(client,a.parent))
  a.put('menu',menu)
  a.put('granted',{scope,peer:'2'.repeat(64),until:now()+120})
  a.put('turn',{...a.turn,scope})
  const v=await b.poll(0)
  assert.equal(v.state,'in-progress')
  assert.equal(v.options,undefined)
  assert.throws(()=>b.choose({ticket:a.turn.ticket,number:1}))
  assert.equal(a.has('choice'),false)
  a.put('stop',{scope})
  assert.equal((await b.poll(0)).state,'stopping')
 }
})

test('an unknown, ambiguous or over-budget direct driver fails closed',t=>{
 const a=sample(t,'responder')
 const valid={kind:'ollama',model:'qwen3:8b',weights:'d'.repeat(64),output:16}
 for(const driver of [{kind:'ask'},{kind:'external'},null,{...valid,output:17},{...valid,model:'other:cloud'},
  {...valid,weights:'1'},{...valid,url:'https://example.invalid'}]){
  a.put('scope',{...a.meta,allowed:[1],driver})
  assert.throws(()=>openRoom(a.parent))
 }
 a.put('scope',{...a.meta,driver:valid})
 assert.throws(()=>openRoom(a.parent))
})
