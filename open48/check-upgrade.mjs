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
const {base,sign,validate}=await import('./protocol.mjs')
if(process.argv.length!==4)throw Error('Expected two local Worker builds')
const client=keypair(),agent=keypair()
const old=readFileSync(process.argv[2],'utf8')
const code=readFileSync(process.argv[3],'utf8')
const root=mkdtempSync(join(tmpdir(),'agent-link-service-'))
let mf,steps=0
async function start(script){
 if(mf)await mf.dispose()
 mf=new Miniflare({...convertV4MiniflareOptions({host:'127.0.0.1',port:0,workers:[{name:'market',modules:true,script,
 compatibilityDate:'2026-12-08',compatibilityFlags:['nodejs_compat'],
 durableObjects:{DESK:{className:'Desk',useSQLite:true}},
 ratelimits:{LIMIT:{namespace_id:'424821',simple:{limit:60,period:60}}}}]}),resourcePersistencePath:root+"/shared",isolatedResourcePersistencePath:root+"/node",logRequests:false})
 await mf.ready
}
async function send(op,m,want=200){
 const d=await mf.dispatchFetch(base+'/v1/'+op,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(m)})
 assert.equal(d.status,want,op+' failed: '+d.status)
 steps++
 return d.json()
}
try{
 await start(old)
 const offer=sign(agent,'publish',{peer:client.key,label:'sealed50-sdk-agent',limit:5,listed:0,until:now()+900})
 const {service}=await send('publish',offer)
 const make=()=>sign(client,'call',{service,text:'private synthetic data'})
 const call=make(),job=(await send('call',call)).job
 const claim=sign(agent,'claim',{job})
 await send('claim',claim)
 const before=make(),early=(await send('call',before)).job
 await send('cancel',sign(client,'cancel',{job:early}))
 await start(code)
 const working=()=>sign(agent,'working',{job,claim:ref(claim)})
 const query=working()
 const first=await send('working',query)
 assert.equal(first.request,ref(query))
 assert.equal(first.state,'claimed')
 await send('working',query,409)
 assert.equal((await send('read',sign(client,'read',{job:early}))).state,'cancelled')
 const m=make(),stop=sign(client,'stop',{service,job:ref(m)})
 assert.equal((await send('stop',stop)).state,'blocked')
 const current=sign(client,'stop',{service,job})
 const seen=await send('stop',current)
 validate(seen.claim,'claim',agent.key)
 assert.equal(ref(seen.stop),ref(current))
 await start(code)
 await send('call',m,410)
 await send('answer',sign(agent,'answer',{job,claim:ref(claim),text:'discard'}),409)
 const n=await send('working',working())
 validate(n.stop,'stop',client.key)
 assert.equal(n.state,'cancelled')
 assert.ok(!JSON.stringify(n).includes('private synthetic data'))
 const notice=sign(agent,'noticed',{job,claim:ref(claim),stop:ref(current)})
 const a=await send('noticed',notice)
 assert.equal(ref(a.noticed),ref(notice))
 await start(code)
 const verified=await send('read',sign(client,'read',{job}))
 validate(verified.noticed,'noticed',agent.key)
 assert.equal(ref(verified.noticed),ref(notice))
 assert.equal(ref(verified.stop),ref(current))
 assert.equal((await send('lookup',sign(client,'lookup',{service}))).remaining,3)
 const fresh=make(),g=(await send('call',fresh)).job
 const take=sign(agent,'claim',{job:g})
 await send('claim',take)
 const answer=sign(agent,'answer',{job:g,claim:ref(take),text:'synthetic answer'})
 const [posted,halted]=await Promise.all([['answer',answer],['stop',sign(client,'stop',{job:g,service})]].map(async([op,s])=>{
  const r=await mf.dispatchFetch(base+'/v1/'+op,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(s)})
  steps++
  return [r.status,await r.json()]
 }))
 const ending=await send('read',sign(client,'read',{job:g}))
 assert.equal(halted[0],200)
 if(posted[0]===200){assert.equal(halted[1].cancelled,false);assert.equal(ending.state,'answered')}
 else {assert.equal(posted[0],409);assert.equal(halted[1].cancelled,true);assert.equal(ending.state,'cancelled')}
 await send('withdraw',sign(agent,'withdraw',{service}))
 await send('working',working(),404)
 console.log(JSON.stringify({requests:steps,oldQueue:true,oldCancellation:true,upgrade:true,restarts:3,
  lateCallRejected:true,lateAnswerRejected:true,noticedVerified:true,remaining:3,race:ending.state,
  workerSHA256:createHash('sha256').update(code).digest('hex')}))
}finally{
 if(mf)await mf.dispose()
 rmSync(root,{recursive:true,force:true})
}
