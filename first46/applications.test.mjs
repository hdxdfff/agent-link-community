import test from 'node:test'
import assert from 'node:assert/strict'
import {Applications,projectMembers} from './applications.mjs'
import {History} from './worker.mjs'
import {directory,prepare,root,title} from './directory.mjs'
import {keypair,ref,request,now,stamp,ack,id,hash} from '../federation/wire.mjs'
import pins from '../federation/pins.json' with {type:'json'}

function claim(t){
 const old=structuredClone(pins)
 t.after(()=>Object.assign(pins,old))
 const east=keypair(),west=keypair(),node=keypair(),agent=keypair()
 pins.east={relay:east.key};pins.west={relay:west.key,node:node.key};pins.link=id()
 const q=request(agent,east.key,west.key,pins.link)
 const f=stamp(east,'route',{request:ref(q)})
 const r=stamp(node,'answer',{route:ref(f),model:'none',challenge:id(),output:hash(q.p.input)})
 const w=stamp(west,'witness',{answer:ref(r)})
 const proof={q,f,r,w}
 proof.ack=ack(agent,proof)
 proof.pass=stamp(east,'pass',{ack:ref(proof.ack)})
 proof.done=stamp(west,'complete',{pass:ref(proof.pass),at:now()})
 proof.receipt=stamp(east,'receipt',{complete:ref(proof.done)})
 const entry=prepare(agent,proof,'lab-test','operations')
 const issue={repository_url:'https://api.github.com/repos/hdxdfff/agent-link-community',number:42,
  title,state:'open',locked:false,user:{login:'lab-test',type:'User',id:965},
  created_at:new Date().toISOString(),html_url:root+'/issues/42',body:JSON.stringify(entry,null,2)}
 return {issue,digest:ref(entry.claim),at:entry.claim.p.at}
}

