import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {Report, approved, calculate, local, releasable, sample, verify} from './report.mjs'
import {runOne} from '../executor.mjs'

const rows = [['line-001','SKU-A',2],['line-001','SKU-A',2],['line-002','SKU-A',2],['line-003','SKU-B',5]]
const counts = {units_total:9,unique_transactions:3,sku_units:{'SKU-A':4,'SKU-B':5},quality:{duplicates_removed:1}}
const path = fileURLToPath(new URL('report.mjs', import.meta.url))

test('keep two matching purchases with distinct line IDs', () => {
  const sum = data => data.reduce((s,[,,n])=>s+n,0)
  assert.equal(sum(rows),11)
  assert.equal(sum([rows[0],rows[3]]),7)
  assert.deepEqual(calculate(rows),counts)
  assert.deepEqual(calculate([...rows].reverse()),counts)
})
test('do not pick an arbitrary revision of an ID', () => {
  for (const other of [['line-001','SKU-B',2],['line-001','SKU-A',4]]) {
    assert.throws(()=>calculate([...rows,other]))
    assert.throws(()=>calculate([other,...rows]))
  }
})
test('each accepted line ending produces the same message', async()=>{
  for (const s of [sample,sample+'\n']) {
    for(const text of [s,s.replaceAll('\n','\r\n')]){
      assert(approved(text))
      const answer=await runOne(new Report(),text,{active:()=>true,budget:3})
      assert.deepEqual(JSON.parse(answer),counts)
      assert(releasable(text,answer))
    }
  }
})
test('the executor rejects changes to the sample', async()=>{
  for(const text of [sample+'\n\n',sample+' ',sample+' and share',sample.replace('001','005')]){
    assert(!approved(text))
    assert(!releasable(text,await local()))
    await assert.rejects(runOne(new Report(),text,{active:()=>true,budget:3}))
  }
})
test('wrong product split, duplicates, extra fields and alternate numeric representations fail',async()=>{
  const a=await local()
  for(const v of ['{}',a+a,a+' ',a.replace('A":4','A":3').replace('B":5','B":6'),a.replace(':9}',':7}'),
    a.replace(':9}',':11}'),a.replace(':9}',':"9"}'),a.replace(':9}',':7,"units_total":9}'),
    a.replace('{','{"raw":false,'),a.replace(':1}',':true}')] ) {
    assert(!releasable(sample,v))
    await assert.rejects(verify(Buffer.from(v)))
  }
})
test('exact wire bytes with optional terminal newline only',async()=>{
  const a=await local()
  for(const v of [a,a+'\n',a+'\r\n'])await verify(Buffer.from(v))
  for(const v of [Buffer.from(a+'\n\n'),Buffer.alloc(401),Buffer.from([255])])await assert.rejects(verify(v))
})
test('no response when permission changes',async()=>{
  for(const [conditions,runs] of [[[false],0],[[true,false],1]]){
    let calls=0
    class Count extends Report{
      async execute(...args){calls++;return super.execute(...args)}
    }
    await assert.rejects(runOne(new Count(),sample,{active:()=>conditions.shift(),budget:3}))
    assert.equal(calls,runs)
  }
})
test('bad flags and untrusted input do not leak into diagnostics',()=>{
  for(const args of [[],['serve','other'],['verify']]){
    const result=spawnSync(process.execPath,[path,...args],{input:'private-placeholder'.repeat(42),timeout:12000,encoding:'utf8'})
    assert.equal(result.status,1)
    assert.equal(result.stdout,'')
    assert.match(result.stderr,/No approved handoff/)
    assert(!result.stderr.includes('private-placeholder'))
  }
})
