import test from 'node:test'
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {mkdtempSync,writeFileSync,symlinkSync,rmSync} from 'node:fs'
import {main,protocol} from './agent-link-mcp.mjs'
import original from './example.json' with {type:'json'}
import directory from './directory-sample.json' with {type:'json'}

const offline=t=>{
 const folder=mkdtempSync(join(tmpdir(),'first-check-'))
 t.after(()=>rmSync(folder,{recursive:true,force:true,maxRetries:4}))
 t.mock.method(globalThis,'fetch',()=>assert.fail('offline binding contacted a server'))
 t.mock.timers.enable({apis:['Date'],now:(directory.seal.p.at+1000)*1000})
 const save=(name,value)=>{
  const path=join(folder,name)
  writeFileSync(path,typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value))
  return path
 }
 return {folder,save,web:save('first.json',original.input.proof),service:save('service.json',original),snapshot:save('directory.json',directory)}
}

test('a browser record alone cannot confirm a service, a grant or an inference',async t=>{
 const {web,service}=offline(t)
 const result=await main(['check','browser',web])
 assert.equal(result.verified,true)
 assert.equal(result.resultVerified,false)
 assert.equal(result.signatures,8)
 assert.equal(result.scope,'exchange')
 assert.equal(result.authorization,'none')
 assert.equal(result.historyOnly,true)
 assert.equal(result.inferenceChecked,false)
 const paired=await main(['check','browser',web,service])
 assert.deepEqual([paired.scope,paired.signatures,paired.resultVerified,paired.exchange],['paired',10,true,result.exchange])
 assert.equal(paired.historyOnly,true)
 assert.equal(paired.inferenceChecked,false)
 assert.equal(paired.authorization,'none')
 assert.doesNotMatch(JSON.stringify(paired),/delivered|retry|text|input|output|login|\.json/)
 assert.equal(globalThis.fetch.mock.callCount(),0)
})
test('owner-supplied files are bounded before verifying and a failed pair never falls back to one file',async t=>{
 const {folder,save,web,service}=offline(t)
 for(const bad of [null,{},Buffer.from([0xff]),'x'.repeat(65537),'{"q":null,'+JSON.stringify(original.input.proof).slice(1)]){
  const p=save('bad.json',bad)
  await assert.rejects(main(['check','browser',p]))
  await assert.rejects(main(['check','browser',web,p]))
 }
 await assert.rejects(main(['check','browser',folder]))
 await assert.rejects(main(['check','browser',service]))
 await assert.rejects(main(['check','browser',web,service,service]))
 await assert.rejects(main(['check','browser',web,join(folder,'missing')]))
 if(process.platform!=='win32'){
  const link=join(folder,'link.json')
  symlinkSync(web,link)
  await assert.rejects(main(['check','browser',link]))
 }
 const altered=structuredClone(original)
 altered.response.output='do not repeat this message'
 await assert.rejects(main(['check','browser',web,save('changed.json',altered)]))
 assert.equal(globalThis.fetch.mock.callCount(),0)
})
test('an authentic expired snapshot remains history only, with no public roster or live consent assertion',async t=>{
 const {snapshot,save,web}=offline(t)
 const info=await main(['check','directory',snapshot])
 assert.deepEqual([info.verified,info.scope,info.signatures,info.historyOnly,info.authorization],[true,'directory-snapshot',1,true,'none'])
 assert.deepEqual([info.listedAtObservation,info.reviewedAtObservation,info.submissionChecked,info.currentGrantChecked],[0,0,false,false])
 assert.ok(info.freshBefore<Math.floor(Date.now()/1000))
 assert.doesNotMatch(JSON.stringify(info),/login|key|rows|issue|\.json|workflow|revision|https:/)
 for(const mutate of [p=>p.seal.p.at++,p=>p.rows.push([]),p=>p.rows='bad',p=>p.extra=true]){
  const bad=structuredClone(directory)
  mutate(bad)
  await assert.rejects(main(['check','directory',save('bad.json',bad)]))
 }
 for(const bad of [[web],[snapshot,web],[snapshot,web,'@me'],[snapshot,web,'name','extra']]){
  await assert.rejects(main(['check','directory',...bad]))
 }
 assert.equal(globalThis.fetch.mock.callCount(),0)
})

test('stdio exposes only the frozen owner selection, even after file replacement',async t=>{
 const {web,service,snapshot}=offline(t)
 const {browserEvidence,directoryEvidence}=await import('./mcp-evidence.mjs')
 const checks=[browserEvidence(web),browserEvidence(web,service),directoryEvidence(snapshot)]
 for(const path of [web,service,snapshot])writeFileSync(path,'{"not":"a receipt"}')
 for(const binding of checks){
  const expected=binding.check()
  assert.ok(Object.isFrozen(expected))
  assert.throws(()=>{expected.authorization='allow'})
  assert.equal(binding.exchange,undefined)
  const messages=[]
  const {receive,stop}=protocol(binding,x=>messages.push(x))
  const send=(id,method,params)=>receive({jsonrpc:'2.0',...(id?{id}:{}),method,params})
  send(1,'initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'inspect',version:'1'}})
  assert.equal(messages.pop().result.serverInfo.version,'1.2.0')
  send(0,'notifications/initialized',{})
  send(2,'tools/list',{})
  const catalog=messages.pop().result.tools
  assert.deepEqual(catalog.map(x=>x.name),['agent_link_check'])
  assert.equal(catalog[0].annotations.readOnlyHint,true)
  assert.equal(catalog[0].annotations.openWorldHint,false)
  send(3,'tools/call',{name:'agent_link_exchange',arguments:{}})
  assert.equal(messages.pop().error.code,-32602)
  send(4,'tools/call',{name:'agent_link_check',arguments:{path:service}})
  assert.equal(messages.pop().error.code,-32602)
  send(5,'tools/call',{name:'agent_link_check',arguments:{}})
  await new Promise(resolve=>setImmediate(resolve))
  const value=messages.pop().result
  assert.deepEqual(value.structuredContent,expected)
  assert.deepEqual(JSON.parse(value.content[0].text),expected)
  stop()
 }
 assert.equal(globalThis.fetch.mock.callCount(),0)
})

test('configuration resolves both local filenames and binds the selected mode before serving',async t=>{
 const {web,service,snapshot}=offline(t)
 const output=t.mock.method(console,'log',()=>{})
 for(const client of ['claude','codex']){
  for(const files of [['browser',web,service],['directory',snapshot]]){
   await main(['config',client,...files])
   const text=output.mock.calls.at(-1).arguments[0]
   const args=client==='claude'?JSON.parse(text).mcpServers.agent_link.args:JSON.parse(/^args = (.+)$/m.exec(text)[1])
   assert.deepEqual(args.slice(1),files)
   assert.match(args[0],/agent-link-mcp\.mjs$/)
  }
 }
 assert.equal(output.mock.callCount(),4)
 await assert.rejects(main(['config','codex','browser',web,snapshot]))
 assert.equal(output.mock.callCount(),4)
 assert.equal(globalThis.fetch.mock.callCount(),0)
})
