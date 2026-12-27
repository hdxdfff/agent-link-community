import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,readFileSync,linkSync,symlinkSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {main,protocol} from './agent-link-mcp.mjs'
import {requestEvidence} from './mcp-request.mjs'
import {verifyStop} from '../click49/sdk/stop-proof.mjs'
import {sign} from '../open48/protocol.mjs'
import {hash,keypair,ref,now} from '../federation/wire.mjs'

const cases=fileURLToPath(new URL('./request-cases/',import.meta.url))
const pin=readFileSync(join(cases,'code.txt'),'utf8').trim()
const stop=join(cases,'stop.json'),yes=join(cases,'accept.json'),no=join(cases,'dispute.json')
const raw=file=>JSON.parse(readFileSync(file))
const inspect=(...files)=>requestEvidence(pin,...files).check()
function temp(t){
 const root=mkdtempSync(join(tmpdir(),'agent-link-evidence-'))
 t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:3}))
 return (body,name='reading.json')=>{
  const f=join(root,name)
  writeFileSync(f,typeof body==='string'||Buffer.isBuffer(body)?body:JSON.stringify(body))
  return f
 }
}

for(const [file,outcome,n] of [[yes,'caller_accepted',5],[no,'caller_disputed',5],[stop,'provider_saw_stop',3]]){
 test('real desktop test encoding: '+outcome,async t=>{
  t.mock.method(globalThis,'fetch',async()=>{throw Error('must stay offline')})
  const a=inspect(file)
  assert.deepEqual(await main(['check','request',pin,file]),a)
  assert.equal(a.outcome,outcome)
  assert(a.historyOnly&&a.verified&&a.signaturesVerified&&a.codeMatched)
  assert.equal(a.signatures,n)
  assert.equal(a.authorization,'none')
  assert.equal(a.executionStopped,null)
  assert.equal(a.costStopped,null)
  assert.equal(a.inferenceChecked,false)
  assert.deepEqual(inspect(file,file),a)
  assert.deepEqual(inspect(file,temp(t)(JSON.stringify(raw(file),null,2))),a)
  assert.equal(globalThis.fetch.mock.callCount(),0)
  if(file===stop)assert(verifyStop(raw(stop),pin).providerObserved)
 })
 test('each stamp is required and independently bound: '+outcome,t=>{
  const save=temp(t)
  for(const [k,v] of Object.entries(raw(file))){
   if(k==='format')continue
   for(const mutate of [d=>delete d[k],d=>d[k].p.at++,d=>d[k].sig+='=',d=>d[k].p.extra='x',
    d=>d[k].p.aud='https://other.invalid',d=>d[k].p.key='x',d=>d[k].p.kind='other']){
    const d=raw(file)
    mutate(d)
    assert.throws(()=>inspect(save(d)))
   }
   assert.equal(typeof v.sig,'string')
  }
 })
}
for(const [a,b,n] of [[yes,no,6],[stop,yes,7],[no,stop,7]]){
 test('conflicting signed exports need review: '+a.split(/[\\/]/).pop()+' and '+b.split(/[\\/]/).pop(),()=>{
  const x=inspect(a,b)
  assert.deepEqual(x,inspect(b,a))
  assert.equal(x.outcome,'conflict')
  assert.equal(x.signatures,n)
  assert.equal(x.distinctRecords,2)
  assert(x.signaturesVerified&&!x.verified&&x.state==='review_required'&&x.authorization==='none')
 })
}

