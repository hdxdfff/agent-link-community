// Run with two separately built Wrangler dry-run bundles. The experiment uses
// loopback-only Miniflare, no deployment, account or external endpoint.
import {createRequire} from 'node:module'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {keypair,id,hash,ref} from '../../federation/wire.mjs'
import {origin,uri,intent,format,verifyOutcome} from '../task-proof.mjs'
const require=createRequire(import.meta.url)
const {Miniflare,convertV4MiniflareOptions}=require('miniflare')
const [old,next]=process.argv.slice(2).map(p=>readFileSync(p,'utf8'))
const root=mkdtempSync(join(tmpdir(),'al-task-test-'))
const stats={old:hash(old),current:hash(next),starts:0,roundTrips:0}
let mf
async function start(script){
 if(mf)await mf.dispose()
 mf=new Miniflare({...convertV4MiniflareOptions({host:'127.0.0.1',port:0,workers:[
  {name:'tasks',script,modules:true,compatibilityDate:'2026-12-08',compatibilityFlags:['nodejs_compat'],
   durableObjects:{TRIAL:{className:'Trial',useSQLite:true},SINK:{className:'Sink',useSQLite:true}},
   ratelimits:{LIMIT:{namespace_id:'423143',simple:{limit:90,period:60}}}}
 ]}),resourcePersistencePath:root+'/shared',isolatedResourcePersistencePath:root+'/isolate',logRequests:false})
 await mf.ready
 stats.starts++
}
const session=()=>id()+id()
async function call(key,path,verb='GET',body,active=false,code=200){
 const headers={'A2A-Version':'1.0','Content-Type':'application/json'}
 if(key)headers.authorization='Bearer '+key
 if(active)headers['A2A-Extensions']=uri
 const r=await mf.dispatchFetch(origin+path,{method:verb,headers,body:body?JSON.stringify(body):undefined})
 const v=await r.json()
 stats.roundTrips++
 assert.equal(r.status,code,verb+' '+path+' HTTP '+r.status)
 if(active&&code===201)assert.equal(r.headers.get('A2A-Extensions'),uri)
 assert(!key||!JSON.stringify(v).includes(key))
 return v
}
async function rpc(key,method,params,active=true,expected=0){
 const uid=id()
 const v=await call(key,'/rpc','POST',{jsonrpc:'2.0',id:uid,method,params},active)
 assert(v.id===uid&&v.jsonrpc==='2.0')
 assert.equal(v.error?.code||0,expected,method)
 return v.result
}
const trial=(key,active=true)=>call(key,'/v1/trial','POST',undefined,active,201)
async function close(key){
 assert((await call(key,'/v1/trial','DELETE')).closed)
 await call(key,'/rest/tasks','GET',null,true,401)
}
function setup(reg,mode){
 const issuer=reg.receipts.issuer
 const input='agentlink.check.'+id(),user=keypair(),messageId=id(),contextId=id()
 const q=intent(user,issuer,reg.receipts.workspace,messageId,contextId,input,mode)
 const params={message:{messageId,contextId,role:'ROLE_USER',extensions:[uri],metadata:{[uri]:q},parts:[{text:input}]},
  configuration:{returnImmediately:mode==='deferred'}}
 return {params,verify:t=>verifyOutcome({format,input,task:t},issuer,ref(q))}
}
async function run(){
 const a=session(),b=session(),c=session()
 await start(old)
 const prior=await trial(a,false)
 assert(!prior.receipts)
 const oldParams={message:{messageId:id(),role:'ROLE_USER',parts:[{text:'legacy-checksum'}]}}
 const first=(await rpc(a,'SendMessage',oldParams,false)).task
 await start(next)
 const legacy=await rpc(a,'GetTask',{id:first.id},false)
 assert.deepEqual(legacy,first)
 assert.deepEqual((await rpc(a,'SendMessage',oldParams,false)).task,first)
 assert(!legacy.metadata)
 stats.legacyPreserved=true
 const path=new URL(uri).pathname
 const pins=await Promise.all(Array.from({length:4},()=>call(null,path)))
 const pub=pins[0].issuer
 assert(pub&&pins.every(x=>x.uri===uri&&x.issuer===pub&&Object.keys(x).length===2))
 const reg=await trial(b),other=await trial(c)
 assert(reg.receipts.issuer===pub&&other.receipts.issuer===pub&&reg.receipts.workspace!==other.receipts.workspace)
 await call(null,'/outcome','POST',{},true,404)
 await call(b,'/identity','GET',undefined,true,404)
 await call(b,'/rest/outcome','POST',{},true,404)
 const x=setup(reg,'direct')
 const malformed=JSON.stringify({jsonrpc:'2.0',id:1,method:'SendMessage',params:x.params})
   .replace('"role":','"r\\u006fle":"ROLE_AGENT","role":')
 const bad=await mf.dispatchFetch(origin+'/rpc',{method:'POST',headers:{'content-type':'application/json',
  Authorization:'Bearer '+b,'A2A-Version':'1.0','A2A-Extensions':uri},body:malformed})
 stats.roundTrips++
 assert.equal((await bad.json()).error.code,-32700)
 await rpc(c,'SendMessage',x.params,true,-32602)
 await rpc(b,'SendMessage',x.params,false,-32602)
 await rpc(a,'SendMessage',x.params,true,-32602)
 const tampered=structuredClone(x.params)
 tampered.message.metadata[uri].sig='invalid'
 await rpc(b,'SendMessage',tampered,true,-32602)
 assert.equal((await rpc(b,'ListTasks',{})).totalSize,0)
 const results=await Promise.all(Array.from({length:4},()=>rpc(b,'SendMessage',x.params)))
 const complete=results[0].task
 assert(!complete.metadata&&results.every(r=>r.task.id===complete.id))
 assert.equal((await rpc(b,'ListTasks',{})).totalSize,1)
 await rpc(c,'GetTask',{id:complete.id},true,-32001)
 const sealed=await call(b,'/rest/tasks/'+complete.id,'GET',null,true)
 assert.equal(x.verify(sealed).state,'TASK_STATE_COMPLETED')
 assert(!Object.hasOwn(await rpc(b,'GetTask',{id:complete.id},false),'metadata'))
 const stopped=setup(reg,'deferred')
 const waiting=(await call(b,'/rest/message:send','POST',stopped.params,true)).task
 assert.equal(waiting.status.state,'TASK_STATE_SUBMITTED')
 assert(!(await rpc(b,'GetTask',{id:waiting.id})).metadata)
 await rpc(c,'CancelTask',{id:waiting.id},true,-32001)
 await rpc(b,'CancelTask',{id:waiting.id})
 const canceled=await rpc(b,'GetTask',{id:waiting.id})
 assert.equal(stopped.verify(canceled).state,'TASK_STATE_CANCELED')
 assert(!canceled.artifacts)
 const slow=setup(reg,'deferred')
 const late=(await rpc(b,'SendMessage',slow.params)).task
 stats.idempotentParallel=results.length
 stats.separateTrials=true
 await start(next)
 assert.equal((await call(null,path)).issuer,pub)
 assert.deepEqual(await rpc(b,'GetTask',{id:complete.id}),sealed)
 assert.deepEqual(await call(b,'/rest/tasks/'+waiting.id,'GET',null,true),canceled)
 assert(!(await rpc(b,'ListTasks',{includeArtifacts:true})).tasks.some(t=>t.metadata))
 await wait(Math.max(0,Date.parse(late.status.timestamp)+15200-Date.now()))
 const delayed=await rpc(b,'GetTask',{id:late.id})
 assert.equal(slow.verify(delayed).mode,'deferred')
 assert.deepEqual(await rpc(b,'GetTask',{id:waiting.id}),canceled)
 await rpc(b,'CancelTask',{id:late.id},true,-32002)
 for(const k of [a,b,c])await close(k)
 assert.equal(x.verify(sealed).signatures+slow.verify(delayed).signatures+stopped.verify(canceled).signatures,6)
 return {...stats,closed:3,cancelNotResurrected:true,afterDeletionSignatures:6}
}
try{console.log(JSON.stringify(await run()))}
finally{
 if(mf)await mf.dispose()
 rmSync(root,{recursive:true})
}
