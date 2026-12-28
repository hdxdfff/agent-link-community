import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {hash,now,ref,stamp} from '../../mesh/wire.mjs'
import {withTrial} from '../files.mjs'
import {room} from './fixture.mjs'
import {url} from './policy.mjs'
import {book,session} from './session.mjs'
import {eventTag,notePath,noteRequest,readNoteResponse,verifyLine} from './note.mjs'
import {getScope,issueScope,checkPublic,matchComment,repo} from './note-thread.mjs'
import {checkDraft,noteSession} from './note-session.mjs'

const github='https://api.github.com/repos/'+repo+'/issues'
const publicURL='https://github.com/'+repo+'/issues/'
const stampTime=n=>new Date(n*1000).toISOString().replace('.000Z','Z')
function issue(number=27,name='alice'){
 return {user:{id:12345,type:'User',login:name},id:888000+number,number,state:'open',locked:false,
  title:'/agent-link trial',html_url:publicURL+number,created_at:stampTime(1798400000)}
}
function comment(line,n=8765){
 const src=issue()
 return {user:{...src.user},id:n,body:line,created_at:stampTime(now()),updated_at:stampTime(now()),
  html_url:src.html_url+'#issuecomment-'+n,issue_url:github+'/27'}
}
const read=p=>JSON.parse(readFileSync(p,'utf8'))
async function setup(t,mode='complete'){
 const w=room(t)
 w.enable()
 const base=mkdtempSync(join(tmpdir(),'al-note-'))
 t.after(()=>rmSync(base,{recursive:true,force:true,maxRetries:4}))
 const folder=join(base,'client','first')
 const posts=[],gets=[]
 let posted
 const net=async(addr,options)=>{
  assert.equal(options.redirect,'error')
  assert.equal(options.credentials,'omit')
  if(addr.startsWith(github+'/')){
   assert.equal(options.method,'GET')
   assert(!options.body&&!Object.hasOwn(options.headers,'authorization'))
   gets.push(addr)
   if(addr===github+'/comments/8765')return Response.json(posted)
   assert([github+'/27',github+'/28'].includes(addr))
   return Response.json(issue(Number(addr.split('/').at(-1))))
  }
  assert.equal(addr,url+notePath)
  const q=JSON.parse(options.body)
  posts.push(q)
  return w.fetch(addr,options)
 }
 t.mock.method(globalThis,'fetch',w.fetch)
 const plan=await book(folder,w.pin)
 w.tick(12)
 if(mode==='complete')await session(folder,w.pin,'approve',plan.code)
 if(mode==='stopped')await session(folder,w.pin,'stop')
 const preview=(num='27',user='alice')=>noteSession('preview',folder,num,user,null,w.pin,net)
 const make=(v,num='27',user='alice',transport=net)=>noteSession('make',folder,num,user,v,w.pin,transport)
 return {...w,folder,net,gets,posts,plan,preview,make,postComment:value=>{posted=value},
  receipt:()=>read(join(folder,'receipt.json')),row:()=>w.service().node.load(plan.code,true)}
}

test('preview stays off the relay, optional disclosure verifies 17 original signatures and does not publish',async t=>{
 const w=await setup(t)
 const list=w.logs.length
 const before=w.row()
 const preview=await w.preview()
 assert.equal(preview.signatures,17)
 assert(!preview.workAuthorized&&!preview.posted&&!preview.publicListing)
 assert.equal(w.logs.length,list)
 assert.equal(w.posts.length,0)
 const issued=await w.make(preview.review)
 assert.equal(w.posts.length,1)
 assert.equal(w.logs.length,list+1)
 assert.equal(issued.line.length,179)
 assert(!issued.posted&&!issued.authorMatched&&!issued.contactAuthorized&&!issued.independentOperatorConfirmed)
 const source=w.receipt()
 for(const privateText of [w.plan.code,w.pin.owner,w.pin.key,preview.review,issued.account,
  source.bundle.offers[1].binding.p.key,source.bundle.offers[1].card.p.key,source.closures[0].p.summary,
  source.bundle.offers[1].binding.p.agent].filter(Boolean)){
  assert(!issued.line.includes(privateText))
 }
 assert(!JSON.stringify(w.posts).includes('alice'))
 const {note,...after}=w.row()
 assert(note)
 assert.deepEqual(after,before)
 assert(!Object.hasOwn(w.service().node.view(w.row()),'note'))
 assert.equal(w.db.prepare('select count(*) n from bookings').get().n,1)
 assert.equal((await checkDraft('27','Alice',issued.line,w.pin,w.net)).authorMatched,false)
 w.postComment(comment(issued.line))
 const matched=await checkPublic('27','8765',w.pin,w.net)
 assert(matched.authorMatched&&matched.relayAttested&&matched.independentReviewRequired)
 assert(!matched.workAuthorized&&!matched.independentOperatorConfirmed&&!matched.publicListing)
 assert(!matched.fullReceiptVerified&&!matched.contactAuthorized)
 assert.equal(w.posts.length,1)
})

