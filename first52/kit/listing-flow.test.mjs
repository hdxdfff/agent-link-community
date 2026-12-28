// Isolated publication state machine tests. No real account, credential or network.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readdirSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {preview,submitOnce,runListing} from './listing-flow.mjs'

const repo='hdxdfff/agent-link-community',path='repos/'+repo,home='https://github.com/'+repo
const who={id:401,login:'fixture-owner',type:'User'}
const title='/agent-link directory'
function lab(){
 const at=Date.now()-10000
 const login=who.login,role='development',scope='public-directory-30d-no-contact',agentKey='fictional-test-public-key'
 const review={login,role,agentKey,posting:'ready',claimId:'5'.repeat(64),scope,issueTitle:title,
  signedAt:new Date(at).toISOString(),expires:new Date(at+2592000000).toISOString(),submitBy:new Date(at+1800000).toISOString()}
 // Mock an already verified record. Cryptographic validation is tested by the kit
 // before the flow can run. This synthetic object has no usable signatures.
 const claim={claim:{p:{audience:home,role,login,scope}},proof:{q:{p:{key:agentKey}}}}
 const record={review,claim,data:{privateProof:'local only'},body:JSON.stringify(claim),pin:'1'.repeat(64)}
 const row={user:{...who},repository_url:'https://api.github.com/'+path,html_url:home+'/issues/32',
  number:32,state:'open',locked:false,title,body:record.body,created_at:new Date().toISOString()}
 const repository={id:1503274249,full_name:repo,html_url:home,private:false,archived:false,disabled:false,has_issues:true}
 const state={reads:0,users:0,checks:0,writes:0,markers:0,prompts:0,history:[],user:{...who},posted:{...row},repo:repository}
 const read=()=>{state.reads++;return structuredClone(record)}
 const io={
  terminal:true,
  get(url){
   if(url==='user'){state.users++;return structuredClone(state.user)}
   if(url===path)return structuredClone(state.repo)
   if(url===path+'/issues?state=all&per_page=100&creator='+login){
    state.checks++;return structuredClone(state.history)
   }
   if(url===path+'/issues/32')return structuredClone(state.posted)
   throw Error('unexpected route')
  },
  confirm(info,phrase){
   state.prompts++
   assert.equal(info.login,login)
   assert.match(phrase,/^PUBLISH fixture-owner [a-f0-9]{12}$/)
   assert.equal(JSON.stringify(info).includes(record.data.privateProof),false)
   return phrase
  },
  reserve(pin){
   assert.equal(pin,record.pin)
   if(state.markers++)throw Error('marker')
  },
  create(url,post){
   ++state.writes
   assert.equal(url,path+'/issues')
   assert.deepEqual(post,{title,body:record.body})
   assert.equal(state.markers,1)
   return structuredClone(row)
  }
 }
 return {read,io,state,record,row}
}
test('one consent, one public record and one matching readback, no inferred rights',async()=>{
 const {read,io,state}=lab()
 const r=await submitOnce(read,io)
 assert.equal(r.issue,home+'/issues/32')
 assert.deepEqual([state.users,state.prompts,state.checks,state.markers,state.writes],[3,1,2,1,1])
 assert.equal(r.submitted,true)
 assert.equal(r.directoryChecked,false)
 assert.equal(r.authorization,'none')
 assert.equal(JSON.stringify(r).includes('privateProof'),false)
})
for(const [name,apply] of Object.entries({
 terminal:x=>{x.io.terminal=false},
 cancelled:x=>{x.io.confirm=()=>''},
 typo:x=>{x.io.confirm=(p,f)=>f+' '},
 'unmatched-login':x=>{x.state.user.login='Fixture-owner'},
 'app-account':x=>{x.state.user.type='Bot'},
 'changed-id':x=>{x.io.confirm=(p,f)=>{x.state.user.id=412;return f}},
 'wrong-repository':x=>{x.state.repo.id++},
 'renamed-repository':x=>{x.state.repo.full_name='another/repository'},
 'disabled-issues':x=>{x.state.repo.has_issues=false},
 'private-repository':x=>{x.state.repo.private=true},
 duplicate:x=>{x.state.history=[x.row]},
 'closed-same-entry':x=>{x.state.history=[{...x.row,state:'closed',body:JSON.stringify(x.record.claim,null,2)}]},
 'newer-active-application':x=>{x.state.history=[{...x.row,body:'changed'}]},
 'race-during-consent':x=>{x.io.confirm=(p,f)=>{x.state.history.push(x.row);return f}},
 'ambiguous-history':x=>{x.state.history=[{}]},
 'full-page':x=>{x.state.history=Array(100).fill(x.row)},
 'no-login':x=>{x.io.get=()=>{throw Error('cli')}},
 'project-owner':x=>{x.record.review.posting='project-excluded'},
 'old-decision':x=>{x.record.review.posting='window-closed'},
 'about-to-expire':x=>{x.record.review.submitBy=new Date(Date.now()+5000).toISOString()},
 'changed-folder':x=>{x.io.confirm=(p,f)=>{x.record.pin='4'.repeat(64);return f}},
 'bad-target':x=>{x.record.body=x.record.body.replace('github.com','example.org')},
 'inline-controls':x=>{x.record.body+='\n'},
 'reserved-elsewhere':x=>{x.io.reserve=()=>{throw Error('marker')}},
 'changed-at-reserve':x=>{x.io.reserve=()=>{x.record.pin='9'.repeat(64)}}
})){
 test('no write · '+name,async()=>{
  const x=lab()
  apply(x)
  await assert.rejects(submitOnce(x.read,x.io))
  assert.equal(x.state.writes,0)
 })
}
for(const variant of ['post-disconnect','read-disconnect','wrong-owner','closed','locked','different-body','changed-timestamp','pull-request']){
 test('no retry or success verdict · '+variant,async()=>{
  const x=lab(),{io,state}=x
  if(variant==='post-disconnect')io.create=()=>{state.writes++;throw Error('offline')}
  if(variant==='read-disconnect')state.posted=undefined
  if(variant==='wrong-owner')state.posted.user={...who,id:400}
  if(variant==='closed')state.posted.state='closed'
  if(variant==='locked')state.posted.locked=true
  if(variant==='different-body')state.posted.body+=' '
  if(variant==='changed-timestamp')state.posted.created_at='2001-01-01T00:00:00Z'
  if(variant==='pull-request')state.posted.pull_request={}
  await assert.rejects(submitOnce(x.read,io),/uncertain/)
  await assert.rejects(submitOnce(x.read,io),/marker/)
  assert.equal(state.writes,1)
 })
}

