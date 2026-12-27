import test from 'node:test'
import assert from 'node:assert/strict'
import {hash,id,keypair,ref,stamp} from '../federation/wire.mjs'
import {apply,tick} from './tasks.mjs'
import {committed,format,intent,lifetime,sealOutcome,uri,verifyOutcome} from './task-proof.mjs'
import {enabled,isIssuer,issue} from './issuer.mjs'

const at=Date.UTC(2026,11,24,1,0,0)
function setup(mode='direct'){
 const issuer=keypair(),user=keypair()
 const db={rows:[],receipts:{workspace:id(),issuer:issuer.key},until:at+lifetime}
 const input='agentlink.check.'+id(),messageId=id(),contextId=id()
 const request=intent(user,issuer.key,db.receipts.workspace,messageId,contextId,input,mode,at)
 const p={message:{messageId,contextId,role:'ROLE_USER',extensions:[uri],metadata:{[uri]:request},parts:[{text:input}]},
  configuration:{returnImmediately:mode==='deferred'}}
 const call=(params=p,time=at)=>apply(db,mode==='stream'?'SendStreamingMessage':'SendMessage',params,time,true)
 return {db,issuer,user,input,p,call,request}
}
function fixture(mode='direct',cancel=false){
 const h=setup(mode)
 h.call()
 const {db,issuer,request,input}=h,r=db.rows[0]
 const time=cancel?at+50:at+15001
 if(cancel)apply(db,'CancelTask',{id:r.id},time,true)
 else tick(db,time)
 const t=apply(db,'GetTask',{id:r.id},time,true).result
 const terminal=sealOutcome(issuer,committed(db,r),String(db.until))
 t.metadata={[uri]:{request,terminal}}
 const data={format,input,task:t}
 return {...h,data,terminal,time,expect:ref(request)}
}
const verify=(x,d=x.data)=>verifyOutcome(d,x.issuer.key,x.expect,x.time)
const rejected=f=>assert.throws(f)
for(const [mode,cancel] of [['direct',false],['stream',false],['deferred',false],['deferred',true]]){
 test('terminal record '+mode+(cancel?' cancellation':' completion')+' binds caller, task, result and time',()=>{
  const h=fixture(mode,cancel)
  const v=verify(h)
  assert.equal(v.signatures,2)
  assert.equal(v.mode,mode)
  assert.equal(v.state,cancel?'TASK_STATE_CANCELED':'TASK_STATE_COMPLETED')
  assert.equal(v.authorization,'none')
  assert.equal(v.executionStopped,null)
  assert(!v.inferenceChecked&&!v.independentOwnerVerified)
  assert.equal(verifyOutcome(h.data,h.issuer.key,h.expect,at+2*lifetime).historyOnly,true)
  assert(!('history' in h.data.task))
  assert(!JSON.stringify(h.db).includes(h.input))
  assert.equal(h.data.task.artifacts===undefined,cancel)
 })
}

