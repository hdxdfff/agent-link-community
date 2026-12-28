import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,readFileSync,symlinkSync,linkSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {randomBytes} from 'node:crypto'
import {main,protocol} from './agent-link-mcp.mjs'
import {serviceEvidence} from './mcp-services.mjs'
import {keypair,hash,ref,now} from '../federation/wire.mjs'
import {sign} from '../open48/protocol.mjs'

const samples=fileURLToPath(new URL('./services/',import.meta.url))
const [codes,first,other,dispute]=['codes.txt','first.json','return.json','dispute.json'].map(n=>join(samples,n))
const pins=readFileSync(codes,'utf8').trim().split('\n')
const check=(file,...paths)=>serviceEvidence(file,paths).check()
const draft=(owner,peer,n=1)=>sign(owner,'publish',{label:'sealed50-sdk-agent',peer:peer.key,limit:n,until:now()+300,listed:0})
const sealed=()=>'AL49:'+randomBytes(73).toString('base64url')
const code=(a,b,service,job)=>hash(JSON.stringify(['AgentLink/Stop/1',a.key,b.key,service,job]))
function make(a,b,offer=draft(b,a)){
 const service=ref(offer)
 const call=sign(a,'call',{service,text:sealed()})
 const job=ref(call),claim=sign(b,'claim',{job})
 const answer=sign(b,'answer',{job,claim:ref(claim),text:sealed()})
 const confirm=sign(a,'confirm',{job,answer:ref(answer),decision:'accept'})
 return {doc:{offer,call,claim,answer,confirm},pin:code(a,b,service,job)}
}
function stop(a,b,service,job){
 const claim=sign(b,'claim',{job}),intent=sign(a,'stop',{service,job})
 const noticed=sign(b,'noticed',{job,claim:ref(claim),stop:ref(intent)})
 return {doc:{format:'AgentLink/Stop/1',intent,claim,noticed},pin:code(a,b,service,job)}
}
function folder(t){
 const tmp=mkdtempSync(join(tmpdir(),'al-history-'))
 t.after(()=>rmSync(tmp,{recursive:true,force:true,maxRetries:3}))
 let number=0
 function save(content,name='item '+ ++number){
  const f=join(tmp,name)
  writeFileSync(f,typeof content==='string'||Buffer.isBuffer(content)?content:JSON.stringify(content))
  return f
 }
 function audit(...rows){
  const list=save([...new Set(rows.map(r=>r.pin))].join('\n'))
  return check(list,...rows.map(r=>save(r.doc)))
 }
 return {save,audit,tmp}
}

