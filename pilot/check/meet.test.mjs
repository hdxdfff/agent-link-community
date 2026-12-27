import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,existsSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'
import {localPair} from './local.mjs'
import {lifetime} from '../meet.mjs'

function prepare(t,separate=true){
 const p=localPair(separate)
 t.after(p.dispose)
 const {call,origins}=p
 const h='left/new',v='right/new'
 const run=(op,d,target,rc=0)=>call(['meet',op,d,...(target?[target]:[]),'--json'],rc)
 call(['offer-wait',h,origins[0],'2'])
 call(['offer-visit',v,origins[1]])
 const a=run('address',h),b=run('address',v)
 assert.equal(a.connections+b.connections,0)
 assert.equal(a.workAuthorized||b.workAuthorized,false)
 assert.equal(b.role,'visit')
 assert.equal(a.role,'reserve')
 const H=a.address,V=b.address
 const both=()=>{
  assert.equal(run('share',h,V).remaining,4)
  assert.equal(run('share',v,H).remaining,4)
 }
 const none=()=>{
  assert.deepEqual(p.hops(),[])
  for(const d of [h,v])for(const f of ['approval.json','receipt.json','slot.json','received-slot.json'])
   assert.equal(existsSync(join(p.root,d,f)),false)
 }
 const drop=(op,d,target)=>{
  const f=join(p.root,'drop-meet.in')
  writeFileSync(f,op)
  try{run(op,d,target,75)}finally{unlinkSync(f)}
 }
 return {p,h,v,H,V,run,call,none,drop,both}
}

test('no file exchange: only the two independent approvals unlock one request each way',t=>{
 const {p,h,v,H,V,run,call,none,both}=prepare(t)
 run('receive',h,null,1)
 run('share',h,H,1)
 both()
 const a=run('receive',h),b=run('receive',v)
 assert.equal(a.code,b.code)
 assert.equal(a.commonNamespace,false)
 assert.equal(a.independentOperatorConfirmed,false)
 assert.equal(a.source,'encrypted')
 assert.equal(b.source,'encrypted')
 assert.equal(a.workAuthorized||b.workAuthorized,false)
 assert.equal(run('receive',v).source,'local')
 assert.equal(run('state',h).remaining,3)
 none()
 const {code}=a
 call(['reserve',h,'0'.repeat(64)],1)
 none()
 assert.equal(call(['reserve',h,code]).workAuthorized,false)
 assert.equal(run('state',h).phase,'matched')
 run('stop',h,null,1)
 assert.equal(call(['share-slot',h,code]).pickupsRemaining,4)
 assert.equal(call(['fetch-slot',v,code]).workAuthorized,false)
 const inv=v+'/received-slot.json'
 assert.equal(call(['inspect',v,inv]).granted,false)
 assert.equal(p.count(),0)
 assert.equal(call(['visit',v,code,inv,'120']).bothClosuresVerified,true)
 assert.equal(run('state',v).phase,'matched')
 assert.equal(p.count(),2)
 assert.equal(call(['status',h]).bothClosuresVerified,true)
 assert.deepEqual(readFileSync(join(p.root,h,'receipt.json')),readFileSync(join(p.root,v,'receipt.json')))
 const r=call(['receipt',h+'/receipt.json',code])
 assert.equal(r.signatures,17)
 assert.equal(r.closures,2)
})

test('no duplicate copies on a saved response, one lost encrypted response counts once',t=>{
 const {h,v,H,V,run,none,drop}=prepare(t,false)
 drop('share',h,V)
 assert.equal(run('state',h).phase,'shared')
 assert.equal(run('share',h,V).remaining,4)
 assert.equal(run('share',v,H).commonNamespace,true)
 drop('receive',v)
 assert.equal(run('state',h).remaining,3)
 assert.equal(run('share',h,V).remaining,3)
 const saved=run('receive',v)
 assert.equal(saved.commonNamespace,true)
 assert.equal(run('receive',v).code,saved.code)
 assert.equal(run('state',h).remaining,2)
 none()
})

test('a lost stop reply never allows the old client path to reserve',t=>{
 const {h,v,V,run,call,none,both,drop}=prepare(t)
 both()
 const {code}=run('receive',h)
 drop('stop',h)
 assert.equal(run('state',h).stopRecorded,true)
 assert.equal(run('stop',h).phase,'stopped')
 run('receive',v,null,1)
 run('share',h,V,1)
 call(['reserve',h,code],1)
 none()
})

test('a different contact cannot replace the target with a later file import',t=>{
 const {p,h,run,call,none,both}=prepare(t)
 both()
 call(['offer-visit','right/second',p.origins[1]])
 const other=run('address','right/second').address
 run('share',h,other,1)
 call(['review',h,'right/second/offer.json'],1)
 assert.equal(existsSync(join(p.root,h,'peer.json')),false)
 assert.equal(run('receive',h).phase,'review')
 none()
})

test('closing before admission retires any outstanding offer even if the stop reply is lost',t=>{
 const {p,h,v,run,call,none,both}=prepare(t)
 both()
 run('receive',h)
 const file=join(p.root,'drop-meet.in')
 writeFileSync(file,'stop')
 try{call(['close',h],75)}finally{unlinkSync(file)}
 const v1=call(['close',h])
 assert.equal(v1.phase,'closed')
 assert.equal(v1.offerSharing,'stopped')
 run('receive',v,null,1)
 none()
})

test('a typo in the contact is detected before it locks a partner into this round',t=>{
 const {p,h,V,run,none}=prepare(t)
 run('share',h,V.replace('right','wrong'),1)
 assert(!existsSync(join(p.root,h,'meeting.json')))
 assert.equal(run('share',h,V).remaining,4)
 none()
})

test('sharing expires on its own clock with no effect on a future independent trial',t=>{
 const {p,h,v,V,run,none,both}=prepare(t)
 both()
 p.at(p.start+lifetime)
 assert.equal(run('state',h).phase,'expired')
 run('share',h,V,1)
 run('receive',v,null,1)
 run('address',h,null,1)
 none()
})
