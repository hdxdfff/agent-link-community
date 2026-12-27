import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {card,apply} from '../interop43/tasks.mjs'
import {committed,sealOutcome,uri,origin} from '../interop43/task-proof.mjs'
import {id,keypair} from '../federation/wire.mjs'
import {review,runTasks} from './task.mjs'

function lab(t,change=()=>{}){
 const dir=mkdtempSync(join(tmpdir(),'client-task-test-'))
 t.after(()=>rmSync(dir,{recursive:true}))
 const issuer=keypair()
 const root=join(dir,'proof')
 let authorization
 const db={rows:[],until:Date.now()+1800000,receipts:{issuer:issuer.key,workspace:id(),uri}}
 const steps=[]
 async function send(url,init){
  const path=new URL(url).pathname
  assert.equal(new URL(url).origin,origin)
  assert.equal(init.credentials,'omit')
  assert.equal(init.redirect,'error')
  const pathLabel=init.method+' '+path
  const body=init.body&&JSON.parse(init.body)
  if(path==='/v1/trial'&&init.method==='POST')authorization=init.headers.Authorization
  if(authorization){
   assert.match(authorization,/^Bearer [0-9a-f]{64}$/)
   assert(authorization===init.headers.Authorization)
   assert.equal(init.headers['A2A-Extensions'],uri)
  }else assert(!('Authorization' in init.headers))
  let value,code=200
  const headers={'A2A-Extensions':uri}
  if(url===uri)value={uri,issuer:issuer.key}
  else if(path==='/.well-known/agent-card.json')value=structuredClone(card)
  else if(pathLabel==='POST /v1/trial'){value={limit:16,until:db.until,receipts:db.receipts};code=201}
  else if(pathLabel==='DELETE /v1/trial')value={closed:true}
  else if(pathLabel==='GET /rest/tasks'){value={error:'Closed'};code=401}
  else{
   assert.equal(pathLabel,'POST /rpc')
   const {method,params}=body
   const {result}=apply(db,method,params,Date.now(),true)
   if(method==='GetTask'){
    const row=db.rows.find(s=>s.id===params.id)
    const signed=sealOutcome(issuer,committed(db,row),String(db.until))
    result.metadata={[uri]:{request:row.evidence.request,terminal:signed}}
   }
   value={jsonrpc:'2.0',id:body.id,result}
  }
  steps.push(body?.method||pathLabel)
  const v=change(steps.at(-1),value,steps)
  if(v instanceof Response)return v
  return Response.json(value,{status:code,headers})
 }
 return {root,db,steps,send,run:()=>runTasks(root,undefined,send,issuer.key),pin:issuer.key,
  leaked:()=>readdirSync(root).some(f=>readFileSync(join(root,f),'utf8').includes(authorization.slice(7)))}
}
test('repeat one request, cancel the other, release the session, then read both offline',async t=>{
 const h=lab(t)
 const result=await h.run()
 assert.equal(result.liveObservation.readAfterClose,401)
 assert.equal(h.db.rows.length,2)
 assert.deepEqual(h.steps.slice(-2),['DELETE /v1/trial','GET /rest/tasks'])
 const n=h.steps.length
 const v=review(h.root,h.pin)
 assert(v.verified&&v.signatures===4&&v.authorization==='none'&&!v.independentOwnerVerified)
 assert.equal(h.steps.length,n)
 assert.deepEqual(readdirSync(h.root).sort(),['cancel.json','complete.json','original.json'])
 assert(!h.leaked())
 await assert.rejects(h.run())
 assert.equal(h.steps.length,n,'existing path must fail before contact')
 assert.throws(()=>review(h.root,keypair().key))
})
for(const [name,mutate] of [
 ['mismatched RPC id',v=>{v.id++}],
 ['mutated artifact',v=>{v.result.artifacts[0].parts[0].text=id()+id()}],
 ['wrong request signature',v=>{v.result.metadata[uri].request.sig='invalid'}],
 ['wrong terminal signature',v=>{v.result.metadata[uri].terminal.sig='invalid'}],
 ['unexpected member',v=>{v.result.metadata.untrusted='extra'}],
 ['missing evidence',v=>{delete v.result.metadata}],
 ['excessive body',v=>{v.untrusted='x'.repeat(66000)}],
 ['dropped reply',()=>{throw Error('simulated loss')}],
 ['redirect',()=>new Response(null,{status:302,headers:{Location:'https://example.invalid/'}})]
]){
 test(name+' gives no verdict and still deletes the workspace',async t=>{
  const h=lab(t,(step,v)=>{if(step==='GetTask')return mutate(v)})
  await assert.rejects(h.run(),/complete-read/)
  assert.deepEqual(h.steps.slice(-2),['DELETE /v1/trial','GET /rest/tasks'])
  assert.deepEqual(readdirSync(h.root),['original.json'])
 })
}
test('changed pin or discovery path never sends a credential or creates a trial',async t=>{
 for(const stage of ['card','pin']){
  const h=lab(t,(step,v)=>{
   if(stage==='card'&&step.endsWith('agent-card.json'))v.supportedInterfaces[0].url='https://example.invalid/'
   if(stage==='pin'&&step.endsWith('/v1'))v.issuer=keypair().key
  })
  await assert.rejects(h.run())
  assert(!h.steps.some(x=>x.startsWith('POST')))
 }
})
test('bad trial response after creation is followed by cleanup; an inaccessible trial is not success',async t=>{
 const h=lab(t,(step,v)=>{if(step==='POST /v1/trial')v.receipts={}})
 await assert.rejects(h.run(),/at open/)
 assert.deepEqual(h.steps.slice(-2),['DELETE /v1/trial','GET /rest/tasks'])
 const q=lab(t,(step,v)=>{if(step==='GET /rest/tasks')return Response.json({tasks:[]})})
 await assert.rejects(q.run(),/Cleanup not confirmed/)
})
test('lost admission reply reads before delete and an explicit conflict never triggers deletion',async t=>{
 for(const pending of [true,false]){
  let checked=false
  const h=lab(t,step=>{
   if(step==='POST /v1/trial')throw Error('delivery unknown')
   if(step==='GET /rest/tasks'&&!checked){
    checked=true
    return Response.json({totalSize:pending?1:0,tasks:pending?[{}]:[]})
   }
  })
  await assert.rejects(h.run())
  assert.equal(h.steps.filter(x=>x==='POST /v1/trial').length,1)
  assert.equal(h.steps.includes('DELETE /v1/trial'),!pending)
 }
 const refused=lab(t,step=>{if(step==='POST /v1/trial')return Response.json({},{status:409})})
 await assert.rejects(refused.run())
 assert.equal(refused.steps.at(-1),'POST /v1/trial')
})
test('individually valid records from two workspaces cannot be paired or relabeled',async t=>{
 const a=lab(t),b=lab(t)
 await a.run();await b.run()
 const f=join(a.root,'cancel.json'),bfile=join(b.root,'cancel.json')
 const original=readFileSync(f,'utf8')
 writeFileSync(f,readFileSync(bfile))
 assert.throws(()=>review(a.root,a.pin))
 writeFileSync(f,original.replace('"status":','"st\\u0061tus":{},"status":'))
 assert.throws(()=>review(a.root,a.pin))
 writeFileSync(f,original)
 const codes=join(a.root,'original.json')
 const {complete,cancel}=JSON.parse(readFileSync(codes))
 writeFileSync(codes,JSON.stringify({complete:cancel,cancel:complete}))
 assert.throws(()=>review(a.root,a.pin))
})
