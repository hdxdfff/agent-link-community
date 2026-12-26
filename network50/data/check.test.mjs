import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {compare,sha} from './check.mjs'

const example=n=>readFileSync(new URL('./example/'+n+'.json',import.meta.url))
const plan=example('plan')
const encode=o=>Buffer.from(JSON.stringify(o))
const read=side=>JSON.parse(example(side))
const evaluate=(left,right,p=plan)=>compare(p,encode(left),encode(right),sha(p))
function change(row,fn){
  const s=Buffer.from(row.bytes,'base64url').toString()
  row.bytes=Buffer.from(fn(s)).toString('base64url')
}
test('Python fixture crosses both directions with four distinct signed bodies',()=>{
  const p=spawnSync(process.execPath,[fileURLToPath(new URL('./check.mjs',import.meta.url)),'--example'])
  assert.equal(p.status,0)
  const v=JSON.parse(p.stdout)
  assert.equal(v.verdict,'match')
  assert.equal(v.pathAsReported,'offline-fixture')
  assert.equal(v.networkReceipts,'not-evaluated')
  assert.equal(v.checks.length,4)
  assert.equal(new Set(v.checks.map(c=>c.sha256.send[0])).size,4)
  for(const c of v.checks){
    assert.deepEqual(c.sha256.send,c.sha256.deliver)
    assert.ok(c.applicationVerified&&c.observedOnce&&c.bytesMatch)
  }
})
test('reformatting preserves application signatures but changes the DATA body',()=>{
  for(const fmt of [s=>s+' ',s=>JSON.stringify(JSON.parse(s),null,2)+'\n']){
    const right=read('right')
    change(right.events[0],fmt)
    const v=evaluate(read('left'),right),c=v.checks[0]
    assert.equal(v.verdict,'mismatch')
    assert.deepEqual([c.bytesMatch,c.applicationVerified,c.observedOnce],[false,true,true])
  }
})
test('a repeated delivery is a failure even with identical valid signed bytes',()=>{
  const right=read('right')
  right.events.splice(1,0,right.events[0])
  const v=evaluate(read('left'),right),c=v.checks[0]
  assert.equal(v.verdict,'mismatch')
  assert.deepEqual([c.sends,c.deliveries,c.bytesMatch,c.applicationVerified,c.observedOnce],[1,2,true,true,false])
})
test('identical bad signatures and wrongly labelled application data cannot pass',()=>{
  for(const changeBody of [
    s=>s.replace(/"signature":"[^"]+"/,'"signature":"invalid"'),
    s=>s.replace('"receipt_probe"','"other"'),
    s=>s.replace('{"jsonrpc"','{"jsonrpc":"2.0","jsonrpc"'),
    s=>s.replace('"ROLE_USER"','"ROLE_AGENT"')
  ]){
    const l=read('left'),r=read('right')
    for(const row of [l.events[0],r.events[0]])change(row,changeBody)
    const v=evaluate(l,r),c=v.checks[0]
    assert.equal(v.verdict,'mismatch')
    assert.equal(c.bytesMatch,true)
    assert.equal(c.applicationVerified,false)
  }
})
test('absence is conclusive only for a covered endpoint, duplicates remain visible',()=>{
  const l=read('left'),r=read('right')
  r.complete=false
  let v=evaluate(l,r)
  assert.equal(v.verdict,'incomplete')
  assert.equal(v.checks[0].observedOnce,null)
  r.events.shift()
  v=evaluate(l,r)
  assert.equal(v.verdict,'incomplete')
  assert.deepEqual([v.checks[0].applicationVerified,v.checks[0].bytesMatch],[null,null])
  r.complete=true
  assert.equal(evaluate(l,r).verdict,'mismatch')
  r.complete=false
  r.events.push(r.events.at(-1))
  assert.equal(evaluate(l,r).verdict,'mismatch')
})
test('receipt before its own request fails even if both endpoint byte pairs match',()=>{
  const left=read('left')
  left.events.splice(0,2,left.events[1],left.events[0])
  const v=evaluate(left,read('right'))
  assert.equal(v.verdict,'mismatch')
  assert.ok(v.checks.every(c=>c.applicationVerified&&c.observedOnce&&c.bytesMatch))
  assert.deepEqual(v.checks[1].requestBeforeReceipt,{left:false,right:true})
})
test('the external plan pin, explicit gateway and log identity are required',()=>{
  const left=read('left'),right=read('right')
  assert.throws(()=>compare(plan,example('left'),example('right'),'0'.repeat(64)))
  assert.throws(()=>evaluate(left,left))
  assert.throws(()=>evaluate(left,{...right,complete:1}))
  assert.throws(()=>evaluate(left,{...right,ignored:true}))
  const p=read('plan')
  for(const patch of [{path:'isolated-ipvx',gateway:null},{gateway:'both'},{run:'al-ipvx-20261226-01'},
    {requests:[p.requests[0],p.requests[0]]},{right:p.left}]){
    assert.throws(()=>evaluate(left,right,encode({...p,...patch})))
  }
})
test('one approved direction works independently and rejects an additional message',()=>{
  const left=read('left'),right=read('right'),p=read('plan')
  p.requests.pop()
  assert.throws(()=>evaluate(left,right,encode(p)))
  for(const log of [left,right])log.events=log.events.slice(0,2)
  const v=evaluate(left,right,encode(p))
  assert.equal(v.verdict,'match')
  assert.equal(v.checks.length,2)
})
