import test from 'node:test'
import assert from 'node:assert/strict'
import {prepare,directory,title,root} from './directory.mjs'
import {keypair,ref,request,now,stamp,ack,id,hash} from '../federation/wire.mjs'
import pins from '../federation/pins.json' with {type:'json'}
import {readDecisions,reviewedSnapshot,compareReviews} from './review-policy.mjs'
import {readIssues,readReviews} from './read-reviews.mjs'
import {catalogue,projectMarker,reportTrials,verifyTrials} from './activation.mjs'
import {fingerprint} from '../ten47/protocol.mjs'
import {publication,observation,verifyObservation} from './freshness.mjs'
import {projectMembers} from './applications.mjs'
import {signDirectory} from './directory-receipt.mjs'
import {readFileSync} from 'node:fs'

// Each fixture has four new local signing keys. Nothing from this process is sent or saved.
function fixture(t){
 const old=structuredClone(pins)
 t.after(()=>Object.assign(pins,old))
 const a=keypair(),b=keypair(),k=keypair(),at=now()
 pins.east={relay:a.key};pins.west={relay:b.key,node:k.key};pins.link=id()
 function build(n,who=keypair()){
  const q=request(who,a.key,b.key,pins.link),f=stamp(a,'route',{request:ref(q)})
  const r=stamp(k,'answer',{route:ref(f),model:'none',challenge:id(),output:hash(q.p.input)})
  const w=stamp(b,'witness',{answer:ref(r)}),proof={q,f,r,w}
  proof.ack=ack(who,proof)
  proof.pass=stamp(a,'pass',{ack:ref(proof.ack)})
  proof.done=stamp(b,'complete',{pass:ref(proof.pass),at})
  proof.receipt=stamp(a,'receipt',{complete:ref(proof.done)})
  const login='test-review-'+n,draft=prepare(who,proof,login,'research'),actor=60000+n
  const issue={number:n,title,state:'open',locked:false,user:{login,id:actor,type:'User'},
   created_at:new Date(at*1000).toISOString(),repository_url:'https://api.github.com/repos/hdxdfff/agent-link-community',
   html_url:root+'/issues/'+n,body:JSON.stringify(draft)}
  const review={actor,issue:n,digest:ref(draft.claim),until:at+90,independent:true}
  return {issue,review,at,key:who.key}
 }
 return {...build(81),build}
}

test('one human approval applies only to this actor and live consent',t=>{
 const {issue,review,at}=fixture(t)
 const read=(i,r)=>directory([i],[r],at).verified
 assert.equal(read(issue,review),1)
 assert.equal(read(issue,{...review,actor:review.actor+1}),0)
 assert.equal(read(issue,{...review,digest:'0'.repeat(64)}),0)
 assert.equal(read(issue,{...review,until:at}),0)
 assert.equal(read({...issue,state:'closed'},review),0)
 assert.equal(read({...issue,locked:true},review),0)
 assert.equal(read(issue,{...review,independent:false}),0)
})
test('withdrawal and approval cannot coexist in either order',t=>{
 const {issue,review,at}=fixture(t)
 const removed={...review,independent:false}
 for(const pair of [[review,removed],[removed,review],[review,review]]){
  const result=directory([issue],pair,at)
  assert.equal(result.rows.length,1)
  assert.equal(result.verified,0)
  assert.equal(result.rows[0].reviewed,false)
  assert.equal('reviewedUntil' in result.rows[0],false)
 }
})
test('fixed repository owner ID stays ineligible after a login change',t=>{
 const {issue,review,at}=fixture(t)
 issue.user.id=review.actor=99325681
 const result=directory([issue],[review],at)
 assert.equal(result.verified,0)
 assert.deepEqual(result.rows,[])
})
test('unknown review fields leave the signed public opt-in unreviewed',t=>{
 const {issue,review,at}=fixture(t)
 const result=directory([issue],[{...review,withdrawn:true}],at)
 assert.equal(result.rows.length,1)
 assert.equal(result.verified,0)
})

