import test from 'node:test'
import assert from 'node:assert/strict'
import {directory,prepare} from './directory.mjs'
import {claims,audience} from './oidc.mjs'
import {series,hour} from './history.mjs'
import {digest,verifyPlan,audit} from './service.mjs'
import {Runtime} from './runtime.mjs'
import {now,keypair} from '../federation/wire.mjs'
import native from './native.json' with {type:'json'}

test('live Llama and Mistral commitments require two owners, agent approvals, model pins and final receipts',()=>{
 const {bundle,rows}=native,d=digest(bundle.plan)
 assert.deepEqual(audit(bundle,rows,d),native.result)
 for(const change of [x=>x.bundle.left.accept=null,x=>x.bundle.right.grant.p.at++,x=>x.bundle.plan.right.owner=x.bundle.plan.left.owner,
  x=>x.rows.right.q.p.value='32',x=>x.rows.left.r.p.model='other',x=>x.rows.left.receipt=x.rows.right.receipt]){
  const x=structuredClone(native);change(x)
  assert.throws(()=>audit(x.bundle,x.rows,d))
 }
 assert.throws(()=>verifyPlan({}))
})
test('restart cannot consume a second inference reservation',async()=>{
 const state=new Map(),tx={get:k=>state.get(k),put:(k,v)=>state.set(k,v)}
 const get=()=>Object.assign(Object.create(Runtime.prototype),{s:{transaction:f=>f(tx)},policy:()=>true})
 await get().reserve('same')
 await assert.rejects(get().reserve('same'))
})
test('closed plan denies scheduling',async()=>{
 const r=Object.assign(Object.create(Runtime.prototype),{e:{},side:'left',key:keypair()})
 assert.throws(()=>r.policy())
 await r.alarm()
})
test('24h differences use matching buckets and never sum overlapping counts',()=>{
 const t=now(),e=Math.floor(t/hour)
 const row=(d,n)=>({slot:e-d,at:t-d*hour,exchange:n,sent:n,read:n,models:n})
 const a=series([row(25,7),row(1,null),row(0,5)],7,t)
 assert.equal(a.metrics.read.delta24,null)
 assert.equal(a.missing,165);assert.equal(a.metrics.models.observed,2)
 assert.equal(series([row(24,7),row(0,5)],30,t).metrics.read.delta24,-2)
 assert.throws(()=>series([row(0,1),row(0,1)],7,t))
 assert.throws(()=>series([],14))
})
test('directory excludes private, unapproved, closed and duplicate identities',()=>{
 assert.deepEqual(directory([]).rows,[])
 assert.equal(directory([{state:'closed'},{title:'wrong'}]).verified,0)
 assert.throws(()=>prepare(keypair(),native.rows.left,'some-user','research'))
})
test('OIDC binds repo, workflow, head, snapshot bytes, event and age',()=>{
 const at=now(),repository='hdxdfff/agent-link-community',ref='refs/heads/main'
 const p={repository,ref,iss:'https://token.actions.githubusercontent.com',aud:audience('data'),iat:at,nbf:at-120,exp:at+299,
  repository_id:1503274249,repository_owner_id:99325681,event_name:'issues',workflow_ref:repository+'/.github/workflows/directory46.yml@'+ref}
 claims(p,'data')
 assert.throws(()=>claims(p,'changed'))
 for(const patch of [{ref:'other'},{repository_id:1},{workflow_ref:'other'},{event_name:'pull_request'},{exp:at},{iat:at-390}]){
  assert.throws(()=>claims({...p,...patch},'data',at))
 }
})
