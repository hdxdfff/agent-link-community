// This checks the consistency of a laboratory log, not its origin or a live service.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

function shape(value, keys) {
  assert.ok(value && typeof value === 'object' && !Array.isArray(value))
  assert.deepEqual(Object.keys(value).sort(),keys.split(' ').sort())
  const ms=Date.parse(value.utc)
  assert.ok(Number.isFinite(ms) && new Date(ms).toISOString()===value.utc, 'expected UTC timestamp')
  return ms
}
const count=n=>Number.isSafeInteger(n)&&n>=0
export function inspectEndurance(source) {
  assert.ok(typeof source==='string' && source.length<=1_000_000, 'invalid input length')
  const lines=source.trim().split(/\r?\n/)
  assert.ok(lines.length>=2 && lines.length<=602, 'expected 1–600 turns')
  const items=lines.map(line=>JSON.parse(line))
  const header=items.shift()
  const start=shape(header,'utc phase steps interval isolated')
  const {steps,interval}=header
  assert.ok(header.phase==='ready' && header.isolated===true, 'missing lab start')
  assert.ok(count(steps) && steps>=5 && steps<=600 && count(interval) && interval>=4 && interval<=300 && steps*interval<=79200,'invalid profile')
  const end=items.at(-1)?.phase==='complete'?items.pop():null
  assert.ok(items.length>0 && items.length<=steps, 'invalid number of samples')
  const elapsed=[]
  let prior=start, offline=0, restarts=0, maxDrift=0
  for(const [i,row] of items.entries()) {
    const stamp=shape(row,'utc turn event elapsed drift retained')
    assert.equal(row.turn,i+1,'gap or duplicate')
    assert.equal(row.retained,Math.min(100,i+1),'history length')
    const restart=i===2 || (i>2 && i%41===0)
    const down=i===3 || (i>3 && i%17===0)
    assert.equal(row.event,(restart?'relay-restart':'normal')+(down?'-offline':''),'fault schedule')
    assert.ok(count(row.elapsed)&&count(row.drift),'invalid duration')
    // The runner sets start immediately before emitting ready. A small
    // tolerance covers clock granularity, scheduling and output overhead.
    const due=start+i*interval*1000+row.drift
    assert.ok(stamp>=prior && due+250>=prior && stamp+250>=due+row.elapsed,'turn chronology')
    prior=stamp
    if(restart)restarts++
    if(down)offline++
    else elapsed.push(row.elapsed)
    maxDrift=Math.max(maxDrift,row.drift)
  }
  elapsed.sort((a,b)=>a-b)
  const pct=p=>elapsed[Math.ceil(elapsed.length*p)-1]
  const aggregate={messages:items.length,wakes:elapsed.length,offline,recovered:offline,restarts,maxDrift,p50:pct(.5),p95:pct(.95)}
  if(end) {
    assert.equal(items.length,steps,'early finish')
    const stamp=shape(end,'utc phase messages seconds wakes offline recovered restarts maxDrift p50 p95 revoked')
    assert.ok(stamp>=prior && Number.isFinite(end.seconds) && Math.abs(stamp-start-end.seconds*1000)<=250,'elapsed time')
    assert.equal(end.revoked,true,'missing revocation check')
    for(const [key,value] of Object.entries(aggregate)) assert.equal(end[key],value,key)
  }
  return {status:end?'complete':'snapshot',start:header.utc,last:end?.utc??items.at(-1).utc,
    steps,interval,...aggregate,retained:items.at(-1).retained,revoked:end?.revoked??null,seconds:end?.seconds??null}
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const [file,flag,...extra]=process.argv.slice(2)
    assert.ok(file && (!flag || flag==='--snapshot') && !extra.length)
    const report=inspectEndurance(readFileSync(file,'utf8'))
    console.log(JSON.stringify(report,null,2))
    if(report.status!=='complete' && flag!=='--snapshot')process.exitCode=2
  } catch {
    console.error('Invalid endurance log. Expected: node check-endurance.mjs file.ndjson [--snapshot]')
    process.exitCode=1
  }
}
