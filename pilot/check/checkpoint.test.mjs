import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,writeFileSync,readdirSync,renameSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {localPair} from './local.mjs'
import {storage} from '../hosted/fixture.mjs'
import {Trial} from '../worker.mjs'
import {checkpoint,explain} from '../../checkpoint.mjs'

const app=fileURLToPath(new URL('../../checkpoint.mjs',import.meta.url))
const code='0'.repeat(64)
const left='left/one',right='right/one'
const json=data=>JSON.stringify(data)
const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex')
const snapshot=dir=>readdirSync(dir).sort().map(n=>[n,digest(join(dir,n))])
const safe=data=>{
 assert.equal(data.independentOperatorConfirmed,false)
 assert.equal(data.verifiedCurrentPeerPermission,false)
 assert.equal(data.newWork+data.grants+data.changesToRound+data.modelCalls,0)
 assert.equal(data.automaticRetry,false)
 for(const msg of [json(data),explain(data),explain(data,true)]){
  assert.ok(msg.length>0)
  assert.doesNotMatch(msg,/https?:|[a-z0-9_-]{40}|private[-_ ]?key|al38:|\.workers\.dev|undefined/i)
 }
}
function build(t,shared=false){
 const p=localPair(!shared)
 t.after(p.dispose)
 const {call,origins,root}=p
 const dir=d=>join(root,d)
 const run=(op,d,input,agree=false,exit=0)=>call(
  ['meet',op,d,...(agree?['--agreed']:op==='share'?['--private']:[]),'--json'],exit,input&&input+'\n')
 call(['offer-wait',left,origins[0],'2'])
 call(['offer-visit',right,origins[1]])
 const a=run('address',left),b=run('address',right)
 run('share',left,b.address)
 run('share',right,a.address)
 const x=run('receive',left),y=run('receive',right)
 assert.ok(x.code===y.code)
 const original=x.code
 const reserve=()=>{
  run('reserve',left,original,true)
  run('share-slot',left,original,true)
  run('fetch-slot',right,original)
 }
 const finish=()=>{
  reserve()
  run('visit',right,original,true)
  run('status',left)
 }
 const requests=[]
 function transport(d){
  const index=d===left?0:1
  const name=d.split('/')[0]
  const config=p.read(name+'/node.json'),origin=origins[index]
  return async(url,init)=>{
   assert.equal(url,origin+'/v1/pilot/admin')
   assert.equal(init.method,'POST')
   assert.equal(init.redirect,'error')
   assert.equal(init.credentials,'omit')
   const q=JSON.parse(init.body)
   assert.equal(q.p.op,'status')
   assert.equal(q.p.body,'{}')
   requests.push(q.p.id)
   const db=new DatabaseSync(dir(name+'.sqlite'))
   try{
    const node=new Trial({storage:storage(db)},{NAME:name,SCRIPT:config.script,OWNER:config.owner})
    return Response.json(await node.control(q,origin))
   }finally{db.close()}
  }
 }
 async function read(d,online=false,handler=transport(d)){
  const before=snapshot(dir(d)),old=p.hops(),n=requests.length
  const result=await checkpoint(dir(d),original,{online,transport:handler})
  assert.equal(result.networkRequests,Number(online))
  assert.equal(requests.length-n,Number(online))
  assert.deepEqual(p.hops(),old)
  assert.deepEqual(snapshot(dir(d)),before)
  safe(result)
  return result
 }
 return {dir,run,original,reserve,finish,p,read,requests,transport}
}

