import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {assess,hour} from './protocol.mjs'
const read=f=>JSON.parse(fs.readFileSync(new URL(f,import.meta.url)))
const sample=read('first.json'),pins=read('../federation/pins.json')
test('signed first sample binds both card keys, run, slot and payload',()=>{
 const t=sample.start+35000
 assert.equal(assess(sample,t,pins).status,'running')
 for(const edit of [s=>s.run='1'.repeat(32),s=>s.rows[0].i++,s=>s.rows[0].east=s.rows[0].west,
   s=>s.rows[0].receipt.p.time++,s=>s.rows[0].at+=121000,s=>s.rows.push(s.rows[0])]){
  const r=structuredClone(sample);edit(r)
  assert.throws(()=>assess(r,t,pins))
 }
})
test('missing, skipped, interrupted, delayed, failed or disarmed probes cannot pass',()=>{
 const t=sample.start+hour
 for(const state of ['missed','interrupted','failed']){
  const r={...sample,rows:[...sample.rows,{i:1,at:t,state}],next:t+hour}
  assert.equal(assess(r,t,pins).status,'failed')
 }
 assert.equal(assess(sample,t+121000,pins).status,'failed')
 assert.equal(assess({...sample,next:null},t,pins).status,'failed')
})
