import assert from 'node:assert/strict'
import {test} from 'node:test'
import {track,explain} from './tracking.mjs'

const now=1798400000,repo='https://github.com/hdxdfff/agent-link-community'
const github=n=>repo+'/issues/'+n
const iso=n=>new Date(n*1000).toISOString()
const review={login:'synthetic-user',role:'operations',claimId:'c'.repeat(64),posting:'ready',
 agentKey:'k'.repeat(43),signedAt:iso(now-300),expires:iso(now-300+2592000)}
const match={login:review.login,key:review.agentKey,digest:review.claimId,role:review.role,
 issue:81,expires:Date.parse(review.expires)/1000,reviewed:false}

function fixture(){
 let time=now
 const log=[],state={directory:{at:now,members:{available:true,partial:false,at:now-20,validUntil:now+60,rows:[]}},
  preview:{available:true,source:'public-issues',at:now-20,partial:false,rows:[]},
  issue:{source:'github-https',issue:github(81),authorization:'none',directory:'not-checked',http:200,state:'issue-matches'},
  record:{review:{...review},pin:'9'.repeat(64),body:'sensitive-only-at-source',data:{},claim:{}}}
 const read=()=>structuredClone(state.record)
 const get=async path=>{
  log.push(path)
  assert(['/api/agents','/api/applications'].includes(path))
  const data=path==='/api/agents'?state.directory:state.preview
  if(data instanceof Error)throw data
  const snap={data:structuredClone(data),observedAt:time,validBefore:time+91}
  if(state.onRead)state.onRead(path)
  return snap
 }
 const sdk={issueStatus:async(data,claim,login,id)=>{
  log.push('github:'+id)
  assert.deepEqual([data,claim,login],[{},{},review.login])
  time+=state.delay||0
  if(state.duringIssue)state.duringIssue()
  if(state.issue instanceof Error)throw state.issue
  return {issue:structuredClone(state.issue)}
 }}
 const check=async id=>{
  log.length=0
  const result=await track(read,id,sdk,get,()=>time)
  assert.equal(result.authorization,'none')
  assert.equal(result.writes,0)
  assert.equal(result.currentGrantChecked,false)
  for(const text of [JSON.stringify(result),explain(result,true),explain(result,false)]){
   for(const s of [review.login,review.claimId,review.agentKey,state.record.pin,state.record.body])assert(!text.includes(s))
  }
  assert(log.length<=2)
  return result
 }
 return {state,check,log}
}

