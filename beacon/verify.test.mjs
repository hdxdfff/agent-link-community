import {test} from 'node:test'
import {mock} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parseRecord, verifyReceipt, verifyTrial} from './verify.mjs'

const receipt = readFileSync(new URL('sample.json', import.meta.url))
const trial = readFileSync(new URL('sample-trial.ndjson', import.meta.url))
const id = 'db9fd679-0571-4f48-b728-405074a2ea01'
const marker = 'Agent Link · Beacon 你好 🍃'
const when = JSON.parse(receipt).p.time
const archive = {archive:true}
const run = (raw=receipt,i=id,m=marker,options=archive) => verifyReceipt(raw,i,m,options)
const enc = obj => Buffer.from(JSON.stringify(obj))
const lines = rows => Buffer.from(rows.map(row=>JSON.stringify(row)).join('\n')+'\n')

test('archived receipt, detached pin and exact string bytes', () => {
  const r = run()
  assert.deepEqual(r,{verified:true,mode:'archived',issuedAt:when,digest:JSON.parse(receipt).p.digest})
  const {p,signature} = JSON.parse(receipt)
  const detached = enc({p,signature})
  assert.deepEqual(run(detached,id,marker,{...archive,detached:true}),r)
  assert.throws(()=>run(detached))
  assert.throws(()=>run(receipt,id,marker,{...archive,detached:true}))
  for (const pair of [[id+'0',marker],[id,marker+'\n'],[id,''],['',marker],[id,'🍃'.repeat(513)],[id,'\ud800']]) {
    assert.throws(()=>run(receipt,...pair))
  }
})
test('clock skew, agreed interval boundaries and invalid mode combinations', () => {
  const now = mock.method(Date,'now',()=>when*1000)
  try {
    for (const delta of [0,120,-120,121,-121]) {
      now.mock.mockImplementation(()=>(when+delta)*1000)
      if (Math.abs(delta)<=120) assert.equal(run(receipt,id,marker,{}).mode,'fresh')
      else assert.throws(()=>run(receipt,id,marker,{}))
    }
    const window = [when,when+1]
    assert.throws(()=>run(receipt,id,marker,{window}))
    now.mock.mockImplementation(()=>(when+999)*1000)
    assert.equal(run(receipt,id,marker,{window}).mode,'window')
    for (const bad of [[when-1,when],[when,when],[0,when+1],[true,when+1],[when+1,when+2]]) {
      assert.throws(()=>run(receipt,id,marker,{window:bad}))
    }
    assert.throws(()=>run(receipt,id,marker,{window, archive:true}))
  } finally { now.mock.restore() }
})
test('signed fields, public key and base64url encoding cannot be substituted', () => {
  for (const mutate of [
    o=>o.p.time++,o=>o.p.op='copy',o=>o.p.id+='a',o=>o.p.digest+='0',o=>o.p.x=1,
    o=>o.key='a'+o.key.slice(1),o=>o.signature+='=',o=>o.signature='b'+o.signature.slice(1),
    o=>o.signature=o.signature.slice(0,-1)+'x',o=>o.other='anything',o=>o.p=[]
  ]) {
    const data = JSON.parse(receipt)
    mutate(data)
    assert.throws(()=>run(enc(data)))
  }
})
test('reject duplicate names, invalid UTF-8, ambiguous time, overflow and trailing JSON', () => {
  const text = receipt.toString()
  for (const invalid of [
    Buffer.from([255]),Buffer.concat([receipt,Buffer.alloc(8193,32)]),
    Buffer.from(text.replace('"key":','"k\\u0065y": "x", "key":')),
    Buffer.from(text.replace('"op":','"op": "other", "op":')),
    Buffer.from(text.replace(String(when),when+'.0')),
    Buffer.from(text.replace(String(when),when+'e0')),Buffer.from(text+'{}'),
    Buffer.from('{"outer":{"a":1,"a":1}}'),Buffer.from('{"x":9007199254740992}')
  ]) assert.throws(()=>parseRecord(invalid))
  const obj = {'a:b':'" : \\',b:[':','\\"','\n']}
  assert.deepEqual(parseRecord(enc(obj)),obj)
})
test('both trial signatures are checked without trusting the embedded success flags', () => {
  const result = verifyTrial(trial)
  assert.equal(result.signatures,2)
  assert.equal(result.mode,'archived')
  assert.equal(result.authorization,'none')
  assert.equal(result.transportAttested,false)
  assert.equal(result.callerAuthenticated,false)
  assert.deepEqual(verifyTrial(Buffer.from(trial.toString().replaceAll('\n','\r\n'))),result)
})
for (const [label,change] of Object.entries({
  missing:r=>r.pop(),extra:r=>r.push(r[2]),reversed:r=>r.reverse(),
  duplicate:r=>r[1]={...r[0],stream:true},wrongId:r=>r[0].inputId=r[1].inputId,
  altered:r=>r[1].marker+=' ',mismatch:r=>r[1].receipt=r[0].receipt,
  forgedDigest:r=>r[1].result.digest=r[0].result.digest,issued:r=>r[1].result.issuedAt++,
  failed:r=>r[0].result.verified=1,task:r=>r[2].ListTasks='other',role:r=>r[0].stream=true,
  unknown:r=>r[0].extra={},nested:r=>r[1].receipt.p.time++
})) test('incomplete or mismatched trial rejected: '+label, () => {
  const rows = trial.toString().trim().split('\n').map(s=>JSON.parse(s))
  change(rows)
  assert.throws(()=>verifyTrial(lines(rows)))
})
test('bounded reads, partial saves, duplicate even inside a nested payload', () => {
  for (const raw of [trial.subarray(0,-6),Buffer.alloc(65537),Buffer.from('\n'+trial),
    Buffer.from(trial.toString().replace('"id":','"id": null, "id":'))]) assert.throws(()=>verifyTrial(raw))
})