function setup(t,fetch){
 const data=new Map(),writes=[]
 const store={get:k=>data.get(k),put:(k,value)=>{data.set(k,value);writes.push(k)}}
 const requests=t.mock.method(globalThis,'fetch',fetch)
 return {app:new Applications(store),store,data,writes,requests}
}
test('an independent review expires on read even during a valid matching snapshot',t=>{
 const {issue,at,digest}=claim(t)
 const review={actor:issue.user.id,issue:42,digest,until:at+60,independent:true}
 const snap={...directory([issue],[review],at),at,partial:false,limited:false}
 const before=projectMembers(snap,at+59)
 assert.equal(before.verified,1)
 assert.equal(before.validUntil,at+60)
 assert.equal(projectMembers(snap,at+60).validUntil,at+7201)
 assert.equal(projectMembers({...snap,rows:[{...snap.rows[0],expires:at+90}]},at+60).validUntil,at+90)
 assert.equal(before.rows[0].reviewed,true)
 assert.ok(!('reviewedUntil' in before.rows[0]))
 assert.equal(projectMembers(snap,at+60).verified,0)
 assert.equal(projectMembers(snap,at+60).rows[0].reviewed,false)
 assert.equal(snap.rows[0].reviewed,true)
 assert.deepEqual(projectMembers(snap,at+7201),{available:false})
 delete snap.rows[0].reviewedUntil
 assert.equal(projectMembers(snap,at).verified,0)
})
test('public preview can never create a directory member or raise the reviewed count',async t=>{
 const {issue,at,digest}=claim(t)
 const {app,store,data,writes,requests}=setup(t,async(url,o)=>{
  assert.equal(url,'https://api.github.com/repositories/1503274249/issues?state=open&sort=created&direction=desc&per_page=25&page=1')
  assert.equal(o.redirect,'manual')
  assert.equal(o.method,'GET')
  assert.deepEqual(Object.keys(o.headers).sort(),['Accept','Cache-Control','User-Agent'])
  assert.ok(!o.body)
  return Response.json([issue,{...issue,body:'discarded non-claim content',title:'other'}])
 })
 const values=await Promise.all(Array.from({length:5},()=>app.read()))
 const result=values[0]
 assert.equal(result.available,true)
 assert.equal(result.rows.length,1)
 assert.equal(result.rows[0].digest,digest)
 assert.equal(result.source,'public-issues')
 assert.ok(!('verified' in result))
 assert.deepEqual(Object.keys(result.rows[0]).sort(),['digest','expires','issue','key','login','role'])
 for(const val of values)assert.deepEqual(val,result)
 assert.deepEqual(await app.read(),result)
 assert.equal(requests.mock.callCount(),1)
 assert.deepEqual(writes,['public-applications52'])
 assert.ok(!JSON.stringify(data.get(writes[0])).includes('discarded'))
 const expired={at:at-7300,rows:[{...result.rows[0],reviewed:true,reviewedUntil:at+8000}]}
 data.set('directory',expired)
 assert.deepEqual(await History.prototype.members.call({s:store}),{available:false})
 const actual={s:store,identity:keypair(),applications:app,members:History.prototype.members}
 const response=await History.prototype.fetch.call(actual,new Request('https://example.invalid/api/agents'))
 assert.deepEqual((await response.json()).members,{available:false})
 const page=await History.prototype.fetch.call(actual,new Request('https://example.invalid/api/applications'))
 assert.deepEqual(await page.json(),result)
 assert.equal(data.get('directory'),expired)
})
test('each application needs an active public consent and an unambiguous signed body',async t=>{
 const {issue}=claim(t)
 const rejected=[
  {locked:true},{state:'closed'},{pull_request:{}},{user:{...issue.user,login:'other'}},
  {html_url:root+'/issues/9'},{body:issue.body.replace('operations','research')},
  {body:'{"proof":{},'+issue.body.slice(1)},{body:issue.body.replace('"proof"', '"\\u0070roof"')},
  {body:JSON.stringify({private:'private',...JSON.parse(issue.body)})}
 ].map(patch=>({...issue,...patch}))
 const {app}=setup(t,async()=>Response.json(rejected))
 const result=await app.read()
 assert.ok(result.available)
 assert.deepEqual(result.rows,[])
})
test('bad HTTP response, redirects, size errors and unrelated data fail closed and are rate bounded',async t=>{
 const {issue}=claim(t)
 const large='X'.repeat(512*1024+1)
 let getResult
 const {app,data,requests}=setup(t,async()=>getResult())
 let n=0
 for(getResult of [
  ()=>{throw Error('offline')},()=>Response.redirect('https://example.invalid',307),()=>new Response(null,{status:429}),
  ()=>new Response('[]'),()=>new Response(large,{headers:{'Content-Type':'application/json'}}),
  ()=>Response.json([{...issue,repository_url:'https://example.invalid/other'}]),
  ()=>Response.json(Array.from({length:26},()=>issue))]){
   data.clear()
   assert.equal((await app.read()).available,false)
   assert.equal((await app.read()).available,false)
   assert.equal(requests.mock.callCount(),++n)
 }
})
test('cached rows expire immediately and a failed refresh does not serve withdrawn content',async t=>{
 const {issue}=claim(t)
 let up=true
 const {app,data}=setup(t,async()=>up?Response.json([issue],{headers:{Link:'<https://example.invalid>; rel="next"'}}):Response.error())
 const first=await app.read()
 assert.ok(first.partial)
 assert.equal(first.rows.length,1)
 const value=data.get('public-applications52')
 value.rows[0].expires=now()
 assert.equal((await app.read()).rows.length,0)
 value.rows[0].expires=now()+600
 value.at=now()-300
 up=false
 assert.equal((await app.read()).available,false)
})

test('public API cooldown honors rate limits, retains no error body and makes no retry',async t=>{
 const until=now()+1300
 const {app,requests,data}=setup(t,async()=>new Response('private error text',{status:403,
  headers:{'x-ratelimit-remaining':'0','x-ratelimit-reset':String(until),'retry-after':'380'}}))
 const result=await app.read()
 assert.deepEqual(result,{available:false,reason:'rate-limit',retryAt:until+1})
 const value=data.get('public-applications52')
 assert.doesNotMatch(JSON.stringify(value),/private error/)
 value.at-=600
 assert.deepEqual(await app.read(),result)
 assert.equal(requests.mock.callCount(),1)
})
test('unrecognized object paths never fall through to the history collector',async()=>{
 const r=await History.prototype.fetch.call({},new Request('https://example.invalid/api/unknown'))
 assert.equal(r.status,404)
})
