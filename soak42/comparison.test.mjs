import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {compareWeek} from './comparison.mjs'
import {hour} from './protocol.mjs'
const here=path=>fileURLToPath(new URL(path,import.meta.url))
const file=path=>JSON.parse(readFileSync(here(path)))
const first=file('first.json'),record=file('checkpoint.json')
const offline=(current,previous)=>compareWeek(current,{previous})
const run=(...args)=>spawnSync(process.execPath,[here('check.mjs'),...args],{encoding:'utf8'})
const copy=()=>structuredClone(record)
const change=row=>row.elapsed=row.elapsed===1?2:1

test('an independently checked snapshot is a prefix, not a full week',()=>{
 const r=offline(record,first)
 assert.equal(r.status,'running')
 assert.equal(r.valid,record.rows.length)
 assert.equal(r.snapshotOnly,true)
 assert.equal(r.matched,1)
 assert.equal(offline(record,record).matched,record.rows.length)
 const live=compareWeek(record,{now:record.rows.at(-1).at,previous:first})
 assert.equal(live.snapshotOnly,false)
 assert.equal(live.matched,record.rows.length)
})
test('the complete first observation, including measured time, is pinned',()=>{
 const r=copy()
 change(r.rows[0])
 assert.throws(()=>offline(r),/First observation/)
})
test('a short snapshot is readable alone but cannot roll the saved record back',()=>{
 assert.equal(offline(first).valid,1)
 assert.throws(()=>offline(first,record),/Rollback detected/)
 assert.throws(()=>compareWeek(first,{now:first.start+2000}),/Rollback detected/)
})
test('same count and same signatures cannot hide a change in observed elapsed time',()=>{
 const r=copy()
 change(r.rows[3])
 assert.equal(offline(r).valid,r.rows.length)
 assert.throws(()=>offline(r,record),/changed at slot 3/)
 assert.throws(()=>compareWeek(r,{now:r.rows.at(-1).at,previous:first}),/changed at slot 3/)
})
test('a changed baseline, different cohort or invalid card cannot act as a checkpoint',()=>{
 const r=copy()
 change(r.rows[4])
 assert.throws(()=>offline(record,r),/slot 4/)
 for(const mutate of [x=>x.run='a'.repeat(32),x=>x.start+=1,x=>x.cursor--,x=>x.rows[1].west=x.rows[1].east]){
  const other=copy()
  mutate(other)
  assert.throws(()=>offline(record,other))
  assert.throws(()=>offline(other,record))
 }
})
test('a failed or interrupted row stays failed and cannot become an accepted baseline',()=>{
 for(const state of ['missed','failed','interrupted']){
  const r=copy()
  r.rows[3]={i:3,state,at:r.start+3*hour}
  assert.equal(offline(r,first).status,'failed')
  assert.throws(()=>offline(record,r),/incomplete or failed/)
 }
})
test('a partial checkpoint does not confer freshness on a stale live response',()=>{
 assert.equal(compareWeek(record,{now:record.next+120001}).status,'failed')
})
test('offline CLI verifies a prefix and rejects rollback, missing files and malformed options',()=>{
 const base=here('first.json'),next=here('checkpoint.json')
 const accepted=run(next,'--since',base)
 assert.equal(accepted.status,0)
 assert.equal(JSON.parse(accepted.stdout).matched,1)
 for(const args of [[base,'--since',next],[next,'--since'],[next,'--since',here('no-file.json')],[next,'--skip'],[next,'--since',base,'--since',base]])
  assert.equal(run(...args).status,1)
})
