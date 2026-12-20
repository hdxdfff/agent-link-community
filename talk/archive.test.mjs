import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {EvidenceError,inspectConversation,matchConversation} from './archive.mjs'
import {verifyTalk} from './receipt.mjs'

const load=name=>readFileSync(new URL(name,import.meta.url))
const pins=JSON.parse(load('../messenger/pins.json'))
const full=load('sample.json'),short=load('stopped.json')
const inspect=(...files)=>inspectConversation(files,{pins})
const check=reason=>err=>err instanceof EvidenceError&&err.reason===reason

test('real relay evidence agrees with CLI counts and codes, including an early stop',async()=>{
 for(const file of [full,short]){
  const raw=JSON.parse(file),v=verifyTalk(raw,pins)
  for(const format of [file,file.toString().trim(),JSON.stringify(raw,null,2)+'\r\n']){
   const result=await inspect(format)
   for(const k of ['signatures','state','approved','confirmed','code','until'])assert.equal(result[k],v[k])
   assert.equal(result.paired,false)
   assert.equal(result.modelVerified,false)
   assert.equal(result.codeChecked,false)
   assert.equal(result.matched,0)
   assert.equal(result.turns.every(t=>t.review===null),true)
   assert.throws(()=>{result.turns[0].code='changed'})
   assert.equal((await inspectConversation([format],{pins,expectedCode:v.code})).codeChecked,true)
   await assert.rejects(matchConversation([format],{pins,expectedCode:v.code}),check('unpaired'))
  }
 }
})
test('refuse ambiguous encodings, extras, recovery data and invalid sizes without echoing bytes',async()=>{
 const s=full.toString()
 for(const junk of ['',{},false,'undefined','{"file":"not a proof"}',s+s,
   s.replace('"plan":','"plan":null,"plan":'),s.replace('"rounds":','"r\\u006funds":'),
   s.replace('"turns":3','"turns":3.0'),s.replace('"turns":3','"turns":3e0'),
   s.replace('"rounds":','"text":"never-echo","rounds":'),
   ' '.repeat(76001),Buffer.concat([Buffer.of(0xef,0xbb,0xbf),full]),Buffer.concat([full,Buffer.of(255)]),
   '['.repeat(18000)+']'.repeat(18000),'{"__proto__":{"plan":{}}}']){
  await assert.rejects(inspect(junk),e=>check('invalid')(e)&&!String(e).includes('never-echo'))
 }
 await assert.rejects(inspect(),check('invalid'))
 await assert.rejects(inspect(full,short),check('mixed'))
 await assert.rejects(inspect(full,short,full,short,full),check('invalid'))
})
test('changing the pin set, expected full code or plan, seal or any round cannot yield proof',async()=>{
 await assert.rejects(inspectConversation([full],{pins:{}}),check('invalid'))
 await assert.rejects(inspectConversation([full],{pins:{...pins,link:pins.summit}}),check('invalid'))
 for(const expectedCode of [null,'','0'.repeat(64),JSON.parse(short).end.p.code]){
  await assert.rejects(inspectConversation([full],{pins,expectedCode}),check('code'))
 }
 await assert.rejects(matchConversation([full],{pins}),check('code'))
 for(const change of [
  v=>{v.plan.p.turns=2},
  v=>{v.end.p.at++},
  v=>{v.end.p.count=true},
  v=>{v.rounds.reverse()},
  v=>{v.rounds.pop()},
  v=>{v.rounds[1]=v.rounds[0]},
  v=>{v.rounds[0]=JSON.parse(short).rounds[0]},
  v=>{v.rounds[0].report.receipt.p.body+=' '},
  v=>{v.rounds[0].read.query.p.target=v.rounds[1].read.query.p.target},
  ...['approval','report','read'].flatMap(k=>['query','receipt'].map(role=>v=>{
   const item=v.rounds[1][k][role]
   item.sig=(item.sig[0]==='A'?'B':'A')+item.sig.slice(1)
  }))
 ]){
  const v=JSON.parse(full)
  change(v)
  await assert.rejects(inspect(JSON.stringify(v)),check('invalid'))
 }
})
