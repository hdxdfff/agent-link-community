import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {one,review} from './task.mjs'

const dir=fileURLToPath(new URL('sample-tasks/',import.meta.url))
const path=n=>join(dir,n+'.json')
const get=n=>JSON.parse(readFileSync(path(n)))
const codes=get('original')
test('two saved Tasks are history, four signatures, no new permission',()=>{
 const v=review(dir)
 assert(v.verified&&v.signatures===4&&v.historyOnly&&v.workspaces===1)
 assert.deepEqual(v.states,['TASK_STATE_COMPLETED','TASK_STATE_CANCELED'])
 assert.equal(v.authorization,'none')
 assert.equal(v.independentOwnerVerified,false)
 assert.equal(v.inferenceChecked,false)
 assert.equal(v.executionStopped,null)
 assert.equal(v.costStopped,null)
})
for(const n of ['complete','cancel']){
 test(n+' proof checks against a separately supplied code',()=>{
  assert.equal(one(codes[n],path(n)).signatures,2)
  assert.throws(()=>one(codes[n==='cancel'?'complete':'cancel'],path(n)))
 })
 test(n+' proof rejects an altered decision, context or task ID, including an escaped duplicate',t=>{
  const d=mkdtempSync(join(tmpdir(),'task-record-'))
  t.after(()=>rmSync(d,{recursive:true}))
  const f=join(d,'record.json')
  for(const tamper of [
   o=>{o.task.id='a'.repeat(32)},
   o=>{o.task.status.state='TASK_STATE_SUBMITTED'},
   o=>{o.task.contextId='a'.repeat(32)},
   o=>{o.task.status.timestamp='2000-01-01T00:00:00.000Z'},
   o=>{o.input='agentlink.check.'+'0'.repeat(32)},
   o=>{o.task.artifacts=get(n==='cancel'?'complete':'cancel').task.artifacts},
   o=>{Object.values(o.task.metadata)[0].terminal.sig='invalid'},
   o=>{Object.values(o.task.metadata)[0].request.sig='invalid'},
   o=>{Object.values(o.task.metadata)[0].request.p.at='1700000000000'},
   o=>{o.task.extra=true}
  ]){
   const x=get(n)
   tamper(x);writeFileSync(f,JSON.stringify(x))
   assert.throws(()=>one(codes[n],f))
  }
  for(const raw of [JSON.stringify(get(n)).replace('"input":','"inp\\u0075t":"else","input":'),
    ' '.repeat(32768)+JSON.stringify(get(n)),Buffer.from([0xff,0xff])]){
   writeFileSync(f,raw)
   assert.throws(()=>one(codes[n],f))
  }
 })
}
