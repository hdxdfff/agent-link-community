import test from 'node:test'
import assert from 'node:assert/strict'
import {keypair,stamp,now,ref,id} from '../federation/wire.mjs'
import {jobs,digest,consent,other,sides,models,question} from '../first46/service.mjs'
import {attest,review,reconcile} from './bilateral.mjs'
import native from './native.json' with {type:'json'}
import left from './left-closed.json' with {type:'json'}
import right from './right-closed.json' with {type:'json'}
test('pinned live closure cards cannot be swapped',()=>{
 const d=digest(native.bundle.plan)
 assert.deepEqual(review({...native,closed:{left,right}},d).results,native.result)
 assert.throws(()=>review({...native,closed:{right:left,left:right}},d))
})
test('two authorized owners must confirm the identical closed session, different namespaces do not prove human ownership',t=>{
 // Advance one whole second per clock read so neither approval can
 // accidentally share the instant at which the fixture was created.
 const startMs=Date.now()
 let ticks=0
 t.mock.method(Date,'now',()=>startMs+1000*(ticks++))
 const start=now(),plan={id:id(),start,until:start+900},bundle={plan},rows={},closed={},keys={}
 for(const s of sides){
  const owner=keypair(),agent=keypair(),runtime=keypair()
  keys[s]={owner,runtime,agent}
  plan[s]={url:'https://al46-sample.'+s+'.workers.dev',agent:agent.key,runtime:runtime.key,owner:owner.key}
 }
 const d=digest(plan),record={bundle,rows,closed}
 for(const s of sides){
  const {agent,owner}=keys[s]
  bundle[s]=consent(plan,s,owner,agent,d)
 }
 const at=now()
 for(const s of sides){
  const {runtime}=keys[s],b=other(s)
  const ask=time=>stamp(runtime,'compute46',{digest:d,to:plan[b].runtime,model:models[s],value:jobs[s].value,at:time})
  const first=bundle[sides[0]].grant.p.at,last=bundle[sides[1]].grant.p.at
  assert.ok(first<last&&last<at)
  assert.throws(()=>question(bundle,s,ask(first)))
  assert.equal(question(bundle,s,ask(last)).at,last)
  const q=ask(at)
  const r=stamp(keys[b].runtime,'result46',{request:ref(q),model:models[b],value:jobs[s].result,at})
  rows[s]={q,r,receipt:stamp(runtime,'received46',{result:ref(r),at})}
  closed[s]=stamp(runtime,'runtime46',{origin:plan[s].url,at,side:s,active:0})
 }
 const acks=Object.fromEntries(sides.map(s=>[s,attest(record,d,s,keys[s].owner)]))
 const report=reconcile(record,d,acks)
 assert.equal(report.independentOwnership,null)
 assert.equal(report.separateNamespaces,true)
 assert.throws(()=>reconcile(record,d,{...acks,right:acks.left}))
 assert.throws(()=>attest(record,d,'right',keys.left.owner))
 assert.throws(()=>reconcile(record,'wrong',acks))
})
