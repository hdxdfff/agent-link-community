import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'

const read=path=>readFileSync(new URL(path,import.meta.url))
const sha=data=>createHash('sha256').update(data).digest('hex')
const raw='https://raw.githubusercontent.com/hdxdfff/agent-link-community/63a40c5f68f5375b844ca0d2a72645dd7a2d8de3/checkpoint.mjs'

test('the bilingual returning-operator entry pins the downloadable companion and separates queries from consent',()=>{
 const sections=read('CHECKPOINT.md').toString().split(/^## (?:中文|English)$/m).slice(1)
 assert.equal(sections.length,2)
 for(const [i,part] of sections.entries()){
  for(const str of [raw,sha(read('checkpoint.mjs')),'operator-check-v1.8.0/AgentLink-Operator-Check-1.8.0.zip',
   'operator-check-v1.8.0/SHA256SUMS','node checkpoint.mjs offline ../operator/day1',
   'node checkpoint.mjs status ../operator/day1 --own','--json'])assert.ok(part.includes(str),str)
  assert.ok(!part.includes('--agreed'))
  for(const path of ['README.md','START-HERE.md']){
   const link='](CHECKPOINT.md#'+(i===0?'中文':'english')+')'
   assert.ok(read(path).toString().includes(link))
  }
 }
})
test('the companion accepts the complete released dependency set and has no external package imports',()=>{
 const names=new Set()
 const visit=name=>{
  if(names.has(name))return
  names.add(name)
  const body=read(name).toString()
  for(const m of body.matchAll(/(?:from\s*|import\s*(?:\(\s*)?)['"]([^'"]+)['"]/g)){
   if(m[1].startsWith('node:'))continue
   assert.ok(m[1].startsWith('.'),name)
   const url=new URL(m[1],new URL(name,import.meta.url)),base=new URL('.',import.meta.url)
   assert.ok(url.href.startsWith(base.href))
   visit(url.href.slice(base.href.length))
  }
 }
 visit('checkpoint.mjs')
 names.delete('checkpoint.mjs')
 assert.equal(names.size,12)
 const pairs=[...names].sort().map(path=>[path,sha(read(path))])
 assert.ok(read('checkpoint.mjs').toString().includes(sha(JSON.stringify(pairs))))
})
