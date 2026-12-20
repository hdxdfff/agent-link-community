import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {mkdtempSync,readFileSync,writeFileSync,rmSync,readdirSync} from 'node:fs'
import {pair} from './fixture.mjs'
import {reserve,visit,verifyClosed} from './protocol.mjs'
import {verifyAfterClose} from './after-close.mjs'
import {stamp} from '../mesh/wire.mjs'

const cli=fileURLToPath(new URL('./cli.mjs',import.meta.url))
async function loss(t,h,cancel=true){
 const g=1-h,wait=[0,0]
 wait[h]=3600
 let dropped=false
 const w=await pair(t,{wait,intercept:async({i,mode},go)=>{
  const response=await go()
  if(!dropped&&i===g&&mode==='ack'&&response.ok){
   dropped=true
   return new Response('lost',{status:502})
  }
  return response
 }})
 const {deal,owners,agents,run,votes}=w,code=deal.code
 votes[h]=reserve(deal,h,owners[h],agents[h].signing)
 const slot=(await run(h,'open')).invitation
 votes[g]=visit(deal,g,owners[g],agents[g].signing,slot,300)
 await run(g,'open')
 await assert.rejects(run(g,'step'))
 assert(dropped)
 const {bundle,closed}=await run(g,'status')
 assert.equal((await run(h,'status')).phase,'active')
 const before=w.requests.filter(r=>['ask','ack'].includes(r.mode)).length
 assert.equal(before,4)
 w.advance(4)
 if(!cancel){
  await run(g,'collect')
  await run(g,'collect')
  assert.equal((await run(h,'status')).phase,'complete')
  assert.equal(w.requests.filter(r=>r.mode==='closed').length,1)
  assert.equal(w.requests.filter(r=>['ask','ack'].includes(r.mode)).length,before)
  return
 }
 const a=await run(h,'close')
 assert.equal(a.phase,'closed')
 assert(!a.bundle)
 assert.equal(a.closed.p.summary,'')
 w.reboot()
 await assert.rejects(run(g,'collect'),{status:410})
 assert.deepEqual(await run(h,'status'),a)
 assert.equal(w.requests.filter(r=>['ask','ack'].includes(r.mode)).length,before)
 const local={offer:deal.entries[h],approval:votes[h],slot,closing:{code},closure:{closed:a.closed}}
 return {w,code,local,peer:{bundle,closed}}
}
for(const h of [0,1]){
 test('active host '+h+': matching closure recovers proof without another ask or ack',t=>loss(t,h,false))
 test('stopped host '+h+': historical evidence is idempotent and cannot complete a trial',async t=>{
  const {w,code,local,peer}=await loss(t,h)
  const before=structuredClone({local,peer}),n=w.requests.length
  const a=verifyAfterClose(local,peer,code)
  assert.equal(a.status,'cancelled')
  assert.equal(a.phase,'closed')
  assert.equal(a.history,'peer-confirmed')
  assert.equal(a.action,'none')
  assert.equal(a.workAuthorized,false)
  assert.equal(a.bothClosuresVerified,false)
  assert.equal(a.signatures,17)
  assert.equal(a.completionClosures,1)
  w.advance(3*86400)
  assert.deepEqual(verifyAfterClose(local,peer,code),a)
  assert.deepEqual({local,peer},before)
  assert.equal(w.requests.length,n)
  const pair=h?[peer.closed,local.closure.closed]:[local.closure.closed,peer.closed]
  assert.throws(()=>verifyClosed(peer.bundle,code,pair))
 })
}
test('reject altered offers, mismatched slot, wrong code, forged or conflicting claims and expired stops',async t=>{
 const {w,code,local,peer}=await loss(t,0)
 assert.throws(()=>verifyAfterClose(local,peer,'0'.repeat(64)))
 for(const corrupt of [
  a=>a.closing.code='1'.repeat(64),
  a=>a.offer.binding.p.wait+=3600,
  a=>a.approval.job.p.at++,
  a=>a.slot.slot.p.at++,
  a=>a.slot.reservation.owner.p.id='0'.repeat(32),
  a=>a.closure.closed.p.at++,
  (a,b)=>b.closed.p.side=0,
  (a,b)=>b.bundle.legs[0].ack.p.at++,
  (a,b)=>b.bundle.legs.reverse(),
  (a,b)=>b.bundle.legs[1].ack=b.bundle.legs[0].ack,
  (a,b)=>b.extra='ignore',
  a=>a.closure.closed=stamp(w.nodes[0].key,'trial.closed',{...a.closure.closed.p,state:'expired'}),
  a=>a.closure.closed=stamp(w.nodes[0].key,'trial.closed',{...a.closure.closed.p,at:a.closure.closed.p.until}),
  a=>a.closure.closed=stamp(w.nodes[0].key,'trial.closed',{...a.closure.closed.p,summary:'f'.repeat(64)}),
  (a,b)=>b.closed=stamp(w.nodes[1].key,'trial.closed',{...b.closed.p,summary:'0'.repeat(64)}),
  (a,b)=>b.closed=stamp(w.nodes[1].key,'trial.closed',{...b.closed.p,until:b.closed.p.until+1}),
 ]){
  const [a,b]=structuredClone([local,peer])
  corrupt(a,b)
  assert.throws(()=>verifyAfterClose(a,b,code),String(corrupt))
 }
})
test('offline CLI needs no private keys, tolerates no altered or repeated field, creates no files',async t=>{
 const {local,peer,code}=await loss(t,1)
 const dir=mkdtempSync(join(tmpdir(),'al-history-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const file=(name,value)=>writeFileSync(join(dir,name),value,{mode:0o600})
 for(const [name,value] of Object.entries(local))file(name+'.json',JSON.stringify(value,null,2)+'\n')
 file('record.json',JSON.stringify(peer,null,2)+'\n')
 file('mixed.json','{"closed":null,'+JSON.stringify(peer).slice(1))
 file('trust-only.mjs',"globalThis.fetch=()=>process.exit(71)")
 const snapshot=()=>Object.fromEntries(readdirSync(dir).map(f=>[f,readFileSync(join(dir,f),'utf8')]))
 const before=snapshot()
 const call=(input,key,status=0)=>{
  const p=spawnSync(process.execPath,['--import','./trust-only.mjs',cli,'history',dir,input,key],{cwd:dir,encoding:'utf8',timeout:10000})
  assert.equal(p.status,status,p.stderr)
  if(status){assert.equal(p.stdout,'');assert.match(p.stderr,/stop in force/);return}
  return JSON.parse(p.stdout)
 }
 const r=call('record.json',code)
 assert.deepEqual(r,verifyAfterClose(local,peer,code))
 assert.deepEqual(call('record.json',code),r)
 call('record.json','9'.repeat(64),1)
 call('mixed.json',code,1)
 call('closure.json',code,1)
 assert.deepEqual(snapshot(),before)
})