test('old workspace accepts normal checksums; opt-in messages cannot fall back or be requested on a legacy workspace',()=>{
 const x=setup(),db={rows:[],until:at+lifetime}
 const bare=structuredClone(x.p)
 delete bare.message.metadata
 delete bare.message.extensions
 assert.throws(()=>apply(db,'SendMessage',x.p,at))
 assert.throws(()=>apply(db,'SendMessage',x.p,at,true))
 assert.throws(()=>apply(x.db,'SendMessage',bare,at))
 assert.throws(()=>apply(x.db,'SendMessage',bare,at,true))
 assert.equal(db.rows.length,0)
 assert.equal(x.db.rows.length,0)
 const old=apply(db,'SendMessage',bare,at).result.task
 assert(!old.metadata&&old.artifacts.length===1)
})
test('signed submission rejects identity, context, text and mode mismatches before consuming a slot',()=>{
 const h=setup()
 for(const change of [
   m=>{m.messageId=id()},m=>{m.contextId=id()},m=>{m.role='ROLE_AGENT'},
   m=>{m.parts[0].text='agentlink.check.'+id()},m=>{m.parts[0].text='wrong'},
   m=>{m.metadata[uri].sig='x'},m=>{m.metadata[uri].p.key=keypair().key},
   m=>{m.metadata[uri].p.issuer=keypair().key},m=>{m.metadata[uri].p.inject='extra'},
   m=>{m.metadata={}},m=>{m.extensions=[]},m=>{m.metadata.extra=42}
 ]){
  const v=structuredClone(h.p)
  change(v.message)
  rejected(()=>h.call(v))
 }
 for(const k of [{returnImmediately:true},{taskPushNotificationConfig:{url:'https://example.invalid/'}}]){
  rejected(()=>h.call({...h.p,configuration:k}))
 }
 rejected(()=>h.call(h.p,at+120001))
 assert.equal(h.db.rows.length,0)
 h.call()
 assert.equal(h.db.rows.length,1)
})
test('an old request cannot move between isolated workspaces, even on the same signer',()=>{
 const a=setup(),b=setup()
 b.db.receipts.issuer=a.issuer.key
 rejected(()=>b.call(a.p))
 assert.equal(b.db.rows.length,0)
 a.call()
 const j=a.db.rows[0].id
 assert.equal(a.call(a.p,at+300000).result.task.id,j)
 const p=structuredClone(a.p)
 p.message.metadata[uri]=intent(keypair(),a.issuer.key,a.db.receipts.workspace,
  p.message.messageId,p.message.contextId,a.input,'direct',at)
 rejected(()=>a.call(p))
 assert.equal(a.db.rows.length,1)
})
test('a legitimate signature on an unrelated request never authorizes a replacement',()=>{
 const a=fixture(),b=fixture()
 rejected(()=>verifyOutcome(a.data,b.issuer.key,a.expect,a.time))
 rejected(()=>verifyOutcome(a.data,a.issuer.key,b.expect,a.time))
 const v=structuredClone(a.data)
 v.task.metadata[uri].request=b.request
 rejected(()=>verify(a,v))
 v.task.metadata[uri].terminal=b.terminal
 rejected(()=>verify(a,v))
 rejected(()=>verifyOutcome(a.data,a.issuer.key,a.expect,a.time-46000))
})
test('a task or digest substitution never verifies, even after a previously verified read',()=>{
 const a=fixture()
 assert.ok(verify(a).verified)
 for(const change of [
   o=>{o.input+='a'},o=>{o.task.contextId=id()},o=>{o.task.id=id()},
   o=>{o.task.status.state='TASK_STATE_CANCELED'},o=>{o.task.status.timestamp=new Date(at+1).toISOString()},
   o=>{o.task.artifacts[0].parts[0].text=hash('different')},o=>{o.task.artifacts[0].name='TEXT'},
   o=>{o.task.artifacts[0].artifactId=id()},o=>{o.task.artifacts.push(o.task.artifacts[0])},
   o=>{o.task.metadata[uri].request.sig='x'},o=>{o.task.metadata[uri].terminal.sig='x'},
   o=>{o.task.metadata[uri].terminal.p.accepted=String(at-10)},o=>{o.task.extra=1},
   o=>{o.task.metadata.extra={}},o=>{o.task.status.message={}},o=>{o.extras='other'}
 ]){
  const v=structuredClone(a.data)
  change(v)
  rejected(()=>verify(a,v))
 }
 const cancel=fixture('deferred',true)
 cancel.data.task.artifacts=a.data.task.artifacts
 rejected(()=>verify(cancel))
})
test('issuer refuses pending, expired and impossible transitions and injected fields',()=>{
 const h=setup('deferred')
 h.call()
 const r=h.db.rows[0]
 rejected(()=>committed(h.db,r))
 tick(h.db,at+15100)
 const body=committed(h.db,r)
 for(const patch of [{closed:String(at+14999)},{closed:String(h.db.until)},{accepted:String(at-1)},
  {state:'TASK_STATE_SUBMITTED'},{state:'TASK_STATE_CANCELED'},{task:'task'}, {credentials:'ignored'}]){
  rejected(()=>sealOutcome(h.issuer,{...body,...patch},String(h.db.until)))
 }
 const a=fixture('direct')
 const bad=stamp(a.issuer,'a2a.check.terminal.1',{...a.terminal.p,closed:String(at+1)})
 const copy=structuredClone(a.data)
 copy.task.metadata[uri].terminal=bad
 copy.task.status.timestamp=new Date(at+1).toISOString()
 rejected(()=>verify(a,copy))
})
test('only the exact opt-in URI is selected and reserved issuer name is separated from trial names',()=>{
 const opt=s=>enabled(new Request('https://example.invalid/',{headers:{'A2A-Extensions':s}}))
 assert(opt(uri)&&opt('https://example.invalid, '+uri))
 assert(!opt(uri+'/1')&&!opt(uri+'?v=1')&&!opt(''))
 const names=[]
 const env={TRIAL:{idFromName:n=>{names.push(n);return n}}}
 assert(!isIssuer({id:{equals:v=>v===hash('synthetic')}},env))
 assert.equal(names.length,1)
 assert(!/^[a-f0-9]{64}$/.test(names[0]))
})
test('internal signing role returns only public identity and cannot serve arbitrary statements',async()=>{
 const db=new Map()
 const ctx={storage:{get:k=>db.get(k),put:(k,v)=>db.set(k,v)},blockConcurrencyWhile:f=>f()}
 const get=()=>issue(ctx,new Request('https://issuer.invalid/identity'))
 const post=async v=>issue(ctx,new Request('https://issuer.invalid/outcome',{method:'POST',body:JSON.stringify(v)}))
 assert.equal((await post({})).status,503)
 const x=await (await get()).json()
 assert.deepEqual(Object.keys(x).sort(),['issuer','uri'])
 assert.deepEqual(await (await get()).json(),x)
 assert.equal((await post({kind:'other'})).status,503)
 assert.equal((await issue(ctx,new Request('https://example.invalid/identity'))).status,404)
 assert.equal(db.size,1)
})
