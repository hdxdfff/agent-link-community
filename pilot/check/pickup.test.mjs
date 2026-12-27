import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync,writeFileSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'
import {localPair} from './local.mjs'

function booking(t){
 const p=localPair(true)
 t.after(p.dispose)
 const {call,origins}=p
 const host='left/agreed',visitor='right/agreed'
 call(['offer-wait',host,origins[0],'2'])
 call(['offer-visit',visitor,origins[1]])
 const {code}=call(['review',host,visitor+'/offer.json'])
 assert.equal(call(['review',visitor,host+'/offer.json']).code,code)
 const initial=call(['reserve',host,code])
 assert.equal(initial.workAuthorized,false)
 const file=visitor+'/received-slot.json'
 const bytes=name=>readFileSync(join(p.root,name))
 const exists=name=>existsSync(join(p.root,name))
 const status=()=>call(['slot-status',host])
 const fetch=['fetch-slot',visitor,code]
 const visit=['visit',visitor,code,file,'45']
 const share=['share-slot',host,code]
 const noWork=()=>{
  assert.equal(exists(visitor+'/approval.json'),false)
  assert.deepEqual(p.hops(),[])
  for(const d of [host,visitor])for(const f of ['receipt.json','record.json'])assert.equal(exists(d+'/'+f),false)
 }
 return {p,host,visitor,code,initial,file,bytes,exists,status,fetch,visit,share,noWork,call}
}

test('a lost encrypted invitation can be fetched again after a restart without authorizing either task',t=>{
 const {p,host,visitor,code,initial,file,bytes,exists,status,fetch,visit,share,noWork,call}=booking(t)
 assert.equal(status().pickupEnabled,false)
 assert.match(call(fetch,1),/Check identities/)
 const wrong=(code[0]==='f'?'a':'f')+code.slice(1)
 call(['share-slot',host,wrong],1)
 assert.equal(status().pickupEnabled,false)
 assert.equal(call(share).pickupsRemaining,4)
 call(['fetch-slot',visitor,wrong],1)
 call(['share-slot',visitor,code],1)
 call(['fetch-slot',host,code],1)
 assert.equal(status().pickupsRemaining,4)
 const fault=join(p.root,'drop-slot.in')
 writeFileSync(fault,'once',{mode:0o600,flag:'wx'})
 call(fetch,73)
 unlinkSync(fault)
 assert.equal(exists(file),false)
 assert.equal(status().pickupsRemaining,3)
 assert.equal(call(share).pickupsRemaining,3)
 assert.deepEqual(call(['status',host]),initial)
 noWork()
 p.at(p.start+60)
 assert.equal(call(fetch).workAuthorized,false)
 assert.deepEqual(bytes(file),bytes(host+'/slot.json'))
 call(fetch,1)
 assert.equal(status().pickupsRemaining,2)
 assert.equal(call(['inspect',visitor,file]).granted,false)
 noWork()
 assert.equal(call(visit).bothClosuresVerified,true)
 assert.equal(status().pickupEnabled,false)
 assert.deepEqual(bytes(host+'/receipt.json'),bytes(visitor+'/receipt.json'))
 const proof=call(['receipt',host+'/receipt.json',code])
 assert.equal(proof.signatures,17)
 assert.equal(proof.closures,2)
 call(visit,1)
 call(fetch,1)
 assert.equal(p.count(),2)
})

test('revoking after a saved handoff stops both clients before the first ask',t=>{
 const {p,host,visitor,file,exists,status,fetch,visit,share,noWork,call}=booking(t)
 call(share)
 call(fetch)
 noWork()
 assert.equal(call(['close',host]).phase,'closed')
 assert.equal(status().pickupEnabled,false)
 assert.equal(call(['inspect',visitor,file]).signatureVerified,true)
 assert.match(call(visit,2),/Unpaired visitor closed/)
 for(const d of [host,visitor]){
  assert.equal(call(['status',d]).phase,'closed')
  assert.equal(exists(d+'/record.json'),false)
 }
 assert.equal(p.count(),0)
})

test('a booked relay can stop offering pickup before the appointment ends',t=>{
 const {p,host,file,exists,status,fetch,share,noWork,call}=booking(t)
 call(share)
 p.at(p.start+7200-29)
 const v=status()
 assert.equal(v.phase,'reserved')
 assert.equal(v.pickupEnabled,false)
 call(fetch,1)
 assert.equal(exists(file),false)
 noWork()
 assert.equal(call(['close',host]).phase,'closed')
})
