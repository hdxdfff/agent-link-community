// Only run locally reviewed builds. No production storage or API calls.
import {createRequire} from 'node:module'
import {readFileSync,mkdtempSync,rmSync} from 'node:fs'
import assert from 'node:assert/strict'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
const require=createRequire(import.meta.url)
const {Miniflare,convertV4MiniflareOptions}=require('miniflare')
const {keypair,ref,now}=await import('../federation/wire.mjs')
const {base,sign}=await import('./protocol.mjs')
if(process.argv.length!==4)throw Error('Expected two local Worker builds')
const client=keypair(),agent=keypair()
const old=readFileSync(process.argv[2],'utf8')
const code=readFileSync(process.argv[3],'utf8')
const root=mkdtempSync(join(tmpdir(),'agent-link-service-'))
let mf,steps=0
let windowStarted=Date.now()
async function start(script){
 if(mf)await mf.dispose()
 mf=new Miniflare({...convertV4MiniflareOptions({host:'127.0.0.1',port:0,workers:[{name:'market',modules:true,script,
 compatibilityDate:'2026-12-08',compatibilityFlags:['nodejs_compat'],
 durableObjects:{DESK:{className:'Desk',useSQLite:true}},
 ratelimits:{LIMIT:{namespace_id:'424821',simple:{limit:60,period:60}}}}]}),resourcePersistencePath:root+"/shared",isolatedResourcePersistencePath:root+"/node",logRequests:false})
 await mf.ready
}
async function send(op,m,want=200,practice=false){
 // Run through the deployed limiter, including across workerd restarts.
 if(steps>0&&steps%48===0){
  await new Promise(resolve=>setTimeout(resolve,Math.max(0,windowStarted+62500-Date.now())))
  windowStarted=Date.now()
 }
 const d=await mf.dispatchFetch(base+(practice?'/practice':'')+'/v1/'+op,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(m)})
 assert.equal(d.status,want,op+' failed: '+d.status)
 steps++
 return d.json()
}
const {auditDelivery}=await import('./decision.mjs')
const digest=s=>createHash('sha256').update(s).digest('hex')
const message=(key,op,p,practice)=>sign(key,op,p,now(),practice)
const call=(op,m,practice,want)=>send(op,m,want,practice)
async function finished(practice=false,decision='accept'){
 const ask=(op,p)=>message(client,op,p,practice)
 const answer=(op,p)=>message(agent,op,p,practice)
 const post=(op,m,want=200)=>call(op,m,practice,want)
 const offer=answer('publish',{peer:client.key,label:'sum-v1',limit:1,listed:0,until:now()+840})
 const {service}=await post('publish',offer)
 const request=ask('call',{service,text:'23 50'})
 const {job}=await post('call',request)
 const claim=answer('claim',{job})
 await post('claim',claim)
 const reply=answer('answer',{job,claim:ref(claim),text:'73'})
 await post('answer',reply)
 const confirm=ask('confirm',{job,answer:ref(reply),decision})
 const {record}=await post('confirm',confirm)
 const refs={job,answer:ref(reply),confirm:ref(confirm)}
 const share=ask('sharedecision',{...refs,provider:agent.key,until:now()+240})
 const close=ask('closedecision',refs)
 const ack=answer('seendecision',{...refs,share:ref(share)})
 const read=()=>answer('readdecision',{job,claim:ref(claim),answer:ref(reply)})
 const status=()=>ask('decisionstatus',refs)
 const withdraw=()=>answer('withdraw',{service})
 const audit=d=>auditDelivery(record,d,service,agent.key,client.key,practice)
 return {service,job,claim,reply,confirm,record,post,share,close,ack,read,status,withdraw,audit}
}
try{
 await start(old)
 const a=await finished()
 const b=await finished(false,'dispute')
 const c=await finished()
 await start(code)
 for(const r of [a,b,c]){
  const out=await r.post('readdecision',r.read())
  assert.equal(out.state,'unavailable')
  assert.deepEqual(Object.keys(out).sort(),['job','request','service','state'])
  assert.deepEqual(Object.keys((await r.post('answer',r.reply)).record).sort(),['answer','call','claim','offer'])
 }
 const p=await finished(true)
 await b.post('closedecision',b.close)
 for(const x of [a,c,p]){
  await x.post('sharedecision',x.share)
  await x.post('sharedecision',x.share)
  const v=await x.post('readdecision',x.read())
  assert.deepEqual(v.confirm,x.confirm)
  assert.equal(v.seen,null)
 }
 await a.post('seendecision',a.ack)
 await p.post('seendecision',p.ack)
 await p.post('readdecision',p.read(),200)
 await send('sharedecision',p.share,403,false)
 await send('sharedecision',a.share,403,true)
 await start(old)
 await p.post('decisionstatus',p.status(),404)
 await c.post('withdraw',c.withdraw())
 for(const v of [a,b]){
  const x=await send('read',sign(client,'read',{job:v.job}))
  assert.deepEqual(x.record,v.record)
  assert(!Object.hasOwn((await v.post('answer',v.reply)).record,'confirm'))
 }
 await start(code)
 await b.post('sharedecision',b.share,410)
 await c.post('readdecision',c.read(),404)
 assert.equal((await b.post('readdecision',b.read())).state,'unavailable')
 assert.equal(b.audit((await b.post('decisionstatus',b.status())).delivery).signatures,6)
 for(const x of [a,p]){
  const q=x.read()
  const v=await x.post('readdecision',q)
  assert.deepEqual(v.seen,x.ack)
  await x.post('readdecision',q,409)
  assert.equal(x.audit((await x.post('decisionstatus',x.status())).delivery).signatures,7)
  await x.post('closedecision',x.close)
 }
 await start(code)
 for(const x of [a,p]){
  await x.post('sharedecision',x.share,410)
  await x.post('seendecision',x.ack,410)
  const d=(await x.post('decisionstatus',x.status())).delivery
  assert.equal(x.audit(d).signatures,8)
  assert.equal((await x.post('readdecision',x.read())).state,'unavailable')
  await x.post('withdraw',x.withdraw())
  await x.post('readdecision',x.read(),404)
 }
 await b.post('withdraw',b.withdraw())
 const metrics=await (await mf.dispatchFetch(base+'/v1/metrics')).json()
 const decisions=Object.fromEntries(metrics.decisions.map(v=>[v.decision,v.n]))
 assert.deepEqual(decisions,{accept:2,dispute:1})
 assert.equal((await mf.dispatchFetch(base+'/practice/v1/metrics')).status,404)
 console.log(JSON.stringify({old:digest(old),candidate:digest(code),isolated:true,requests:steps,boots:5,
  priorReceipts:3,practiceReceipts:1,practiceContributed:0,decisions,rollbackDuringGrant:true,
  rollbackWithdrawalHeld:true,crossLaneRejected:2,duplicateReadRejected:2,restoredClosed:2,
  signaturesPerFullChain:8,liveCalls:0}))
}finally{
 if(mf)await mf.dispose()
 rmSync(root,{recursive:true,force:true})
}
