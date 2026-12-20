import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {inspectStudy} from './observation.mjs'

const file=fileURLToPath(new URL('./late-record.json',import.meta.url))
const sample=()=>JSON.parse(readFileSync(file))
test('A real late signed exchange remains a failed study until the end',()=>{
 const report=inspectStudy(sample())
 assert.equal(report.latestExchanges,3)
 assert.equal(report.strict,'failed')
 assert.equal(report.toleranceSeconds,120)
 assert.deepEqual(report.anomalies,[{index:10,due:1797724942,at:1797725582,offsetSeconds:640}])
})
test('Removing the late sample or editing its time invalidates the signature',()=>{
 for(const mutate of [s=>s.samples.pop(),s=>s.samples.at(-1).at-=640,s=>s.latest[0].response.p.time-=640]){
  const record=sample(),data=JSON.parse(record.p.data)
  mutate(data)
  record.p.data=JSON.stringify(data)
  assert.throws(()=>inspectStudy(record))
 }
})
test('CLI exits with failure on a signed late sample',()=>{
 const check=fileURLToPath(new URL('./check.mjs',import.meta.url))
 const r=spawnSync(process.execPath,[check,file],{encoding:'utf8'})
 assert.equal(r.status,1)
 assert.equal(JSON.parse(r.stdout).strict,'failed')
 assert.match(r.stderr,/timing failed/)
})