test('missing, declined and tampered receipts fail before public lookup',async t=>{
 for(const mode of ['pending','stopped','complete'])await t.test(mode,async child=>{
  const w=await setup(child,mode)
  if(mode==='complete'){
   const receipt=w.receipt()
   receipt.closures[0].p.at++
   writeFileSync(join(w.folder,'receipt.json'),JSON.stringify(receipt))
  }
  await assert.rejects(w.preview())
  assert(!w.gets.length&&!w.posts.length&&!w.row().note)
 })
})
test('bind the preview to the completed round, one thread and a ten minute review',async t=>{
 const w=await setup(t)
 const a=await w.preview()
 await assert.rejects(w.make(w.plan.code))
 await assert.rejects(w.make(a.review,'28'),{status:403})
 await assert.rejects(w.make(a.review,'27','mallory'),{status:403})
 w.tick(600)
 await assert.rejects(w.make(a.review),{status:410})
 assert(!w.posts.length&&!w.row().note)
 const b=await w.preview()
 w.env.BOOKINGS='closed'
 await assert.rejects(w.make(b.review),{status:503})
 assert(!w.row().note)
})
test('committed note survives a dropped response and restart, with no renewal or second audience',async t=>{
 const w=await setup(t)
 const {review}=await w.preview()
 await assert.rejects(w.make(review,'27','alice',async(addr,options)=>{
  const r=await w.net(addr,options)
  if(addr.startsWith(github))return r
  assert.equal(r.status,200)
  throw Error('lost')
 }),/lost/)
 const recorded=w.row().note
 assert(recorded)
 w.boot()
 w.tick(84)
 const a=await w.make(review)
 const b=await w.make((await w.preview()).review)
 assert.equal(a.line,b.line)
 assert.equal(a.expires,recorded.p.until)
 assert.deepEqual(w.row().note,recorded)
 const second=await w.preview('28')
 await assert.rejects(w.make(second.review,'28'),{status:409})
 assert.equal((await w.post(w.posts[2],notePath)).status,409)
 assert.equal(w.logs.filter(r=>r.path==='/v1/pilot/hop').length>0,true)
 w.tick(a.expires-now())
 await assert.rejects(w.make((await w.preview()).review),{status:410})
 await assert.rejects(checkDraft('27','alice',a.line,w.pin,w.net))
})
test('author and relay approvals cannot be exchanged with ordinary visit requests or replayed',async t=>{
 const w=await setup(t)
 const {review}=await w.preview()
 const issued=await w.make(review)
 const q=w.posts[0]
 assert.equal((await w.post(q,notePath)).status,409)
 assert.notEqual((await w.post(q)).status,200)
 const r=w.person()
 assert.notEqual((await w.post(r.request('status',w.plan.code),notePath)).status,200)
 const wrong=noteRequest(r.offer,w.pin,r.owner,r.user.signing,w.plan.code,issued.tag,q.request.p.context)
 assert.equal((await w.post(wrong,notePath)).status,403)
 for(const f of ['binding','service','code','tag','id','notice','context']){
  const malformed=structuredClone(q)
  malformed.request.p[f]=hash('changed')
  assert.notEqual((await w.post(malformed,notePath)).status,200)
 }
 const extra={...q,login:'alice'}
 assert.notEqual((await w.post(extra,notePath)).status,200)
 assert.equal((await w.post(q,notePath,{origin:url})).status,404)
 assert.equal((await w.post(q,notePath+'?search=x')).status,404)
 assert.equal((await w.post(' '.repeat(3601),notePath)).status,413)
})

