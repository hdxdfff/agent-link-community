import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {existsSync,readFileSync,unlinkSync,writeFileSync,mkdtempSync,readdirSync,rmSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {localPair} from './local.mjs'
import {classify} from '../reconcile/read.mjs'
import {localVisit,verifyClosed} from '../protocol.mjs'

const H='left/visit',V='right/visit',S=V+'/received-slot.json'
const routes=['ready','ask','ack','pull','return','closed']
const hash=b=>createHash('sha256').update(b).digest('hex')
const isLocal=r=>{
 assert.equal(r.route,'outbound-only-visitor')
 assert.equal(r.publicRelays,1)
 assert.equal(r.independentOperatorConfirmed,false)
}
test('an offline rehearsal exports only the combined receipt, never overwrites it',t=>{
 const cwd=mkdtempSync(join(tmpdir(),'al-local-visit-'))
 t.after(()=>rmSync(cwd,{recursive:true,force:true,maxRetries:4,retryDelay:120}))
 const entry=fileURLToPath(new URL('./visit.mjs',import.meta.url))
 const cli=(...args)=>spawnSync(process.execPath,[entry,...args],{cwd,encoding:'utf8',windowsHide:true,timeout:60000})
 const first=cli('--zh','--json','--save','evidence')
 assert.equal(first.status,0)
 const r=JSON.parse(first.stdout)
 assert.equal(r.mode,'offline-rehearsal')
 assert.equal(r.publicConnections,0)
 assert.equal(r.simulatedPublicRelays,1)
 assert.equal(r.independentOperatorConfirmed,false)
 assert.equal(r.workAuthorized,false)
 const folder=join(cwd,'evidence'),file=join(folder,'receipt.json')
 assert.deepEqual(readdirSync(folder),['receipt.json'])
 const bytes=readFileSync(file)
 const {bundle,closures}=JSON.parse(bytes)
 assert.equal(verifyClosed(bundle,r.code,closures).signatures,17)
 for(const args of [['--save','evidence'],['--save','--json'],['--zh','--zh'],['--live']]){
  const v=cli(...args)
  assert.equal(v.status,1)
  assert.equal(v.stdout,'')
 }
 assert.deepEqual(readFileSync(file),bytes)
})
function setup(t,visitor='zed'){
 const pair=localPair(true,visitor)
 t.after(pair.dispose)
 const {call,origins,root,hops}=pair
 const exists=path=>existsSync(join(root,path))
 const bytes=path=>readFileSync(join(root,path))
 const host=call(['offer-local-host',H,origins[0],'2'])
 const guest=call(['offer-local-visit',V,origins[0]])
 assert.equal(host.url,origins[0])
 assert.equal(guest.url,'urn:agentlink:local:'+guest.key)
 assert.equal(guest.endpoint,host.url)
 assert.equal(exists('right/wrangler.json'),false)
 assert.equal(exists('right.sqlite'),false)
 const left=call(['review',H,V+'/offer.json'])
 const right=call(['review',V,H+'/offer.json'])
 for(const x of [left,right]){
  isLocal(x)
  assert.equal(x.protocol,localVisit)
  assert.equal(x.commonNamespace,null)
 }
 assert.equal(left.role,'reserve')
 assert.equal(right.role,'visit')
 assert.deepEqual(left.parties,right.parties)
 const code=left.code
 assert.equal(code,right.code)
 assert.equal(call(['reserve',H,code]).workAuthorized,false)
 const pick=()=>{
  assert.equal(call(['share-slot',H,code]).pickupsRemaining,4)
  const r=call(['fetch-slot',V,code])
  isLocal(r)
  assert.equal(r.workAuthorized,false)
  assert.deepEqual(bytes(S),bytes(H+'/slot.json'))
  const inspection=call(['inspect',V,S])
  isLocal(inspection)
  assert.equal(inspection.granted,false)
  assert.equal(exists(V+'/approval.json'),false)
  assert.deepEqual(hops(),[])
 }
 const visit=['visit',V,code,S,'180']
 const interrupt=mode=>{
  const f=join(root,'drop-hop.in')
  writeFileSync(f,mode,{flag:'wx',mode:0o600})
  call(visit,74)
  unlinkSync(f)
  assert.deepEqual(hops(),routes.slice(0,routes.indexOf(mode)+1))
  assert(!exists(V+'/receipt.json'))
 }
 // Query only this exercise's round, never the local identity table.
 const state=which=>{
  const db=new DatabaseSync(join(root,which==='host'?'left.sqlite':'right/visitor.sqlite'),{readOnly:true})
  try{return JSON.parse(db.prepare('SELECT body FROM cases WHERE code=?').get(code).body)}
  finally{db.close()}
 }
 const check=()=>{
  for(const d of [H,V]){
   const summary=call(['status',d])
   isLocal(summary)
   assert.equal(summary.phase,'complete')
   assert.equal(summary.bothClosuresVerified,true)
  }
  assert.deepEqual(bytes(H+'/receipt.json'),bytes(V+'/receipt.json'))
  const r=call(['receipt',H+'/receipt.json',code])
  isLocal(r)
  assert.equal(r.protocol,localVisit)
  assert.equal(r.sameNamespace,null)
  assert.equal(r.signatures,17)
  assert.equal(r.modelCalls,0)
  assert.equal(r.closures,2)
  const v=classify(code,pair.read(V+'/receipt.json'))
  isLocal(v)
  assert.equal(v.jointCompletion,true)
  assert.equal(v.workAuthorized,false)
  const prev=hops()
  call(['collect',H]);call(['collect',V]);call(visit,1)
  assert.deepEqual(hops(),prev)
 }
 return {pair,call,code,visit,pick,interrupt,state,check,bytes,exists,hops}
}

for(const [i,mode] of routes.entries()){
 test('outbound visitor survives a process exit after the relay commits '+mode,t=>{
  const {pair,call,interrupt,state,pick,check,hops,bytes}=setup(t,i%2?'alba':'zed')
  pick()
  interrupt(mode)
  const offer=hash(bytes(V+'/offer.json')),approval=hash(bytes(V+'/approval.json'))
  const before=state('host')
  pair.at(pair.start+4)
  const h=call(['status',H]),s=call(['status',V])
  assert.equal(h.phase,mode==='closed'?'complete':'active')
  assert.equal(s.phase,mode==='closed'?'complete':'active')
  assert.equal(s.bothClosuresVerified??false,false)
  if(mode==='closed')assert.equal(h.bothClosuresVerified,true)
  const seen=hops()
  assert.equal(call([mode==='closed'?'collect':'resume',V]).bothClosuresVerified,true)
  assert.deepEqual(hops(),[...seen,...routes.slice(i)])
  assert.equal(hash(bytes(V+'/offer.json')),offer)
  assert.equal(hash(bytes(V+'/approval.json')),approval)
  const after=state('host')
  for(let j=0;j<2;j++){
   for(const [k,v] of Object.entries(before.legs[j]??{}))assert.deepEqual(after.legs[j][k],v)
  }
  assert.deepEqual(after.legs,state('visitor').legs)
  check()
 })
}
// The visitor's attempt log cannot distinguish two different relay states.
// Check the simulated host independently, then resume the same signed round.
for(const committed of [false,true]){
 test('lost reverse challenge '+(committed?'after':'before')+' relay storage',t=>{
  const {pair,call,code,pick,state,hops,exists,check}=setup(t)
  pick()
  const flag=join(pair.root,committed?'drop-hop.in':'drop-before.in')
  writeFileSync(flag,'pull',{flag:'wx',mode:0o600})
  call(['visit',V,code,S,'120'],committed?74:1)
  unlinkSync(flag)
  pair.at(pair.start+3)
  assert.deepEqual(hops(),['ready','ask','ack','pull'])
  const host=state('host'),visitor=state('visitor'),side=host.side
  assert.ok(host.legs[1-side]?.ack)
  const prior=host.legs[side]?.challenge
  assert.equal(Boolean(prior),committed)
  assert.ok(!visitor.legs[side]?.challenge)
  for(const d of [H,V]){
   const view=call(['status',d])
   assert.equal(view.phase,'active')
   assert.ok(!view.bothClosuresVerified)
   assert.ok(!exists(d+'/receipt.json'))
  }
  assert.equal(call(['resume',V]).bothClosuresVerified,true)
  const after=state('host')
  assert.deepEqual(after.legs[1-side],host.legs[1-side])
  if(committed)assert.deepEqual(after.legs[side].challenge,prior)
  assert.deepEqual(hops(),['ready','ask','ack','pull','pull','return','closed'])
  check()
 })
}

test('a holder may use the original private file with no network pickup',t=>{
 const {call,code,check,hops,exists}=setup(t)
 call(['fetch-slot',V,code],1)
 assert(!exists(S))
 assert.equal(call(['visit',V,code,H+'/slot.json','80']).bothClosuresVerified,true)
 assert.deepEqual(hops(),routes)
 check()
})
test('reservation, inspection and receipt are not permission to start a check',t=>{
 const {call,code,pick,exists,hops,visit}=setup(t)
 call(['fetch-slot',V,code],1)
 pick()
 call(['resume',V],1);call(['collect',V],1)
 call(['visit',V,'0'.repeat(64),S,'80'],1)
 assert(!exists(V+'/approval.json'))
 assert.deepEqual(hops(),[])
 assert.equal(call(['close',H]).phase,'closed')
 assert.match(call(visit,2),/Unpaired visitor closed/)
 assert.deepEqual(hops(),['ready'])
 for(const d of [H,V]){
  assert.equal(call(['status',d]).phase,'closed')
  assert(!exists(d+'/record.json'))
 }
})
for(const mode of ['pull','return']){
 test('a revoked host refuses a visitor with saved progress at '+mode,t=>{
  const {call,interrupt,state,pick,hops,exists}=setup(t)
  pick();interrupt(mode)
  const saved=state('visitor').legs
  const prior=hops()
  assert.equal(call(['close',H]).phase,'closed')
  call(['resume',V],1)
  assert.deepEqual(hops(),[...prior,mode])
  assert.deepEqual(saved,state('visitor').legs)
  assert.equal(call(['close',V]).phase,'closed')
  for(const d of [H,V])assert(!exists(d+'/receipt.json'))
 })
}
test('the host can still cancel after local completion, before the proof returns',t=>{
 const {pair,code,call,pick,hops,exists}=setup(t)
 pick()
 const flag=join(pair.root,'drop-before.in')
 writeFileSync(flag,'closed',{flag:'wx',mode:0o600})
 call(['visit',V,code,S,'120'],2)
 unlinkSync(flag)
 assert.equal(call(['status',H]).phase,'active')
 assert.equal(call(['status',V]).bothClosuresVerified,false)
 assert.equal(call(['close',H]).phase,'closed')
 const previous=hops()
 const review=call(['history',H,V+'/record.json',code])
 isLocal(review)
 assert.equal(review.status,'cancelled')
 assert.equal(review.bothClosuresVerified,false)
 assert.deepEqual(previous,hops())
 assert(!exists(H+'/receipt.json')&&!exists(V+'/receipt.json'))
})
test('clock expiry keeps both persisted nodes terminal, even across a fresh process',t=>{
 const {pair,call,interrupt,pick,hops,exists}=setup(t)
 pick();interrupt('pull')
 pair.at(pair.start+180)
 const before=hops()
 for(const d of [H,V]){
  assert.equal(call(['status',d]).phase,'expired')
  assert.match(call(['resume',d],1),/Approval window closed/)
  assert(!exists(d+'/receipt.json'))
 }
 assert.deepEqual(hops(),before)
})
test('a profile-wide lock rejects a second process and a missing SQLite identity is not replaced',t=>{
 const {pair,call,code,exists,hops}=setup(t)
 const lock=new DatabaseSync(join(pair.root,'right/visitor.lock'))
 try{
  lock.exec('BEGIN EXCLUSIVE')
  call(['fetch-slot',V,code],1)
  call(['offer-local-visit','right/another',pair.origins[0]],1)
  assert(!exists('right/another'))
 }finally{lock.close()}
 const path=join(pair.root,'right/visitor.sqlite')
 call(['share-slot',H,code])
 unlinkSync(path)
 call(['fetch-slot',V,code],1)
 call(['visit',V,code,H+'/slot.json','120'],1)
 assert.equal(call(['slot-status',H]).pickupsRemaining,4)
 assert(!exists(S)&&!exists(V+'/approval.json'))
 call(['offer-local-visit','right/another',pair.origins[0]],1)
 call(['status',V],1)
 assert(!exists('right/visitor.sqlite')&&!exists('right/another'))
 assert.deepEqual(hops(),[])
})
test('a different profile pin blocks both the public pickup and new local offers',t=>{
 const {pair,call,code,hops,exists}=setup(t)
 call(['share-slot',H,code])
 const pin=pair.read('right/relay.json')
 writeFileSync(join(pair.root,'right/relay.json'),JSON.stringify({...pin,owner:pin.key}))
 call(['fetch-slot',V,code],1)
 call(['offer-local-visit','right/another',pair.origins[0]],1)
 assert(!exists(S)&&!exists('right/another'))
 assert.equal(call(['slot-status',H]).pickupsRemaining,4)
 assert.deepEqual(hops(),[])
})
test('after both closures, late collection only fetches the original proof',t=>{
 const {pair,call,interrupt,pick,check,state,hops}=setup(t)
 pick();interrupt('closed')
 const done=state('host')
 pair.at(pair.start+900)
 assert.equal(call(['collect',V]).bothClosuresVerified,true)
 assert.deepEqual(state('host').legs,done.legs)
 assert.deepEqual(hops(),[...routes,'closed'])
 check()
})