test('a lost issue number can be found locally without a query by identity or a direct GitHub request',async()=>{
 const {state,check,log}=fixture()
 state.preview.rows=[match]
 let r=await check()
 assert.equal(r.state,'preview-only')
 assert.equal(r.matchedIssue,81)
 assert.equal(r.github,'not-checked')
 assert.deepEqual(log,['/api/agents','/api/applications'])
 state.directory.members.rows=[match]
 r=await check()
 assert.equal(r.state,'directory-listed')
 assert.equal(r.directoryValidBefore,now+60)
 assert.deepEqual(log,['/api/agents'])
 state.directory.members.rows=[{...match,reviewed:true}]
 r=await check()
 assert.equal(r.state,'directory-reviewed')
 assert.equal(r.github,'not-checked')
 assert.equal((await check('81')).state,'reviewed')
 assert.deepEqual(log,['/api/agents','github:81'])
})
test('a matching issue, listing and independent review are three separate states',async()=>{
 const {state,check}=fixture()
 assert.equal((await check('81')).state,'issue-only')
 state.directory.members.rows=[match]
 assert.equal((await check('81')).state,'listed')
 state.directory.members.rows=[{...match,reviewed:true}]
 for(const issueState of ['closed','locked','outside-window','different-record']){
  state.issue.state=issueState
  assert.equal((await check('81')).state,issueState)
 }
 state.issue.state='issue-matches'
 state.directory.members.rows=[{...match,issue:82,reviewed:true}]
 const r=await check('81')
 assert.equal(r.state,'conflict')
 assert.equal(r.requestedIssue,81)
 assert.equal(r.matchedIssue,82)
})
test('a delay, partial or missing roster cannot extend an independent review',async()=>{
 for(const variation of ['delay','partial','missing','unavailable']){
  const {state,check}=fixture()
  state.directory.members.rows=[{...match,reviewed:true}]
  if(variation==='delay')state.delay=60
  if(variation==='partial')state.directory.members.partial=true
  if(variation==='missing')state.directory=new Error('no view')
  if(variation==='unavailable')state.directory.members.available=false
  const r=await check('81')
  assert.equal(r.directory,'unknown')
  assert.equal(r.directoryValidBefore,null)
  assert.equal(r.state,'issue-only')
 }
})
test('an unresolved direct read never claims a current two-source match',async()=>{
 for(const diff of [{source:'other'},{authorization:'write'},{http:404},{http:403},{issue:github(42)},new Error('timeout')]){
  const {state,check}=fixture()
  state.directory.members.rows=[{...match,reviewed:true}]
  state.issue=diff instanceof Error?diff:{...state.issue,...diff}
  const r=await check('81')
  assert.equal(r.state,'unconfirmed')
  assert.equal(r.github,'unknown')
  assert.equal(r.directory,'reviewed')
 }
})
test('unknown and partial previews differ from a valid empty observation and a future refresh',async()=>{
 const {state,check}=fixture()
 assert.equal((await check()).state,'not-seen')
 state.directory.members.at=now-420
 assert.equal((await check()).state,'awaiting-refresh')
 state.preview.partial=true
 assert.equal((await check()).state,'unconfirmed')
 state.preview={available:false,reason:'rate-limit',retryAt:now+15}
 let r=await check()
 assert.equal(r.state,'rate-limited')
 assert.equal(r.retryAt,now+15)
 for(const preview of [new Error('unverified'),{available:false},{...state.preview,retryAt:now-1}]){
  state.preview=preview
  assert.equal((await check()).state,'unconfirmed')
 }
})
test('another record cannot be substituted and the owner and expired trials receive no credit',async()=>{
 const {state,check,log}=fixture()
 state.directory.members.rows=[{...match,key:'f'.repeat(43)}]
 assert.equal((await check()).state,'conflict')
 assert.equal((await check('81')).state,'conflict')
 state.directory.members.rows=[]
 state.preview.rows=[{...match,digest:'f'.repeat(64)}]
 assert.equal((await check()).state,'conflict')
 for(const posting of ['project-excluded','expired']){
  state.record.review.posting=posting
  assert.equal((await check()).state,posting)
  assert.deepEqual(log,['/api/agents'])
 }
})
test('a changed local file stops the next GET or discards a late result, invalid issue numbers trigger no I/O',async()=>{
 const {state,check,log}=fixture()
 for(const wrong of ['0','01','1?body=leak','../1',1,null,'']){
  await assert.rejects(check(wrong),/read/)
  assert.deepEqual(log,[])
 }
 state.onRead=()=>{state.record.pin='d'.repeat(64)}
 await assert.rejects(check('81'),/read/)
 assert.deepEqual(log,['/api/agents'])
 delete state.onRead
 state.duringIssue=()=>{state.record.body+='!'}
 await assert.rejects(check('81'),/read/)
})
test('default transport uses two fixed anonymous GETs and rejects unsigned data without disclosing raw fields',async t=>{
 const requests=[]
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  requests.push([url,opts])
  return Response.json({members:{available:true,rows:[{...match,reviewed:true}]}})
 })
 const r=await track(()=>({review,pin:'x',body:'never send this'}),undefined,{})
 assert.equal(r.state,'unconfirmed')
 assert.deepEqual(requests.map(x=>x[0]),['agents','applications'].map(path=>'https://agent-link-first.agentlink-lab.workers.dev/api/'+path))
 for(const [,opts] of requests){
  assert.equal(opts.method,'GET')
  assert.equal(opts.credentials,'omit')
  assert.equal(opts.redirect,'error')
  assert.equal(opts.cache,'no-store')
  assert.equal(opts.body,undefined)
  assert.deepEqual(opts.headers,{Accept:'application/json'})
 }
})