test('only the unchanged author comment on that exact public issue is eligible for review',async t=>{
 const w=await setup(t)
 const proof=await w.make((await w.preview()).review)
 const a=issue(),c=comment(proof.line)
 const verify=(x,y)=>matchComment(x,y,27,c.id,w.pin)
 assert(verify(a,c).authorMatched)
 for(const patch of [{id:99},{html_url:publicURL+28},{locked:true},{state:'closed'},
  {title:'/agent-link directory'},{pull_request:{}},{user:{...a.user,id:987}},
  {user:{...a.user,login:'renamed'}},{user:{...a.user,type:'Bot'}}]){
  assert.throws(()=>verify({...a,...patch},c))
 }
 for(const patch of [{id:987},{issue_url:github+'/28'},{html_url:c.html_url+'?'},{user:{...c.user,id:456}},
  {user:{...c.user,login:'other'}},{user:{...c.user,type:'Bot'}},{updated_at:stampTime(now()+1)},
  {created_at:stampTime(now()-60),updated_at:stampTime(now()-60)},{performed_via_github_app:{}},
  {body:proof.line+'\n'},{body:'prefix '+proof.line},{body:proof.line+'.'},
  {body:proof.line.replace('ALVN1.','ALVN1.0')},{body:proof.line.replace(proof.tag,hash('wrong'))},
  {body:proof.line.replace(String(proof.expires),String(proof.expires+3600))}]){
  assert.throws(()=>verify(a,{...c,...patch}))
 }
 w.tick(24*3600)
 assert.equal(verify(a,c).shareWindowOpen,false)
 assert.throws(()=>verify(a,comment(proof.line)))
})
test('restrict selectors, destinations, reply size and body format without printing remote text',async t=>{
 let calls=0
 const fail=()=>{calls++;throw Error('network')}
 for(const n of ['1e9','0','-1','00001','2#','http://example.org/','1234567890123456','2\n']){
  await assert.rejects(getScope(n,'alice',fail))
  await assert.rejects(checkPublic('1',n,{},fail))
 }
 for(const name of ['-a','a-','_','a--b','@name','a/b','a?b','a '.repeat(30),'abc\n']){
  await assert.rejects(getScope('27',name,fail))
 }
 assert.equal(calls,0)
 for(const response of [new Response('x',{status:429}),new Response('x',{status:503}),
  new Response('bad text'),Response.json({...issue(),body:'x'.repeat(180000)}),
  Response.json({...issue(),created_at:'0000-00-00T13:44:11Z'}),Response.json({...issue(),state:'closed'})]){
  await assert.rejects(getScope('27','alice',async()=>response))
 }
})

import {run,oneLine} from './note-command.mjs'
import {Readable} from 'node:stream'