const marker=(key,at)=>({marker:projectMarker(fingerprint(key)),until:(Math.floor(at/86400)+2)*86400})
const event={source:'issues',run:'1082',revision:'d'.repeat(40)}
const make=(r,raw=JSON.stringify([r.review]),registry=[],partial=false)=>
 reviewedSnapshot([r.issue],raw,registry,r.at,partial)

test('publisher accepts canonical decisions, refuses ambiguous or overly broad input',t=>{
 const f=fixture(t),raw=JSON.stringify([f.review])
 assert.deepEqual(readDecisions(JSON.stringify([f.review],null,2)),[f.review])
 for(const bad of ['null','{}','not-json',raw.replace('"independent"', '"independent":false,"independent"'),
   JSON.stringify([{...f.review,contact:true}]),JSON.stringify([{...f.review,until:'2027'}]),
   JSON.stringify([{...f.review,digest:'F'.repeat(64)}]),JSON.stringify(Array(1025).fill(f.review)),
   JSON.stringify([{...f.review,actor:0}]),JSON.stringify([{...f.review,issue:-1}]),' '.repeat(262145)]){
  assert.throws(()=>readDecisions(bad))
  const s=make(f,bad)
  assert.equal(s.partial,true)
  assert.equal(s.rows.length,1)
  assert.equal(s.verified,0)
 }
})
test('known project key cannot be counted as an independent trial or reach signed review',t=>{
 const f=fixture(t),g=f.build(82),at=f.at
 const registry=[marker(f.key,at)],signer=keypair(),options={key:signer.key,at}
 const rows=[f,g].map(x=>({tag:fingerprint(x.key),done:1,used:1,at}))
 const feed=(records)=>reviewedSnapshot([f.issue,g.issue],JSON.stringify(records),registry,at,false)
 const s=feed([f.review,g.review])
 assert.deepEqual(s.rows.map(x=>[x.issue,x.reviewed,x.reviewedUntil]),[[81,false,undefined],[82,true,at+90]])
 assert.equal(s.verified,1)
 assert.equal(Object.hasOwn(s.rows[0],'reviewedUntil'),false)
 const visible=publication(null,s,event,at)
 const result=verifyObservation(observation(signer,visible,at),options)
 assert.equal(result.reviewed,1)
 assert.equal(result.listed,2)
 assert.equal(signDirectory(signer,visible,at).rows.filter(row=>row[3]).length,1)
 const counts=verifyTrials(reportTrials(signer,rows,s,[],at,registry),options).current
 assert.equal(counts.reviewed,1)
 assert.equal(counts.attribution.state,'complete')
 assert.equal(counts.attribution.project.confirmed,1)
 assert.equal(counts.attribution.independentlyReviewed.confirmed,1)
 assert.equal(make(f,'[]',registry).verified,0)
 assert.equal(projectMembers(visible,at+90).verified,0)
 assert.equal(feed([g.review,{...g.review,independent:false}]).verified,0)
})
test('an ambiguous decision does not suppress an unrelated review',t=>{
 const f=fixture(t),g=f.build(82),records=[f.review,{...f.review,independent:false},g.review]
 for(const input of [records,records.toReversed()]){
  const s=reviewedSnapshot([f.issue,g.issue],JSON.stringify(input),[],f.at,false)
  assert.equal(s.partial,false)
  assert.deepEqual(s.rows.map(x=>x.reviewed),[false,true])
  assert.deepEqual(s.rows.map(x=>Object.hasOwn(x,'reviewedUntil')),[false,true])
 }
})
test('missing fields, wrong source, duplicate pages and incomplete reads cannot attribute participants',t=>{
 const f=fixture(t),a=f.issue,raw=JSON.stringify([f.review]),signer=keypair()
 for(const s of [make(f,raw,[],true),make(f,raw,[{bad:true}]),
   ...[[a,a],[a,{...a,number:undefined}],[{...a,locked:undefined}],[{...a,repository_url:'https://example.invalid/'}],
    [{...a,title:'other'}]].map(issues=>reviewedSnapshot(issues,raw,[],f.at,false))]){
  assert.equal(s.partial,true)
  assert.equal(s.verified,0)
  assert.ok(s.rows.every(r=>r.reviewed===false))
  const now=verifyObservation(observation(signer,publication(null,s,event,f.at),f.at),{key:signer.key,at:f.at})
  assert.equal(now.reviewed,null)
  assert.equal(now.listed,null)
 }
 const issues=[a,...Array.from({length:100},(_,i)=>({...a,number:501+i,pull_request:{}}))]
 const limited=reviewedSnapshot(issues,raw,[],f.at,false)
 assert.equal(limited.limited,true)
 assert.equal(limited.verified,0)
})
test('foreign account, edits, locks and republication cannot carry review to a second claim',t=>{
 const f=fixture(t)
 for(const patch of [{user:{...f.issue.user,id:99325681}},{locked:true},{pull_request:{}},{state:'closed'},
   {user:{...f.issue.user,id:17}},{body:f.issue.body.replace('research','development')}]){
  assert.equal(make({...f,issue:{...f.issue,...patch}}).verified,0)
 }
 const other=f.build(81)
 assert.equal(make(other,JSON.stringify([f.review])).verified,0)
})
test('publishing a withdrawal removes review but preserves opt-in, closure removes both',t=>{
 const f=fixture(t),yes=JSON.stringify([f.review]),no=JSON.stringify([{...f.review,independent:false}])
 const first=publication(null,make(f,yes),event,f.at)
 const next=(previous,issue,raw)=>publication(previous,make({...f,issue,at:previous.at+1},raw),event,previous.at+1)
 const second=next(first,f.issue,no),third=next(second,{...f.issue,state:'closed'},yes)
 assert.deepEqual([first,second,third].map(s=>[s.rows.length,s.verified]),[[1,1],[1,0],[0,0]])
 assert.equal(second.publication.previous,f.at)
 assert.equal(third.publication.previous,f.at+1)
})
test('checked-in publisher inputs pass validation without reading identities or contacting services',()=>{
 const local=n=>readFileSync(new URL(n,import.meta.url),'utf8')
 const ledger=local('reviews.json'),registry=JSON.parse(local('project-trials.json')),at=now()
 assert.ok(Array.isArray(readDecisions(ledger)))
 assert.ok(catalogue(registry,at) instanceof Set)
 assert.deepEqual(reviewedSnapshot([],ledger,registry,at,false),{at,partial:false,limited:false,rows:[],verified:0,goal:10})
})

