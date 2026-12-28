import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import timing from './freshness.cjs'

const {decide,hash,originalPairs,score}=timing
const read=file=>readFileSync(new URL(file,import.meta.url))
const recorded=JSON.parse(read('freshness-browser.json'))
const windows=JSON.parse(read('freshness-windows.json'))
const {clicks,downloads}=recorded.runs[0]
const [initial,middle,last]=clicks
const [current,absent,delayed]=downloads

test('the earlier log has 15 pairs with the same state, rows and download',()=>{
  for(const f of ['reference.cjs','reference-browser.json','check-reference.cjs']){
    assert.equal(hash(read(f)),recorded.pinned[f])
  }
  const pairs=originalPairs(JSON.parse(read('reference-browser.json')))
  assert.equal(pairs.length,15)
  assert.deepEqual(pairs,recorded.pairs)
})

test('all arrival permutations, distinct click IDs, original browser handles, and one last click each',()=>{
  assert.equal(recorded.format,'AgentLink/ExportTiming/1')
  assert.equal(recorded.offline,true)
  assert.equal(recorded.synthetic,true)
  assert.deepEqual(recorded.runs.map(r=>r.order).sort(),['ABC','ACB','BAC','BCA','CAB','CBA'])
  for(const field of ['handle','ticket']){
    assert.equal(new Set(recorded.runs.flatMap(r=>r.clicks.map(c=>c[field]))).size,18)
  }
  for(const r of recorded.runs)assert.deepEqual(score(r),r.results)
})

test('reverse route gives two identical zero files, only one belongs to the final click',()=>{
  assert.equal(recorded.runs[0].order,'CBA')
  assert.equal(current.filename,delayed.filename)
  assert.equal(current.bytes,delayed.bytes)
  assert.notEqual(current.handle,delayed.handle)
  assert.equal(decide(last.ticket,delayed,clicks),'other_click')
  assert.equal(decide(last.ticket,current,clicks),'matched')
  assert.equal(decide(middle.ticket,absent,clicks),'matched')
  assert.equal(decide(initial.ticket,delayed,clicks),'matched')
  assert.equal(decide(last.ticket,{...delayed,ticket:last.ticket},[...clicks].reverse()),'other_click')
})

test('either arrival shortcut picks the wrong zero in three of six permutations',()=>{
  const zeros=recorded.runs.map(r=>score(r).filter(row=>row.valueMatches))
  for(const i of [0,1])assert.equal(zeros.filter(pair=>pair[i].satisfies===false).length,3)
})

test('missing, ambiguous, malformed or mismatched evidence never substitutes for a pairing',()=>{
  for(const d of [current,delayed]){
    for(const missing of [undefined,null,[]])assert.equal(decide(last.ticket,d,missing),'unknown')
    assert.equal(decide(last.ticket,{...d,handle:null},clicks),'unknown')
    assert.equal(decide(null,d,clicks),'unknown')
  }
  for(const caps of [
    [initial,middle], [...clicks,last],
    [...clicks,{...last,ticket:middle.ticket}],
    [...clicks,{...last,handle:initial.handle}],
    [{...last,ticket:null}], [{...last,bytes:absent.bytes}]
  ])assert.equal(decide(last.ticket,current,caps),'unknown')
  assert.equal(decide(last.ticket,current,recorded.runs[1].clicks),'unknown')
  assert.equal(decide(last.ticket,{...current,bytes:absent.bytes},clicks),'unknown')
})

test('checker rejects an old handle, missing click, modified observation and wrong delivery order',()=>{
  for(const change of [
    r=>{r.downloads[0].handle=r.downloads[2].handle},
    r=>{r.clicks[2].ticket=r.clicks[0].ticket},
    r=>{r.clicks.pop()},
    r=>{r.clicks[0].rows[0]=r.clicks[1].rows[0]},
    r=>{r.downloads[0].bytes=r.downloads[1].bytes},
    r=>{r.downloads.reverse()},
    r=>{r.order='ABC'}
  ]){
    const run=structuredClone(recorded.runs[0])
    change(run)
    assert.throws(()=>score(run))
  }
})

test('the independent Windows process has new bindings and the same semantic results',()=>{
  assert.notEqual(windows.chromium,recorded.chromium)
  assert.deepEqual(windows.pinned,recorded.pinned)
  assert.deepEqual(windows.pairs,recorded.pairs)
  for(const key of ['ticket','handle']){
    const seen=[...recorded.runs,...windows.runs].flatMap(r=>r.clicks.map(c=>c[key]))
    assert.equal(new Set(seen).size,36)
  }
  assert.deepEqual(windows.runs.map(r=>r.order),recorded.runs.map(r=>r.order))
  for(const [i,r] of windows.runs.entries()){
    assert.deepEqual(score(r),r.results)
    assert.deepEqual(r.results,recorded.runs[i].results)
  }
})
