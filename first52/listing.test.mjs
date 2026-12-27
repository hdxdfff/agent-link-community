import test from 'node:test'
import assert from 'node:assert/strict'
import {prepare,directory,root,title} from '../first46/directory.mjs'
import {keypair,ref,request,now,stamp,ack,id,hash} from '../federation/wire.mjs'
import pins from '../federation/pins.json' with {type:'json'}
import {reviewClaim,observation,validLogin,issueLookup,issueNumber,issueObservation,instant} from './listing.mjs'
import {directoryStatus,issueStatus} from './first-link.mjs'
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
function one(t){
 const x=setup(t)
 Object.assign(x.issue,{repository_url:'https://api.github.com/repos/hdxdfff/agent-link-community',
    locked:false,created_at:instant(x.at)})
 const get=(edit={},at=x.at)=>issueObservation(x.local,x.draft,'27',{...x.issue,...edit},at)
 return {...x,get}
}
test('a matching issue verifies the submitted draft without conferring directory membership',t=>{
 const {get,issue,at,draft}=one(t)
 const v=get({body:JSON.stringify(draft,null,2).replaceAll('\n','\r\n')})
 assert.deepEqual(v,{state:'issue-matches',issue:issue.html_url,source:'github-https',directory:'not-checked',authorization:'none'})
 assert.equal(get({locked:true}).state,'locked')
 assert.equal(get({state:'closed'}).state,'closed')
 assert.equal(get({created_at:instant(at+1800)},at+1800).state,'issue-matches')
 assert.equal(get({created_at:instant(at+1801)},at+1801).state,'outside-window')
 assert.equal(get({created_at:instant(at-61)}).state,'outside-window')
 assert.equal(get({},at+30*86400).state,'expired')
})
test('wrong repository, account, body, number or ambiguous shape cannot confirm a submission',t=>{
 const {get,issue,at}=one(t)
 for(const edit of [{number:28},{repository_url:root},{html_url:root+'/issues/28'},{pull_request:{}},
    {user:{...issue.user,id:false}},{locked:0},{created_at:'bad'},{created_at:instant(at+61)}]){
  assert.equal(get(edit).state,'unknown')
 }
 for(const edit of [{user:{...issue.user,login:'Other'}},{user:{...issue.user,type:'Bot'}},{title:title+' '},
   {body:issue.body.replace('messaging','operations')},{body:'{"claim":{},'+issue.body.slice(1)},
   {body:issue.body.replace('messaging','\\u006dessaging')},{body:'x'.repeat(6500)}]){
  assert.equal(get(edit).state,'different-record')
 }
})
test('an issue check is one fixed GET without cookies, redirects, authorization, local proof or retries',async t=>{
 const {issue,draft,local,login}=one(t)
 const prior=global.fetch
 t.after(()=>{global.fetch=prior})
 let seen=0,status=200
 global.fetch=async (url,o)=>{
  seen++
  assert.equal(url,'https://api.github.com/repos/hdxdfff/agent-link-community/issues/27')
  assert.deepEqual([o.credentials,o.method,o.redirect,o.body],['omit','GET','error',undefined])
  assert.deepEqual(Object.keys(o.headers).sort(),['Accept','User-Agent'])
  return Response.json(issue,{status})
 }
 for(const bad of [27,'-1','0','27.0','27/','1?x','27\n','01','4'.repeat(11),'https://example.net']){
  assert.equal(issueNumber(bad),false)
  await assert.rejects(issueStatus(sample,draft,login,bad))
 }
 await assert.rejects(issueStatus(sample,draft,login,'27'))
 assert.equal(seen,0)
 for(status of [200,301,403,404,429,503]){
  const check=await issueLookup(local,draft,'27',r=>r.json())
  assert.equal(check.issue.http,status)
  assert.equal(check.issue.state,status===200?'issue-matches':'unknown')
 }
 assert.equal(seen,6)
})

import {signDirectory,receiptURL} from '../first46/directory-receipt.mjs'
import {publication} from '../first46/freshness.mjs'
import {checkDirectory,captureDirectory} from './first-link.mjs'
import {summarize,optionalListing} from './listing-receipt.mjs'

function archive(t){
 const {login,draft,issue,at,local}=setup(t)
 const signer=keypair()
 const selected=optionalListing(draft,login)
 const candidate={actor:issue.user.id,issue:issue.number,digest:local.claimId,independent:true,until:at+10}
 function make(issues=[issue],reviews=[candidate],snap=at,issued=snap+1){
  const body={...directory(issues,reviews,snap),at:snap,limited:false,partial:false}
  const origin={source:'schedule',run:'27',revision:'f'.repeat(40)}
  return signDirectory(signer,publication(null,body,origin,snap),issued)
 }
 function status(packet){return summarize(packet,selected,false,signer.key)}
 return {selected,login,draft,issue,at,local,signer,candidate,make,status}
}
test('verify personal historical membership, review and lapse without the service text',t=>{
 const {selected,login,draft,issue,at,local,signer,candidate,make,status}=archive(t)
 const packet=make()
 const result=status(packet)
 assert.equal(result.stateAtObservation,'listed-reviewed')
 assert.equal(result.claimSignatures,9)
 assert.equal(result.historyOnly,true)
 assert.equal(result.issue,issue.html_url)
 assert.equal(result.reviewExpires,at+10)
 assert.equal(result.listingExpires,draft.claim.p.at+30*86400)
 assert.equal(result.authorization,'none')
 assert.equal(status(make([issue],[])).stateAtObservation,'listed-unreviewed')
 assert.equal(status(make([issue],[candidate],at,at+10)).stateAtObservation,'listed-unreviewed')
 assert.equal(status(make([],[],at-2)).stateAtObservation,'awaiting-refresh')
 assert.equal(status(make([],[])).stateAtObservation,'not-observed')
 assert.throws(()=>optionalListing(draft,login.toUpperCase()))
 assert.throws(()=>optionalListing({...draft,proof:sample.input.proof},login))
 assert.throws(()=>checkDirectory(packet,draft,login)) // the fixture issuer is not trusted in the shipped SDK
 assert.ok(!JSON.stringify(result).includes(local.agentKey))
 const different=summarize(packet,{...selected,tag:'a'.repeat(64)},false,signer.key)
 assert.equal(different.stateAtObservation,'not-observed')
})
test('no invalid claim reaches the network and the fixed GET cannot disclose the selected local claim',async t=>{
 const {login,draft,make}=archive(t)
 const calls=[]
 const mock=t.mock.method(globalThis,'fetch',async (url,opts)=>{
  calls.push({url,opts})
  return Response.json(make())
 })
 await assert.rejects(captureDirectory(draft,'bad--login'))
 await assert.rejects(captureDirectory(draft,'other'))
 await assert.rejects(captureDirectory(null,login))
 assert.equal(calls.length,0)
 await assert.rejects(captureDirectory(draft,login))
 assert.equal(calls.length,1)
 const {url,opts}=calls[0]
 assert.equal(url,receiptURL)
 assert.equal(opts.method,'GET')
 assert.equal(opts.credentials,'omit')
 assert.equal(opts.redirect,'error')
 assert.deepEqual(Object.keys(opts).sort(),['cache','credentials','method','redirect','signal'])
 for(const r of [new Response('{}',{status:503}),new Response('{}'),Response.json(['x'.repeat(32768)]),
     new Response('{"seal":1,"seal":1}',{headers:{'content-type':'application/json'}})]){
  mock.mock.mockImplementationOnce(async()=>r)
  await assert.rejects(captureDirectory())
 }
 assert.equal(calls.length,1)
})