function alternative(opts={}){
 const a=keypair(),b=opts.same?a:keypair(),job=hash('job'),service=hash('service')
 const t=now()
 const claim=sign(b,'claim',{job},t-50)
 const intent=sign(a,'stop',{service,job},t-5)
 const make=()=>({format:'AgentLink/Stop/1',intent,claim,
  noticed:sign(b,'noticed',{job,claim:ref(claim),stop:ref(intent),...opts.links},opts.at??t)})
 return {code:hash(JSON.stringify(['AgentLink/Stop/1',a.key,b.key,service,job])),make}
}
test('two non-identical signed notices do not get silently merged',t=>{
 const save=temp(t),{code,make}=alternative()
 const result=requestEvidence(code,save(make(),'a'),save(make(),'b')).check()
 assert.equal(result.outcome,'different_records')
 assert.equal(result.signatures,4)
 assert.equal(result.state,'review_required')
 assert.equal(result.verified,false)
})
test('a valid signature cannot replace a role, time, link, or independent request code',t=>{
 const save=temp(t)
 for(const opt of [{same:true},{at:now()+90},{at:now()-120},
  ...['job','claim','stop'].map(k=>({links:{[k]:hash('other')}}))]){
  const {code,make}=alternative(opt)
  assert.throws(()=>requestEvidence(code,save(make())))
 }
 const other=alternative(),f=save(other.make())
 assert.throws(()=>requestEvidence(pin,f))
 assert.throws(()=>inspect(yes,f))
 assert.throws(()=>requestEvidence(other.code,yes))
 for(const p of [undefined,'',pin.toUpperCase(),'0'.repeat(64),pin+'\n',pin.slice(1)])assert.throws(()=>requestEvidence(p,yes))
})

test('ambiguous, partial and non-regular files return no result',t=>{
 const save=temp(t)
 const s=readFileSync(stop,'utf8')
 for(const bad of ['{}',s.replace('{','{"format":"invalid",'),s.replace('"job"','"\\u006aob"'),
  s.replace(/"at":(\d+)/,'"at":$1.0'),s+'{}','\uFEFF'+s,s+' '.repeat(16384),
  Buffer.concat([Buffer.from(s),Buffer.of(255)])]){
  const f=save(bad)
  assert.throws(()=>inspect(f))
  assert.throws(()=>inspect(yes,f))
 }
 assert.throws(()=>inspect(cases))
 const file=save(s,'file')
 linkSync(file,file+'-link')
 assert.throws(()=>inspect(file))
 if(process.platform!=='win32'){
  const plain=save(s,'plain')
  symlinkSync(plain,plain+'-link')
  assert.throws(()=>inspect(plain+'-link'))
 }
})
test('only the fixed, redacted verdict is visible over stdio',async t=>{
 const f=temp(t)(raw(stop),'秘密 file.json')
 const binding=requestEvidence(pin,f,yes)
 const expected=binding.check()
 writeFileSync(f,'invalid replacement')
 assert(Object.isFrozen(expected))
 assert.equal(binding.exchange,undefined)
 const messages=[]
 const {receive,stop:close}=protocol(binding,x=>messages.push(x))
 const send=(id,method,params={})=>receive({jsonrpc:'2.0',...(id?{id}:{}),method,params})
 send(1,'initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'review',version:'1'}})
 assert.equal(messages.pop().result.serverInfo.version,'1.2.0')
 send(0,'notifications/initialized')
 send(2,'tools/list')
 assert.deepEqual(messages.pop().result.tools.map(x=>x.name),['agent_link_check'])
 for(const args of [{path:yes},{code:pin},{file:no},{retry:true}]){
  send(3,'tools/call',{name:'agent_link_check',arguments:args})
  assert.equal(messages.pop().error.code,-32602)
 }
 send(4,'tools/call',{name:'agent_link_exchange',arguments:{}})
 assert.equal(messages.pop().error.code,-32602)
 send(5,'tools/call',{name:'agent_link_check',arguments:{}})
 await new Promise(done=>setImmediate(done))
 const value=messages.pop().result
 assert.deepEqual(value.structuredContent,expected)
 assert.deepEqual(JSON.parse(value.content[0].text),expected)
 assert.doesNotMatch(JSON.stringify(value),/秘密|json\b|\.mjs|AL49:|[a-f0-9]{16}|https:|key"|claim"|nonce"/i)
 close()
})
test('owner config resolves only file arguments and rejects silent extras',async t=>{
 const output=t.mock.method(console,'log',()=>{})
 for(const client of ['codex','claude']){
  const args=['request',pin,yes,stop]
  await main(['config',client,...args])
  const text=output.mock.calls.at(-1).arguments[0]
  const argv=client==='claude'?JSON.parse(text).mcpServers.agent_link.args:JSON.parse(/^args = (.+)$/m.exec(text)[1])
  assert.deepEqual(argv.slice(1),args)
 }
 for(const bad of [[pin],[yes],[pin,yes,no,stop],[pin,no,cases],['',no]])await assert.rejects(main(['check','request',...bad]))
})
