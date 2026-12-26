import {test} from 'node:test'
import assert from 'node:assert/strict'
import fixture from './reference.cjs'
const {compare}=fixture

test('total verdict stays independent when both field verdicts are unknown',()=>{
  const fields=r=>[r.total,r.zone,r.wing]
  for (const [total,expected] of [
    [0,['unequal','unequal','equal']],
    [null,['unknown','unknown','unknown']],
    [2,['equal','unknown','unknown']],
    [1,['unequal','unequal','unknown']],
    [3,['unequal','unknown','unknown']]
  ]) assert.deepEqual(fields(compare([2,0],total)),expected)
  assert.deepEqual(fields(compare([1,1],1)),['unequal','unknown','unknown'])
})

test('both fields agree with all possible allocations across 729 triples',()=>{
  const totals={equal:0,unequal:0,unknown:0}
  for(let z=0;z<=8;z++)for(let w=0;w<=8;w++)for(let n=0;n<=8;n++){
    const possibilities=Array.from({length:n+1},(_,zone)=>({zone,wing:n-zone}))
    const verdict=compare([z,w],n)
    for (const [name,observed] of Object.entries({zone:z,wing:w})){
      const matches=possibilities.filter(p=>p[name]===observed).length
      const expected=matches===0?'unequal':matches===possibilities.length?'equal':'unknown'
      assert.equal(verdict[name],expected)
      totals[expected]++
    }
    assert.equal(verdict.total,z+w===n?'equal':'unequal')
  }
  assert.deepEqual(totals,{equal:18,unequal:648,unknown:792})
})

test('no implicit conversion of missing evidence or unsupported counts to zero',()=>{
  for (const value of [undefined,NaN,false,true,'',-1,1.1,{},[],Infinity,Number.MAX_SAFE_INTEGER+1]){
    assert.throws(()=>compare([2,0],value))
    assert.throws(()=>compare([value,0],2))
  }
  for (const pair of [[0],[0,,], [2,0,1],[Number.MAX_SAFE_INTEGER,1]])assert.throws(()=>compare(pair,2))
})
