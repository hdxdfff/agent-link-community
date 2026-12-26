import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inspectEndurance} from './check-endurance.mjs'

const utc=ms=>new Date(Date.UTC(2026,0,1)+ms).toISOString()
const run=(rows)=>inspectEndurance(rows.map(x=>JSON.stringify(x)).join('\r\n')+'\r\n')
const header={phase:'ready',steps:6,interval:5,utc:utc(0),isolated:true}
const rows=[50,100,200,900,300,20].map((elapsed,i)=>({
  utc:utc(i*5000+elapsed+100),turn:i+1,retained:i+1,drift:i,elapsed,
  event:i===2?'relay-restart':i===3?'normal-offline':'normal'
}))
const finish={phase:'complete',utc:utc(26000),messages:6,seconds:26,wakes:5,offline:1,recovered:1,restarts:1,maxDrift:5,p50:100,p95:300,revoked:true}
test('an interrupted lab run cannot claim completion or revocation',()=>{
  for(let n=1;n<=rows.length;n++) {
    const r=run([header,...rows.slice(0,n)])
    assert.equal(r.messages,n)
    assert.equal(r.status,'snapshot')
    assert.equal(r.revoked,null)
  }
  assert.throws(()=>run([header,...rows,{phase:'failed'}]))
  assert.throws(()=>run([header,...rows.slice(0,-1),finish]))
})
test('recomputes nearest-rank latencies excluding offline delivery and matches all final checks',()=>{
  const result=run([header,...rows,finish])
  assert.equal(result.status,'complete')
  assert.equal(result.p50,100)
  assert.equal(result.p95,300)
  assert.equal(result.revoked,true)
  for(const key of Object.keys(finish))assert.throws(()=>run([header,...rows,{...finish,[key]:false}]))
})
test('gaps, duplicates, wrong events and impossible times fail before summary',()=>{
  for(const change of [{event:'normal'}, {elapsed:5000}, {drift:999999}, {elapsed:-1}, {utc:utc(4999)}, {turn:4}, {retained:1}, {extra:'field'}])
    assert.throws(()=>run([header,rows[0],rows[1],{...rows[2],...change}]))
  assert.throws(()=>run([header,rows[1]]))
  assert.throws(()=>run([header,rows[0],rows[0]]))
  assert.throws(()=>run([{...header,isolated:false},...rows]))
  assert.throws(()=>run([{...header,steps:600,interval:300},...rows]))
  assert.throws(()=>run([header,...rows,finish,finish]))
})
test('rolling history plateaus at 100 with repeated restarts and offline delivery',()=>{
  const log=[{...header,steps:360,interval:220}]
  const reboots=new Set([3,42,83,124,165,206,247,288,329])
  const down=new Set([4,...Array.from({length:21},(_,i)=>(i+1)*17+1)])
  for(let n=1;n<=360;n++)log.push({turn:n,utc:utc((n-1)*220000+500),elapsed:20,drift:1,
    event:(reboots.has(n)?'relay-restart':'normal')+(down.has(n)?'-offline':''),retained:Math.min(100,n)})
  const result=run(log)
  assert.equal(result.wakes,338)
  assert.equal(result.offline,22)
  assert.equal(result.restarts,9)
  assert.equal(result.status,'snapshot')
  for(const retained of [99,101]) {
    log[101].retained=retained
    assert.throws(()=>run(log))
  }
})