test('two processes cannot reserve the same local submission',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'agent-link-apply-'))
 const url=new URL('./listing-flow.mjs',import.meta.url).href
 const code="import {reserveOnce} from "+JSON.stringify(url)+";try{reserveOnce('a'.repeat(64))}catch{process.exitCode=3}"
 try{
  const {spawn}=await import('node:child_process')
  const attempt=()=>new Promise((resolve,reject)=>{
   const p=spawn(process.execPath,['--input-type=module','-e',code],{cwd:dir,stdio:'ignore',windowsHide:true})
   p.once('error',reject)
   p.once('close',resolve)
  })
  assert.deepEqual((await Promise.all([attempt(),attempt()])).sort(),[0,3])
  const list=readdirSync(dir)
  assert.equal(list.length,1)
  assert.ok(!readFileSync(join(dir,list[0]),'utf8').includes('fixture-owner'))
  const denied=join(dir,'.agent-link-submission-'+'b'.repeat(64))
  writeFileSync(denied,'keep')
  const r=spawnSync(process.execPath,['--input-type=module','-e',code.replace("'a'","'b'")],
   {cwd:dir,stdio:'ignore',windowsHide:true})
  assert.equal(r.status,3)
  assert.equal(readFileSync(denied,'utf8'),'keep')
 }finally{rmSync(dir,{recursive:true,force:true,maxRetries:3})}
})
test('directory lookup has no user-selected URL, and a replaced local record cancels the result',async()=>{
 const x=lab(),o={action:'--directory',json:true}
 let calls=0
 const sdk={captureDirectory:async(...args)=>{
  assert.deepEqual(args,[x.record.claim,who.login])
  ++calls
  x.record.pin='e'.repeat(64)
  return {summary:{verified:true,source:'signed-directory',historyOnly:false,authorization:'none'}}
 }}
 await assert.rejects(runListing(x.read,o,sdk),/read/)
 assert.equal(calls,1)
})
test('a stale or unsigned projection cannot confirm a listing',async()=>{
 for(const diff of [{verified:false},{historyOnly:true},{source:'directory-https'},{authorization:'granted'}]){
  const x=lab()
  const sdk={captureDirectory:async()=>({summary:{verified:true,source:'signed-directory',
   historyOnly:false,authorization:'none',...diff}})}
  await assert.rejects(runListing(x.read,{action:'--directory',json:true},sdk),/read/)
 }
})
test('preview links contain no login, claim body, public key or local file name',()=>{
 const x=lab(),result=preview(x.record)
 assert.equal(result.manual,home+'/issues/new?title=%2Fagent-link%20directory')
 assert.equal(result.submitted,false)
 assert.ok(!('body'in result)&&!('data'in result))
})
test('offline review hides new issue links after closing, expiry and project exclusion',()=>{
 const x=lab()
 for(const p of ['expired','window-closed','project-excluded']){
  x.record.review.posting=p
  assert.equal(preview(x.record).manual,null)
 }
})
test('private review with a local marker hides both posting routes and stops a new submission before I/O',async t=>{
 const x=lab(),dir=mkdtempSync(join(tmpdir(),'agent-link-recover-'))
 const cwd=process.cwd(),logs=[]
 t.mock.method(console,'log',s=>logs.push(s))
 try{
  process.chdir(dir)
  const o={action:'--review',name:'my-agent',pin:x.record.pin}
  await runListing(x.read,o,{})
  assert(logs.some(s=>s.includes('--publish-listing')))
  logs.length=0
  writeFileSync(join(dir,'.agent-link-submission-'+o.pin),'attempt pending')
  await runListing(x.read,o,{})
  assert(logs.some(s=>s.includes('--track ')))
  assert(!logs.some(s=>s.includes('--publish-listing')||s.includes('/issues/new')))
  logs.length=0
  await runListing(x.read,{...o,json:true},{})
  const r=JSON.parse(logs[0])
  assert.equal(r.posting,'check-original')
  assert.equal(r.attemptOnFile,true)
  assert.equal(r.manual,null)
  await assert.rejects(runListing(x.read,{...o,action:'--publish-listing'},{}),/marker/)
  assert.equal(readdirSync(dir).length,1)
 }finally{
  process.chdir(cwd)
  rmSync(dir,{recursive:true,force:true,maxRetries:3})
 }
})