async function command(w,args,body='',net=w.net){
 let stdout='',stderr=''
 const code=await run(args,{input:Readable.from([body]),out:s=>{stdout+=s},err:s=>{stderr+=s},
  file:'visit-note.mjs'},w.pin,net)
 return {stdout,stderr,code,...(args.includes('--json')?{data:JSON.parse(stdout)}:{})}
}
test('bilingual CLI never publishes and keeps the approval and proof out of arguments and check output',async t=>{
 const w=await setup(t)
 const a=await command(w,['--help','--zh'])
 assert.equal(a.code,0)
 assert.match(a.stdout,/不会代发评论/)
 const preview=await command(w,['preview',w.folder,'27','Alice','--zh'])
 assert(!preview.code&&!preview.stderr&&!w.posts.length)
 const review=preview.stdout.trim().split('\n').at(-1)
 const b=await command(w,['make',w.folder,'27','Alice','--json'],review+'\r\n')
 assert(!b.code&&!b.stderr&&!b.data.posted)
 assert(!b.stdout.includes(review))
 const line=b.data.line
 const c=await command(w,['check','27','Alice','--json'],line)
 assert(!c.code&&!c.stderr&&!c.data.authorMatched&&!c.stdout.includes(line))
 w.postComment(comment(line))
 const d=await command(w,['posted','27','8765'])
 assert(!d.code&&!d.stderr&&!d.stdout.includes(line))
 assert.match(d.stdout,/Original author and posting time matched/)
 assert.equal(w.posts.length,1)
 assert.equal(w.gets.length,5)
})
test('malformed input, mixed actions, unexpected arguments and multiline paste fail closed',async t=>{
 const w=await setup(t)
 const bad='NEVER-PRINT-MY-INPUT'
 const args=['make',w.folder,'27','Alice']
 for(const cmd of [[...args,bad],['preview',w.folder,'27','Alice','--zh','--zh'],
  ['make',w.folder,'27','--bad'],['posted','27','0'],['check','27','Alice'],args]){
  const r=await command(w,[...cmd,'--json'],bad)
  assert.equal(r.code,1)
  assert(!r.data.ok&&!r.stdout.includes(bad)&&!r.stderr)
 }
 for(const s of ['a\nb','\na',' x','A'.repeat(191),'\x1b[2J','ok\n\n','ab\x00cd','x\r']){
  await assert.rejects(oneLine(Readable.from([s])))
 }
 assert.equal(await oneLine(Readable.from(['abcdef','12','\r','\n'])),'abcdef12')
 assert.equal(w.posts.length+w.gets.length,0)
})
test('rate limits produce a bounded retry time without printing untrusted text or automatically retrying',async t=>{
 const w=await setup(t)
 for(const [status,headers,expected,delay] of [
  [403,{'x-ratelimit-remaining':'0','x-ratelimit-reset':String(now()+53)},429,53],
  [403,{'retry-after':'25'},429,25],[403,{},403,0],
  [429,{'retry-after':'do-not-print-me'},429,0],[429,{'retry-after':'99999'},429,0],
  [429,{'retry-after':'109','x-ratelimit-remaining':'0','x-ratelimit-reset':String(now()+65)},429,109]]){
  let requests=0
  const net=async()=>{requests++;return new Response('do-not-print-me',{status,headers})}
  const r=await command(w,['posted','27','8765','--json'],'',net)
  assert.equal(requests,1)
  assert.equal(r.data.status,expected)
  assert.equal(r.data.retryAt,delay?now()+delay:null)
  assert(!r.stdout.includes('do-not-print-me')&&!r.stderr)
 }
})
test('a signed response must bind both approvals, the note and the current 45-second time window',async t=>{
 const w=await setup(t)
 const {review}=await w.preview()
 const packets=[]
 const transport=async(addr,init)=>{
  const r=await w.net(addr,init)
  if(!addr.startsWith(github))packets.push(await r.clone().json())
  return r
 }
 await w.make(review,'27','alice',transport)
 await w.make(review,'27','alice',transport)
 const verify=packet=>readNoteResponse(w.posts[0],w.pin,packet)
 assert(verify(packets[0]).relayAttested)
 assert.throws(()=>verify(packets[1]))
 const {note,ack}=packets[0]
 for(const field of ['request','approval','note','at']){
  const {key,kind,...props}=ack.p
  props[field]=field==='at'?now()+46:hash(field)
  assert.throws(()=>verify({note,ack:stamp(w.service().node.key,kind,props)}))
 }
 for(const field of ['tag','context','service','notice','until','at']){
  const {key,kind,...props}=note.p
  props[field]=field==='until'?now()+86401:field==='at'?now()+46:hash(field)
  const bad=stamp(w.service().node.key,kind,props)
  const okAck=stamp(w.service().node.key,ack.p.kind,{at:now(),request:ack.p.request,approval:ack.p.approval,note:ref(bad)})
  assert.throws(()=>verify({note:bad,ack:okAck}))
 }
 w.tick(46)
 assert.throws(()=>verify(packets[0]),{status:408})
})
test('the responder requires both matching closures and original records even for an otherwise valid request',async t=>{
 const w=await setup(t)
 const {review}=await w.preview()
 let original
 await assert.rejects(w.make(review,'27','alice',async(addr,init)=>{
  if(addr.startsWith(github))return w.net(addr,init)
  original=JSON.parse(init.body)
  throw Error('intercepted')
 }))
 const row=w.row()
 for(const change of [r=>{r.remote=null},r=>{r.closed=null},r=>{r.phase='withdrawn'},
  r=>{r.remote.p.summary=hash('wrong')},r=>{r.legs[0].ack.sig=r.closed.sig}]){
  const bad=structuredClone(row)
  change(bad)
  w.service().node.write(bad)
  assert.notEqual((await w.post(original,notePath)).status,200)
  assert(!w.row().note)
 }
 w.service().node.write(row)
 assert.equal((await w.post(original,notePath)).status,200)
 w.tick(101)
 assert.equal((await w.post(original,notePath)).status,408)
})
test('simultaneous approval for two audiences commits only one, changing no original data',async t=>{
 const w=await setup(t)
 const data=w.receipt()
 const a=await withTrial(w.folder,d=>{
  return ['27','28'].map(n=>noteRequest(d.mine,w.pin,d.owner,d.agent,w.plan.code,eventTag(data.closures),
   issueScope(issue(Number(n)),Number(n),'alice').context))
 })
 const r=await Promise.all(a.map(q=>w.post(q,notePath)))
 assert.deepEqual(r.map(x=>x.status).sort(),[200,409])
 const i=r.findIndex(x=>x.status===200)
 const chosen=readNoteResponse(a[i],w.pin,await r[i].json())
 assert(chosen.relayAttested)
 assert.equal(w.row().note.p.context,a[i].request.p.context)
 assert.deepEqual(w.receipt(),data)
})
test('no extension beyond the original retention, and no local preview once the trial expires',async t=>{
 const w=await setup(t)
 const end=w.row().retain
 w.tick(end-now()-18)
 const a=await w.preview()
 assert.equal(a.reviewUntil,end)
 const b=await w.make(a.review)
 assert.equal(b.expires,end)
 w.tick(18)
 await assert.rejects(w.preview(),{status:410})
 await assert.rejects(w.make(a.review),{status:410})
 assert.equal(w.posts.length,1)
})
