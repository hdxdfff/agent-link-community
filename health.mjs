// Independent verifier. This job makes only read-only requests to the two published nodes.
import {createPublicKey,verify} from 'node:crypto'
import assert from 'node:assert/strict'
import {verifyTranscript,digest,now,wire,isId} from './pair.mjs'
const relay='aZt7pOWJO2zvf6gPh4pl3rUiF2AlLhTnknjOe0PVXOE'
const witness='JK0tNXFUaCCEBr8jKD2QZzDi-tvaMHO9q113bDebEkg'
const outputs=new Map([['replay','REPLAY_SUPPRESSED'],['timeout','RECEIPT_REUSED']])
function signature(m,k,op){
 assert.ok(m.key===k&&m.p.op===op&&Object.values(m.p).every(v=>typeof v==='string'||Number.isSafeInteger(v)))
 const pub=createPublicKey({key:{kty:'OKP',crv:'Ed25519',x:k},format:'jwk'})
 assert.ok(verify(null,wire(m.p),pub,Buffer.from(m.signature,'base64url')))
}
const ids=new Set()
for(const [name,a,b,which] of [['pair34',relay,witness,'replay'],['witness34',witness,relay,'timeout']]){
 async function get(path){
  const r=await fetch('https://agent-link-'+name+'.agentlink-lab.workers.dev/v1/'+path,
   {redirect:'error',signal:AbortSignal.timeout(18000)})
  assert.ok(r.ok)
  const s=await r.text()
  assert.ok(s.length<65536)
  return JSON.parse(s)
 }
 const status=await get('status')
 signature(status,a,'relay-status')
 const s=JSON.parse(status.p.data)
 assert.ok(Math.abs(now()-status.p.time)<120&&Math.abs(now()-s.tick.done)<4500)
 if(a===relay){
  assert.ok(Math.abs(now()-s.monitor.at)<4500)
  const pages=Object.values(s.monitor.github)
  const intake=Object.values(s.monitor.intake)
  assert.ok(pages.length>=13&&pages.every(x=>x.tracked>0&&x.tracked===x.matched))
  assert.ok(intake.length===3&&intake.every(x=>Number.isSafeInteger(x.n)))
  console.log('Required GitHub pages and three signed intake aggregates checked:',pages.length)
 }
 const t=await get('sample')
 const challenge=verifyTranscript(t,a,b)
 assert.ok(Math.abs(now()-t.ack.p.time)<4500&&!ids.has(challenge.exchange))
 ids.add(challenge.exchange)
 const {request:q,report:r,ack:c}=await get('service')
 signature(q,a,'brief');signature(r,b,'report');signature(c,a,'received')
 assert.ok(isId(q.p.id)&&!ids.has(q.p.id))
 ids.add(q.p.id)
 for(const [m,from,to] of [[q,a,b],[r,b,a],[c,a,b]]){
  assert.ok(m.p.scope==='al35/incident-v2'&&m.p.from===from&&m.p.to===to&&m.p.id===q.p.id&&m.p.case===which)
  assert.ok(Math.abs(m.p.time-c.p.time)<=240&&Math.abs(now()-m.p.time)<=50400)
 }
 assert.ok(r.p.prev===digest(q)&&c.p.prev===digest(r))
 assert.ok(r.p.text===outputs.get(which)&&r.p.model==='@cf/meta/llama-3.1-8b-instruct-fp8-fast')
 console.log(name,challenge.exchange,q.p.id,'signed sample and incident verdict OK')
}
