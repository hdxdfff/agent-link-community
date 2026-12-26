import test from 'node:test'
import assert from 'node:assert/strict'
import {prepare,directory,root,title} from '../first46/directory.mjs'
import {keypair,ref,request,now,stamp,ack,id,hash} from '../federation/wire.mjs'
import pins from '../federation/pins.json' with {type:'json'}
import {reviewClaim,observation,validLogin} from './listing.mjs'
import {directoryStatus} from './first-link.mjs'
import sample from './example.json' with {type:'json'}

function setup(t){
  const original=structuredClone(pins)
  t.after(()=>Object.assign(pins,original))
  const a=keypair(),b=keypair(),k=keypair(),agent=keypair()
  pins.east={relay:a.key};pins.west={relay:b.key,node:k.key};pins.link=id()
  const q=request(agent,a.key,b.key,pins.link)
  const f=stamp(a,'route',{request:ref(q)})
  const r=stamp(k,'answer',{route:ref(f),model:'none',challenge:id(),output:hash(q.p.input)})
  const w=stamp(b,'witness',{answer:ref(r)}),proof={q,f,r,w}
  proof.ack=ack(agent,proof)
  proof.pass=stamp(a,'pass',{ack:ref(proof.ack)})
  proof.done=stamp(b,'complete',{pass:ref(proof.pass),at:now()})
  proof.receipt=stamp(a,'receipt',{complete:ref(proof.done)})
  const login='local-test'
  const draft=prepare(agent,proof,login,'messaging'),at=draft.claim.p.at
  const local=reviewClaim(proof,draft,login,at)
  const issue={title,state:'open',number:27,html_url:root+'/issues/27',body:JSON.stringify(draft),
    user:{type:'User',id:35,login},created_at:new Date(at*1000).toISOString()}
  const snapshot={at,members:{at,available:true,partial:false,...directory([issue],[],at)}}
  return {at,agent,login,draft,proof,local,issue,snapshot}
}

test('draft matches eight signed messages and the declared GitHub login, with explicit age limits',t=>{
  const {at,agent,login,draft,proof,local}=setup(t)
  assert.equal(local.writes,0)
  assert.equal(local.issueTitle,title)
  assert.equal(local.agentKey,agent.key)
  assert.ok(!local.newIssue.includes(login))
  assert.ok(!local.newIssue.includes(agent.key))
  assert.equal(reviewClaim(proof,draft,login,at+1800).posting,'ready')
  assert.equal(reviewClaim(proof,draft,login,at+1801).posting,'window-closed')
  assert.equal(reviewClaim(proof,draft,login,at+30*86400).posting,'expired')
  assert.equal(reviewClaim(proof,prepare(agent,proof,'HDXdfff','messaging'),'HDXdfff').posting,'project-excluded')
  assert.throws(()=>reviewClaim(proof,draft,login.toUpperCase()))
  assert.throws(()=>reviewClaim(proof,draft,login,at-61))
  assert.throws(()=>reviewClaim({...proof,q:sample.input.proof.q},draft,login))
  const changed=structuredClone(draft)
  changed.claim.p.role='research'
  assert.throws(()=>reviewClaim(proof,changed,login))
  for(const invalid of ['abc-','-abc','a--b','','@me','a/b','a'.repeat(40)])assert.ok(!validLogin(invalid))
})
test('genuine directory projection separates listed, reviewed and a missing record',t=>{
  const {at,local,snapshot,issue}=setup(t)
  const m=snapshot.members
  assert.equal(observation(local,snapshot,at).state,'listed-unreviewed')
  const review={issue:issue.number,digest:local.claimId,actor:35,until:at+3600,independent:true}
  Object.assign(m,directory([issue],[review],at))
  const published=observation(local,snapshot,at)
  assert.equal(published.state,'listed-reviewed')
  assert.equal(published.issue,issue.html_url)
  m.rows[0].key=keypair().key
  assert.equal(observation(local,snapshot,at).state,'different-record')
  m.rows=[]
  assert.equal(observation(local,snapshot,at).state,'not-observed')
  m.at=at-1
  assert.equal(observation(local,snapshot,at).state,'awaiting-refresh')
})
test('a stale, ambiguous or incomplete directory never confirms a publication',t=>{
  const {at,local,snapshot}=setup(t)
  const row=snapshot.members.rows[0]
  for(const patch of [{at:at-7201},{partial:true},{available:false},{rows:[row,row]},
    {rows:[{...row,reviewed:1}]},{rows:[{...row,issue:'27'}]},{rows:[null]}]){
    const members={...snapshot.members,...patch}
    assert.equal(observation(local,{at,members},at).state,'unknown')
  }
  assert.equal(observation(local,snapshot,at+121).state,'unknown')
  assert.equal(observation(local,snapshot,at-121).state,'unknown')
})
test('status checks both local files before any network request',async t=>{
  let calls=0
  t.mock.method(globalThis,'fetch',async()=>{calls++;throw Error('no network')})
  await assert.rejects(directoryStatus(sample,{proof:sample.input.proof,claim:sample.input.call},'test'))
  await assert.rejects(directoryStatus(sample,{},'test'))
  assert.equal(calls,0)
})