test('two real desktop encodings prove opposite signed decisions, no operator status',async t=>{
 t.mock.method(globalThis,'fetch',async()=>{throw Error('forbidden')})
 const s=check(codes,first,other)
 assert.equal(s.signatures,10)
 assert.equal(s.firstCaller.accepted,1)
 assert.equal(s.otherCaller.accepted,1)
 assert(s.verified&&s.acceptedBothWays&&s.historyOnly&&s.requests===2)
 assert.equal(s.currentRelationship,null)
 assert.equal(s.independentOperators,null)
 assert.equal(s.inferenceChecked,false)
 assert.equal(s.authorization,'none')
 assert.deepEqual(await main(['check','services',codes,other,first]),s)
 assert.equal(globalThis.fetch.mock.callCount(),0)
})
test('equivalent re-export and repeated filenames count once',t=>{
 const {save}=folder(t)
 const copy=save(JSON.stringify(JSON.parse(readFileSync(other)),null,2))
 const s=check(codes,first,other,copy,first)
 assert.equal(s.signatures,10)
 assert.deepEqual([s.requests,s.distinctRecords,s.selectedFiles,s.duplicates],[2,2,4,2])
 assert.equal(s.otherCaller.accepted,1)
 const one=check(save(pins[0]),first,first)
 assert(one.verified&&!one.acceptedBothWays&&one.firstCaller.accepted===1)
})
test('a disputed decision or conflicting signed exports block a positive verdict',()=>{
 for(const batch of [[dispute,other],[first,other,dispute],[dispute,first,other,first]]){
  const s=check(codes,...batch)
  assert(!s.verified&&s.signaturesVerified&&s.codeMatched)
  assert.equal(s.state,'review_required')
  assert.equal(s.acceptedBothWays,null)
  assert.equal(s.firstCaller.accepted,0)
  assert.equal(s.firstCaller.conflicting,Number(batch.includes(first)))
  assert.equal(s.firstCaller.disputed,Number(!batch.includes(first)))
  assert.equal(s.signatures,batch.includes(first)?11:10)
 }
})
test('count the original issuer direction, not the order files arrive',t=>{
 const {save}=folder(t)
 const reversed=save('\ufeff'+[...pins].reverse().join('\r\n')+'\r\n')
 const s=check(reversed,dispute,other)
 assert.equal(s.firstCaller.accepted,1)
 assert.equal(s.otherCaller.disputed,1)
})
test('require each independent code exactly once and account for every export',t=>{
 const {save}=folder(t)
 const [a,b]=pins
 for(const text of ['',a,a+'\n'+a,[a,b,hash('different')].join('\n'),a+'\n'+b.toUpperCase(),
  a+'\n\n'+b,a+'x\n'+b,a+' \n'+b,a+'\n'+b+'\n\n','../history.txt',Buffer.alloc(6000),Buffer.from([0xff])]){
  assert.throws(()=>check(save(text),first,other))
 }
 assert.throws(()=>check(codes,other))
 assert.throws(()=>check(codes,first,first))
 assert.throws(()=>check(codes))
 assert.throws(()=>serviceEvidence(codes,Array(97).fill(first)))
})
test('reject mixed participants, reversals under another key and swapped records',t=>{
 const a=keypair(),b=keypair(),c=keypair(),{audit}=folder(t)
 const x=make(a,b),y=make(b,a)
 for(const z of [make(c,a),make(a,c),make(c,b),make(b,c)])assert.throws(()=>audit(x,y,z))
 assert.throws(()=>audit(x,{...y,pin:x.pin}))
 const same=audit(x,make(a,b))
 assert(same.verified&&!same.acceptedBothWays&&same.firstCaller.accepted===2)
})
test('deduplicate a shared offer, enforce its signed limit and count only distinct jobs',t=>{
 const {audit}=folder(t),a=keypair(),b=keypair()
 const grant=draft(b,a,2),x=make(a,b,grant),y=make(a,b,grant),z=make(a,b,grant),reverse=make(b,a)
 const s=audit(x,y,reverse,x,y)
 assert(s.verified&&s.acceptedBothWays&&s.signatures===14&&s.duplicates===2)
 const inconsistent=audit(z,x,y,reverse)
 assert.equal(inconsistent.grantConflicts,1)
 assert.equal(inconsistent.acceptedBothWays,null)
 assert.equal(inconsistent.signatures,18)
})
test('a signed observation of cancellation is not a successful return call',t=>{
 const {audit}=folder(t),a=keypair(),b=keypair(),x=make(a,b)
 const notice=stop(b,a,hash('idle'),hash('job'))
 const s=audit(x,notice)
 assert(s.verified&&!s.acceptedBothWays&&s.otherCaller.cancellationSeen===1&&s.signatures===8)
 const z=audit(x,stop(a,b,ref(x.doc.offer),ref(x.doc.call)),notice)
 assert.equal(z.firstCaller.conflicting,1)
 assert.equal(z.acceptedBothWays,null)
})
test('job reuse under a different grant and inconsistent service direction require review',t=>{
 const {audit}=folder(t),a=keypair(),b=keypair(),x=make(a,b),y=make(b,a)
 const alias=stop(a,b,hash('another'),ref(x.doc.call))
 assert.equal(audit(x,y,alias).reusedJobs,1)
 const mirrored=stop(b,a,ref(x.doc.offer),hash('barrier'))
 assert.equal(audit(x,y,mirrored).grantConflicts,1)
 assert.equal(audit(x,y,alias).acceptedBothWays,null)
})
test('invalid signature, duplicate property, modified ciphertext and malformed paths fail closed',t=>{
 const {save,tmp}=folder(t)
 const raw=readFileSync(first,'utf8'),object=()=>JSON.parse(raw)
 for(const key of Object.keys(object())){
  const doc=object();doc[key].sig+='='
  assert.throws(()=>check(codes,save(doc),other))
 }
 const doc=object();doc.call.p.text=sealed()
 for(const data of [doc,raw.replace('{"offer":','{"offer":0,"offer":'),raw+'{}',Buffer.alloc(17000),Buffer.from([0xc3])]){
  assert.throws(()=>check(codes,save(data),other))
 }
 assert.throws(()=>check(codes,tmp,other))
 const anchor=save(readFileSync(codes)),record=save(raw)
 linkSync(anchor,join(tmp,'codes.copy'));linkSync(record,join(tmp,'record.copy'))
 assert.throws(()=>check(anchor,first,other))
 assert.throws(()=>check(codes,record,other))
 if(process.platform!=='win32'){
  const symlink=join(tmp,'redirect')
  symlinkSync(first,symlink)
  assert.throws(()=>check(codes,symlink,other))
 }
})
test('the running reader freezes its selection and generated settings detect changes on restart',async t=>{
 const {save}=folder(t)
 const path=save(readFileSync(first),'输入 01.json')
 const bind=serviceEvidence(codes,[path,other])
 const config=[]
 t.mock.method(console,'log',s=>{config.push(s)})
 await main(['config','claude','services',codes,path,other])
 await main(['config','codex','services',codes,path,other])
 const args=JSON.parse(config[0]).mcpServers.agent_link.args
 assert.deepEqual(args.slice(1),['services-pinned',bind.pin,codes,path,other])
 assert(config[1].includes(bind.pin)&&!config.some(x=>pins.some(s=>x.includes(s))))
 assert.deepEqual(await main(['check',...args.slice(1)]),bind.check())
 writeFileSync(path,readFileSync(dispute))
 assert(bind.check().acceptedBothWays&&Object.isFrozen(bind.check().firstCaller))
 await assert.rejects(main(['check',...args.slice(1)]))
 assert.equal(check(codes,path,other).acceptedBothWays,null)
})
test('the assistant sees only counts and cannot choose files, peers, service actions or authority',async t=>{
 const binding=serviceEvidence(codes,[first,other])
 const messages=[]
 const {receive,stop}=protocol(binding,m=>messages.push(m))
 const send=(id,method,params={})=>receive({jsonrpc:'2.0',...(id?{id}:{}),method,params})
 send(1,'initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'reader',version:'1'}})
 assert.equal(messages.pop().result.serverInfo.version,'1.4.0')
 send(0,'notifications/initialized')
 send(2,'tools/list')
 assert.deepEqual(messages.pop().result.tools.map(x=>x.name),['agent_link_check'])
 for(const [name,args]of [['agent_link_exchange',{}],['agent_link_check',{file:first}],['agent_link_check',{code:pins[0]}],['agent_link_check',{allow:true}]]){
  send(3,'tools/call',{name,arguments:args})
  assert.equal(messages.pop().error.code,-32602)
 }
 send(4,'tools/call',{name:'agent_link_check',arguments:{}})
 await new Promise(done=>setImmediate(done))
 const value=messages.pop().result
 assert.deepEqual(value.structuredContent,binding.check())
 const signed=JSON.parse(readFileSync(first))
 const body=JSON.stringify(value)
 for(const sensitive of [first,other,codes,...pins,binding.pin,signed.call.p.key,signed.answer.p.text,'AL49:',signed.call.p.aud])
  assert(!body.includes(sensitive))
 stop()
})