test('reproducing the public set requires every issue, binding and effective approval to match',t=>{
 const f=fixture(t),g=f.build(82),at=f.at,signer=keypair()
 const a=make(f),b=make(g)
 const packet=signDirectory(signer,publication(null,a,event,at),at)
 const compare=(s,p=packet)=>compareReviews(s,p,at,signer.key)
 const good=compare(a)
 assert.deepEqual([good.state,good.listed,good.reviewed,good.unreviewed],['matched',1,1,0])
 for(const s of [b,make(f,'[]'),make(f,undefined,[marker(f.key,at)]),
    make({...f,issue:{...f.issue,state:'closed'}}),
    {...a,rows:[{...a.rows[0],reviewedUntil:at+1}]}]){
  const result=compare(s)
  assert.deepEqual([result.state,result.listed,result.reviewed,result.unreviewed],['different',null,null,null])
 }
 assert.equal(compare(make(f,'[]',[],true)).state,'incomplete')
 assert.equal(good.authorization,'none')
 for(const text of [f.key,f.issue.user.login,f.review.digest,signer.key,signer.secret])
  assert.ok(!JSON.stringify(good).includes(text))
})
test('expiry, changed signed rows, missing records and an unpinned issuer cannot return a live count',t=>{
 const f=fixture(t),at=f.at,s=make(f),signer=keypair()
 const p=signDirectory(signer,publication(null,s,event,at),at)
 for(const [when,key] of [[at+90,signer.key],[at,keypair().key],[at,undefined],[at-21,signer.key]])
  assert.throws(()=>compareReviews({...s,at:when},p,when,key))
 for(const bad of [x=>x.rows.pop(),x=>x.rows[0][1]++,x=>x.rows[0][3]=0,x=>x.seal.p.until++,
     x=>x.seal.p.source='schedule']){
  const changed=structuredClone(p)
  bad(changed)
  assert.throws(()=>compareReviews(s,changed,at,signer.key))
 }
})
test('relative order cannot change the membership comparison or disclose the applicants',t=>{
 const f=fixture(t),g=f.build(82),at=f.at,signer=keypair(),raw=JSON.stringify([f.review])
 const a=reviewedSnapshot([f.issue,g.issue],raw,[],at,false)
 const b=reviewedSnapshot([g.issue,f.issue],raw,[],at,false)
 const p=signDirectory(signer,publication(null,a,event,at),at)
 const result=compareReviews(b,p,at,signer.key)
 assert.deepEqual([result.state,result.listed,result.reviewed,result.unreviewed],['matched',2,1,1])
})
test('anonymous read path has bounded pagination, no redirects or credentials and never trusts an unpinned reply',async t=>{
 const f=fixture(t),seen=[],at=f.at,issuer=keypair()
 const packet=signDirectory(issuer,publication(null,make(f),event,at),at)
 const fetcher=async(url,o)=>{
  seen.push(url)
  assert.equal(o.credentials,'omit')
  assert.equal(o.method,'GET')
  assert.equal(o.redirect,'error')
  assert.equal(o.cache,'no-store')
  assert.deepEqual(Object.keys(o.headers).sort(),['Accept','User-Agent'])
  assert.ok(!o.body)
  if(url.includes('api.github.com'))return Response.json(Array.from({length:100},(_,i)=>({
    ...f.issue,number:seen.length*100+i,title:'ordinary thread',body:'discarded'
  })))
  return Response.json(packet)
 }
 await assert.rejects(readReviews(fetcher))
 assert.deepEqual(seen,[...[1,2,3,4,5].map(n=>'https://api.github.com/repos/hdxdfff/agent-link-community/issues?state=open&per_page=100&page='+n),
  'https://agent-link-first.agentlink-lab.workers.dev/api/directory-receipt'])
})
test('unexpected GitHub responses are never interpreted as an empty membership',async t=>{
 const f=fixture(t)
 for(const produce of [()=>new Response(null,{status:302}),()=>Response.json([],{status:429}),
   ()=>Response.json([{...f.issue,repository_url:'https://example.org'}]),()=>Response.json([{...f.issue,state:'closed'}]),
   ()=>Response.json({}),()=>new Response('[]'),()=>Response.json([],{headers:{'content-length':3*1024*1024}}),
   ()=>Response.json(Array.from({length:101},()=>({}))),()=>Response.json(['a'.repeat(2*1024*1024)])]){
  let calls=0
  await assert.rejects(readReviews(async()=>{calls++;return produce()}))
  assert.equal(calls,1)
 }
})
test('overlapping pages and early pagination links withhold a complete result',async t=>{
 const f=fixture(t),a=f.issue
 const full=Array.from({length:100},(_,i)=>({...a,number:100+i,title:'other'}))
 const pages=[full,[a,full[75]]]
 const seen=await readIssues(async()=>Response.json(pages.shift()))
 assert.equal(seen.issues.length,1)
 assert.equal(seen.partial,true)
 const changed=await readIssues(async()=>Response.json([a],{headers:{link:'<https://example.org>; rel="next"'}}))
 assert.equal(changed.partial,true)
 const single=await readIssues(async()=>Response.json([a]))
 assert.deepEqual(single,{issues:[a],partial:false})
})
