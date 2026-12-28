'use strict'
// Offline experiment only. A trusted test harness records the click and the
// original Blob URL. The file cannot supply either fact about itself.
const assert = require('node:assert/strict')
const {createHash} = require('node:crypto')
const hash = b => createHash('sha256').update(b).digest('hex')
const valid = (s, length) => typeof s === 'string' && s.length === length && /^[a-f0-9]+$/.test(s)

function decide(wanted, input, captures) {
  if (!valid(wanted,32) || !valid(input?.handle,64) || !valid(input?.bytes,64) ||
      !Array.isArray(captures)) return 'unknown'
  const matches = captures.filter(c=>c?.handle===input.handle)
  if (matches.length!==1) return 'unknown'
  const pair=matches[0]
  if (!valid(pair.ticket,32) || pair.bytes!==input.bytes ||
      captures.filter(c=>c?.ticket===pair.ticket).length!==1) return 'unknown'
  return pair.ticket===wanted ? 'matched' : 'other_click'
}

function originalPairs(record) {
  const pairs=[]
  for(const [i,v] of record.log.entries()){
    for (let j=0;j<i;j++){
      const w=record.log[j]
      if(v.to!==w.to) continue
      assert.deepEqual(v.rows,w.rows)
      assert.deepEqual(v.download,w.download)
      pairs.push([j+1,i+1])
    }
  }
  return pairs
}

// Calculate expectations from the meaning of the two states, independently
// of the DOM, the producer's compare() function and the download order.
function oracle(total) {
  assert.ok(total===null || total===0)
  const values=total===null?['unknown','unknown','unknown']:['unequal','unequal','equal']
  const name=total===null?'unavailable':'confirmed 0'
  const label=[1,2].map(id=>[id,2,0,name,...values].join('\t'))
  const expected=[1,2].map(()=>({observed:{zone:2,wing:0},referenceTotal:total,
    total:values[0],zone:values[1],wing:values[2]}))
  const bytes=Buffer.from(JSON.stringify(expected,null,2),'utf8')
  return {rows:label,bytes:hash(bytes),length:bytes.length}
}

function score(run) {
  const {clicks,downloads,order}=run
  assert.deepEqual(clicks.map(c=>c.reference),[0,null,0])
  assert.deepEqual(clicks.map(c=>c.name),['A','B','C'])
  assert.equal(new Set(clicks.map(c=>c.ticket)).size,3)
  assert.equal(new Set(clicks.map(c=>c.handle)).size,3)
  assert.equal(typeof order,'string')
  assert.deepEqual([...order].sort(),['A','B','C'])
  assert.equal(downloads.length,3)
  for(const c of clicks){
    assert.ok(valid(c.ticket,32) && valid(c.handle,64))
    const expected=oracle(c.reference)
    assert.deepEqual(c.rows,expected.rows)
    assert.equal(c.bytes,expected.bytes)
    assert.equal(c.length,expected.length)
  }
  const last=clicks[2]
  const result=downloads.map((d,i)=>{
    const c=clicks.find(c=>c.name===order[i])
    assert.equal(d.filename,'comparison.json')
    assert.equal(d.handle,c.handle)
    assert.equal(d.bytes,c.bytes)
    assert.equal(d.length,c.length)
    assert.equal(decide(c.ticket,d,clicks),'matched')
    const binding=decide(last.ticket,d,clicks)
    const valueMatches=d.bytes===last.bytes
    const withoutPair=decide(last.ticket,d,[])
    assert.equal(binding,c.name==='C'?'matched':'other_click')
    assert.equal(withoutPair,'unknown')
    return {from:c.name,valueMatches,binding,withoutPair,satisfies:valueMatches && binding==='matched'}
  })
  assert.equal(result.filter(r=>r.valueMatches).length,2)
  assert.deepEqual(result.filter(r=>r.satisfies).map(r=>r.from),['C'])
  return result
}

module.exports={decide,hash,oracle,originalPairs,score}
