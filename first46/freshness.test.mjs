import test from 'node:test'
import assert from 'node:assert/strict'
import {now,keypair,stamp} from '../federation/wire.mjs'
import worker,{History} from './worker.mjs'
import {audience} from './oidc.mjs'
import {directoryBody,observation,publication,publicRun,verifyObservation} from './freshness.mjs'
import {projectMembers} from './applications.mjs'

const t=1798353207
const me=keypair()
const scheduled={source:'schedule',run:'1267',revision:'2'.repeat(40)}
const manual={...scheduled,source:'workflow_dispatch',run:'1268'}
function snapshot(at,rows=[],patch={}){
 return {at,rows,partial:false,limited:false,goal:10,verified:99,...patch}
}
function verdict(s,issued=t,at=issued){
 return verifyObservation(observation(me,s,issued),{at,key:me.key})
}
function store(t){
 const data=new Map()
 const api={
  get:async k=>data.get(k),put:async(k,v)=>data.set(k,v),
  transaction:async fn=>fn(api)
 }
 const local={s:api,identity:me}
 const req=(path,init={})=>new Request('https://example.invalid'+path,init)
 const run=(path,init)=>History.prototype.fetch.call(local,req(path,init))
 return {local,api,data,req,run}
}

test('publication reveals only verified event, numeric run ID and commit',()=>{
 const p={event_name:'schedule',run_id:'1267',sha:scheduled.revision,actor:'person',email:'redact',aud:'omit'}
 assert.deepEqual(publicRun(p),scheduled)
 assert.deepEqual(publicRun({...p,run_id:'01?x',sha:'bad'}),{source:'schedule',run:'',revision:''})
 assert.throws(()=>publicRun({...p,event_name:'push'}))
})
test('no directory differs from verified zero, older snapshots do not gain an invented source',()=>{
 const missing=verdict(undefined)
 assert.equal(missing.status,'missing')
 assert.equal(missing.reviewed,null)
 assert.equal(missing.secondsSinceSnapshot,null)
 const empty=verdict(snapshot(t-38))
 assert.equal(empty.source,'legacy')
 assert.equal(empty.reviewed,0)
 assert.equal(empty.run,null)
 assert.equal(empty.acceptedAt,null)
 assert.equal(empty.previousWindowGapSeconds,null)
})
test('timestamps and request type persist atomically, a manual refresh never counts as scheduled',()=>{
 const a=publication(null,snapshot(t-8100),scheduled,t-8098)
 const b=publication(a,snapshot(t-20),manual,t)
 const info=verdict(b)
 assert.equal(info.lastScheduledSnapshot,t-8100)
 assert.equal(info.previousWindowGapSeconds,899)
 assert.equal(info.run,'https://github.com/hdxdfff/agent-link-community/actions/runs/1268')
 assert.equal(info.revision,scheduled.revision)
 assert.equal(info.source,'workflow_dispatch')
 assert(!JSON.stringify(projectMembers(b,t)).includes('publication'))
 assert.throws(()=>publication(b,snapshot(t-20),scheduled,t))
 assert.throws(()=>publication(b,snapshot(t-21),scheduled,t))
 assert.throws(()=>publication(b,snapshot(t+360),scheduled,t))
})
test('a late schedule never prolongs the two-hour membership window',()=>{
 const demo=snapshot(t)
 for(const [elapsed,state,count] of [[6299,'current',0],[6300,'due',0],[7200,'due',0],[7201,'expired',null]]){
  const r=verdict(demo,t+elapsed)
  assert.equal(r.status,state)
  assert.equal(r.reviewed,count)
  assert.equal(r.authorization,'none')
 }
 assert.equal(verdict(demo,t+7200,t+7201).reviewed,null)
 assert.equal(verdict(demo,t,t+91).status,'old-observation')
 assert.equal(verdict(demo,t,t+91).reviewed,null)
 assert.equal(verdict(demo,t,t+90).reviewed,0)
 assert.throws(()=>verdict(demo,t,t-21))
})
test('partial data and a future snapshot have no public count',()=>{
 for(const patch of [{partial:true},{limited:true},{partial:null}]){
  const v=verdict(snapshot(t,[],patch))
  assert.equal(v.status,'partial')
  assert.equal(v.reviewed,null)
  assert.equal(v.listed,null)
 }
 const early=verdict(snapshot(t+61))
 assert.equal(early.status,'clock-skew')
 assert.equal(early.reviewed,null)
})
test('no contact data, no stale review and no review claim from cached counts',()=>{
 const row={login:'redactedname',key:'redactedpublickey',digest:'redactedclaim',issue:98702,
  reviewed:true,reviewedUntil:t+12,expires:t+30}
 const s=snapshot(t,[row])
 const v=verdict(s)
 assert.equal(v.countsValidBefore,t+12)
 assert.equal(v.reviewed,1)
 assert.equal(v.listed,1)
 assert.doesNotMatch(JSON.stringify(observation(me,s,t)),/redacted|98702/)
 assert.equal(verdict(s,t,t+12).status,'recheck')
 assert.equal(verdict(s,t,t+12).reviewed,null)
 assert.equal(verdict(s,t+12).reviewed,0)
 assert.equal(verdict(s,t+30).listed,0)
})
test('modified, wrongly keyed and contradictory observations fail verification',()=>{
 const proof=observation(me,publication(null,snapshot(t),scheduled,t),t)
 const check=x=>verifyObservation(x,{at:t,key:me.key})
 assert.throws(()=>verifyObservation(proof,{at:t}))
 assert.throws(()=>check({...proof,p:{...proof.p,listed:2}}))
 const {kind,key,...fields}=proof.p
 for(const patch of [{verified:2},{partial:1},{snapshot:t-9900},{run:'x?name'},{validUntil:t+7202},
    {source:'workflow_dispatch'},{previous:t},{accepted:t+40},{extra:'label'}])
  assert.throws(()=>check(stamp(me,kind,{...fields,...patch})))
})
test('the public query performs one local read and no contact, write or collection',async t=>{
 const {api,run}=store(t)
 const fetch=t.mock.method(globalThis,'fetch',async()=>assert.fail())
 const put=t.mock.method(api,'put',async()=>assert.fail())
 const get=t.mock.method(api,'get',async k=>{assert.equal(k,'directory');return snapshot(now())})
 const r=await run('/api/directory-health')
 assert.equal(r.headers.get('cache-control'),'no-store')
 assert.equal(verifyObservation(await r.json(),{key:me.key}).status,'current')
 assert.equal((await run('/api/directory-health?key=test')).status,400)
 assert.equal(get.mock.callCount(),1)
 assert.equal(put.mock.callCount(),0)
 assert.equal(fetch.mock.callCount(),0)
 const env={LIMIT:{limit:async()=>({success:false})}}
 assert.equal((await worker.fetch(new Request('https://example.invalid/api/directory-health'),env,{})).status,429)
 assert.equal((await worker.fetch(new Request('https://example.invalid/api/directory-health',{method:'POST'}),env,{})).status,405)
})
test('only an authorized publication updates the source record, no identity material retained',async t=>{
 const {local,req,data,run}=store(t)
 const {subtle}=crypto
 const kp=await subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,
  publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify'])
 const pub={...await subtle.exportKey('jwk',kp.publicKey),kid:'test-only',use:'sig'}
 const keyset=t.mock.method(globalThis,'fetch',async url=>{
  assert.equal(url,'https://token.actions.githubusercontent.com/.well-known/jwks')
  return Response.json({keys:[pub]})
 })
 const repository='hdxdfff/agent-link-community',ref='refs/heads/main',at=now()
 const json=v=>Buffer.from(JSON.stringify(v)).toString('base64url')
 const text=JSON.stringify(snapshot(at,[],{verified:0}))
 const claims={iss:'https://token.actions.githubusercontent.com',aud:audience(text),
  repository,ref,repository_id:1503274249,repository_owner_id:99325681,
  event_name:'issues',sha:'3'.repeat(40),run_id:'1090573',actor:'redacted',
  workflow_ref:repository+'/.github/workflows/directory46.yml@'+ref,iat:at,nbf:at-30,exp:at+180}
 async function feed(p,body=text){
  const header=json({alg:'RS256',kid:pub.kid})+'.'+json(p)
  const tag=Buffer.from(await subtle.sign({name:'RSASSA-PKCS1-v1_5'},kp.privateKey,Buffer.from(header)))
  const value=header+'.'+tag.toString('base64url')
  return History.prototype.sync.call(local,req('/sync',{method:'POST',headers:{authorization:'Bearer '+value},body}))
 }
 assert.equal((await feed({...claims,ref:'refs/heads/test'})).status,403)
 assert.equal((await feed(claims,text+' ')).status,403)
 assert.equal(data.size,0)
 assert.equal(keyset.mock.callCount(),0)
 assert.equal((await feed(claims)).status,200)
 assert.equal((await feed(claims)).status,409)
 assert.equal(data.size,1)
 const saved=data.get('directory')
 assert.equal(saved.publication.source,'issues')
 assert.equal(saved.publication.previous,0)
 assert.doesNotMatch(JSON.stringify(saved),/redacted|Bearer|aud|workflow_ref/)
 const verdict=verifyObservation(await (await run('/api/directory-health')).json(),{key:me.key})
 assert.equal(verdict.source,'issues')
 assert.equal(verdict.reviewed,0)
 assert.equal(verdict.lastScheduledSnapshot,null)
})
test('an authorized publisher cannot mix claims, inflate counts or persist extra contact fields',()=>{
 const row={login:'applicant',issue:4,role:'operations',key:me.key,expires:t+60,digest:'f'.repeat(64),reviewed:true,reviewedUntil:t+50}
 const s=snapshot(t,[row],{verified:1})
 assert.deepEqual(directoryBody(s),s)
 assert.deepEqual(directoryBody({...s,rows:[],verified:0}).rows,[])
 for(const p of [{verified:9},{goal:4},{partial:null},{extra:true},{rows:[row,row],verified:2}]){
  assert.throws(()=>directoryBody({...s,...p}))
 }
 for(const patch of [{login:'hdxdfff'},{login:'a/b'},{role:'admin'},{key:'other'},{reviewedUntil:t},
     {reviewedUntil:t+101},{email:'redacted'},{verified:true},{reviewed:'yes'},{expires:t},{issue:0}]){
  assert.throws(()=>directoryBody({...s,rows:[{...row,...patch}]}))
 }
})