test('CLI requires a hidden code and an explicit own-relay selector, even for a caller asking to retry',()=>{
 for(const args of [['status',left],['status',left,'--agreed'],['offline',left,code],
  ['offline',left,'--own'],['offline',left,'--json'],['resume',right,'--own']]){
  const r=spawnSync(process.execPath,[app,...args,'--json'],{encoding:'utf8',timeout:5000,input:code+'\n'})
  assert.equal(r.status,2)
  assert.equal(r.stdout,'')
  assert.deepEqual(JSON.parse(r.stderr),{confirmed:false,step:'usage'})
 }
})
test('offline reads public evidence without opening any local key or touching the relay',async t=>{
 const {dir,original,read,p,requests}=build(t,true)
 for(const file of ['left/operator.key',left+'/agent.key'])renameSync(dir(file),dir(file+'.safe'))
 const result=await read(left)
 assert.equal(result.state,'offers-only')
 assert.equal(result.history.sameNamespace,true)
 assert.equal(result.relay,null)
 for(const value of [original,code]){
  const r=spawnSync(process.execPath,['--no-warnings',app,'offline',dir(left),'--json'],{
    encoding:'utf8',timeout:9000,input:value+'\n'})
  assert.ok(![original,code].some(v=>(r.stdout+r.stderr).includes(v)))
  assert.equal(r.status,Number(value!==original))
  if(r.status===0)assert.deepEqual(JSON.parse(r.stdout),result)
 }
 await assert.rejects(read(left,true),{step:'relay'})
 assert.equal(p.count()+requests.length,0)
})
test('saved reservation, unconfirmed visitor and canceled host stay distinct after restart',async t=>{
 const {read,reserve,run,requests,p}=build(t)
 reserve()
 const local=await read(left),invitation=await read(right)
 assert.equal(local.state,'approval-saved')
 assert.equal(invitation.state,'invitation-only')
 assert.equal(invitation.history.savedApproval,false)
 assert.equal(invitation.next,'ask-host')
 await assert.rejects(read(right,true),{step:'relay'})
 const before=await read(left,true)
 assert.equal(before.state,'reserved')
 assert.equal(before.relay.paired,false)
 assert.equal(before.relay.outboundAckConfirmed,false)
 run('close',left)
 assert.equal((await read(left,true)).state,'closed')
 assert.equal((await read(right)).state,'invitation-only')
 assert.equal(requests.length,2)
 assert.equal(p.count(),0)
})
test('a local stop is not reported as a remote closure',async t=>{
 const {read,run,dir,p}=build(t)
 writeFileSync(dir('drop-meet.in'),'stop',{flag:'wx',mode:0o600})
 run('stop',left,undefined,false,75)
 const result=await read(left)
 assert.equal(result.state,'stop-pending')
 assert.equal(result.next,'confirm-stop')
 assert.equal(result.history.localClosure,null)
 assert.equal(p.count(),0)
})
test('operator, relay, script or peer mismatch fails before sending, even with a saved permit',async t=>{
 const {read,reserve,dir,original,transport,requests}=build(t)
 reserve()
 for(const [file,key] of [['left/relay.json','owner'],['left/relay.json','key'],
  ['left/node.json','script'],[left+'/peer.json','other'],[left+'/approval.json','extra']]){
  const filename=dir(file),bytes=readFileSync(filename)
  writeFileSync(filename,json({...JSON.parse(bytes),[key]:'wrong'}))
  await assert.rejects(read(left,true),{step:'local'})
  writeFileSync(filename,bytes)
 }
 await assert.rejects(checkpoint(dir(left),code,{online:true,transport:transport(left)}),{step:'local'})
 const path=dir(left+'/meeting.json')
 writeFileSync(path,readFileSync(dir(right+'/meeting.json')))
 await assert.rejects(checkpoint(dir(left),original,{online:true,transport:transport(left)}),{step:'local'})
 assert.equal(requests.length,0)
})
test('a valid old response cannot confirm a fresh request, and a changed file stops the report',async t=>{
 const {read,dir,reserve,transport,requests}=build(t)
 reserve()
 let response
 await read(left,true,async(...args)=>{
  const live=await transport(left)(...args)
  response=await live.clone().text()
  return live
 })
 const jsonResponse=text=>new Response(text,{headers:{'content-type':'application/json'}})
 for(const invalid of [()=>jsonResponse(response),()=>jsonResponse(' '+response),
  ()=>jsonResponse('x'.repeat(26001)),()=>new Response('',{status:404}),()=>{throw Error('unsafe detail')}]){
  await assert.rejects(read(left,true,invalid),{step:'relay',message:'Round check not confirmed'})
 }
 assert.equal(requests.length,1)
 await assert.rejects(read(left,true,async(...args)=>{
  const live=await transport(left)(...args)
  writeFileSync(dir(left+'/closing.json'),json({code:JSON.parse(args[1].body).p.code}),{mode:0o600,flag:'wx'})
  return live
 }),{step:'recheck'})
 assert.equal((await read(left)).state,'stop-pending')
})
test('a locally elapsed deadline never becomes a signed expiry until confirmed',async t=>{
 const {read,p,reserve}=build(t)
 reserve()
 t.mock.timers.enable({apis:['Date'],now:(p.start+7205)*1000})
 const past=await read(right)
 assert.equal(past.state,'outside-local-window')
 assert.equal(past.history.localClosure,null)
 const relay=await read(left,true)
 assert.equal(relay.state,'expired')
 assert.equal(relay.relay.phase,'expired')
 assert.equal(relay.history.localClosure,null)
 assert.equal(p.count(),0)
})
test('distinguish proof on one side from matching completions, including an interrupted local write',async t=>{
 const {read,p,dir,finish}=build(t)
 finish()
 for(const d of [left,right]){
  const full=await read(d)
  assert.equal(full.state,'both-complete')
  assert.equal(full.history.transcriptSignatures,17)
  assert.equal(full.next,'keep-receipt')
  const live=await read(d,true)
  assert.equal(live.relay.completions,2)
 }
 assert.equal(p.count(),2)
 unlinkSync(dir(left+'/closure.json'))
 assert.equal((await read(left)).next,'save-with-status')
 unlinkSync(dir(left+'/receipt.json'))
 const partial=await read(left)
 assert.equal(partial.state,'one-complete')
 assert.equal(partial.history.transcriptSignatures,16)
 const fresh=await read(left,true)
 assert.equal(fresh.history.savedCompletions,1)
 assert.equal(fresh.state,'both-complete')
 assert.equal(fresh.next,'save-with-status')
 assert.equal(p.count(),2)
})
test('terminal evidence and private review signatures cannot be substituted',async t=>{
 const {read,dir,finish,requests}=build(t)
 finish()
 writeFileSync(dir(left+'/review-pair.json'),json({format:'unverified',first:'claim',reply:'claim'}),{mode:0o600,flag:'wx'})
 await assert.rejects(read(left,true),{step:'local'})
 unlinkSync(dir(left+'/review-pair.json'))
 const path=dir(left+'/closure.json')
 writeFileSync(path,readFileSync(dir(right+'/closure.json')))
 await assert.rejects(read(left,true),{step:'local'})
 assert.equal(requests.length,0)
})

for(const cancel of [true,false])test('restart after the final ACK committed, then '+(cancel?'cancel the host':'collect closures only'),async t=>{
 const {dir,read,run,reserve,p,original}=build(t)
 reserve()
 writeFileSync(dir('crash.in'),'yes',{mode:0o600,flag:'wx'})
 run('visit',right,original,true,72)
 unlinkSync(dir('crash.in'))
 const before=p.hops()
 assert.equal(p.count(),2)
 assert.equal((await read(right)).state,'approval-saved')
 const visitor=await read(right,true)
 assert.equal(visitor.state,'one-complete')
 assert.equal(visitor.history.savedCompletions,0)
 assert.equal(visitor.relay.completions,1)
 const host=await read(left,true)
 assert.equal(host.state,'outbound-unconfirmed')
 assert.equal(host.next,'compare-closures')
 assert.equal(host.relay.outboundAckConfirmed,false)
 assert.equal(host.relay.inboundAckRecorded,true)
 assert.ok(Date.parse(host.relay.deadline)<Date.parse(host.history.localDeadline))
 assert.ok(explain(host,true).includes(host.relay.deadline))
 assert.deepEqual(p.hops(),before)
 if(cancel){
  run('close',left)
  assert.equal((await read(left,true)).state,'closed')
  assert.equal((await read(right,true)).state,'one-complete')
  assert.deepEqual(p.hops(),before)
 }else{
  run('collect',right)
  assert.equal((await read(left,true)).next,'save-with-status')
  run('status',left)
  for(const d of [left,right])assert.equal((await read(d)).next,'keep-receipt')
  assert.deepEqual(p.hops().slice(before.length),['closed'])
 }
 assert.equal(p.count(),2)
})
