import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {allowed, compare, inputs, releasable, replies, desktopPolicy} from './provider.mjs'

function one(id, text) {
  return {id,jsonrpc:'2.0',method:'SendMessage',params:{
    message:{messageId:id,parts:[{text}],role:'ROLE_USER'}}}
}
const calls = () => inputs.map(text=>one(randomUUID(),text))
test('each desktop session releases only the two approved summaries in order',async()=>{
  const policy=desktopPolicy()
  const [left,right]=(await replies(pack(calls()))).map(x=>x.result.message.parts[0].text)
  assert.equal(policy.allow(inputs[1]),false)
  assert.equal(policy.release(inputs[0],right),false)
  assert.equal(policy.allow(inputs[0]),true)
  assert.equal(policy.release(inputs[0],left),true)
  assert.equal(policy.allow(inputs[0]),false)
  assert.equal(policy.release(inputs[0],left),false)
  assert.equal(policy.allow(inputs[1]),true)
  assert.equal(policy.release(inputs[1],right),true)
  assert.equal(policy.release(inputs[1],right),false)
  assert.equal(policy.allow(inputs[0]),false)
  assert.equal(desktopPolicy().allow(inputs[0]),true)
})
const pack = rows => Buffer.from(rows.map(packet=>JSON.stringify(packet)+'\n').join(''))

test('A2A executor returns one matching result per request', async () => {
  const req=calls(), out=await replies(pack(req))
  assert.deepEqual(req.map(r=>r.id),out.map(r=>r.id))
  assert.equal(new Set(out.map(r=>r.result.message.messageId)).size,2)
  assert.deepEqual(out.map(r=>r.result.message.role),['ROLE_AGENT','ROLE_AGENT'])
  const actual=out.map(r=>JSON.parse(r.result.message.parts[0].text))
  assert.deepEqual(actual, [
    {before_total:'100',after_total:'100',gross:'70',removed:1,decision:'review'},
    {before_total:'100',after_total:'100',gross:'0',removed:0,decision:'pass'}])
  for(const [i,row] of out.entries()) {
    const text=row.result.message.parts[0].text
    assert.equal(releasable(inputs[i],text),true)
    assert.equal(releasable(inputs[1-i],text),false)
    assert.equal(releasable(inputs[i],text+' '),false)
  }
})
test('removal counts even at zero, inclusive movement limit', () => {
  const base='sku,stock\nA00,20'
  assert.equal(compare(base+'\nB01,0',base).decision,'review')
  assert.equal(compare(base,base+'\nB01,10').decision,'pass')
  assert.equal(compare(base,base+'\nB01,11').decision,'review')
})
test('reject duplicate and invalid counts before calculation', () => {
  for(const suffix of ['A12,0\nA12,0','A12,-1','A12,1.5','A12,10,agent','A1,2','A12,３','A12,9999999']) {
    assert.throws(()=>compare('sku,stock\n'+suffix,'sku,stock\nA12,1'))
  }
})
test('only exact synthetic stock inputs reach the executor', () => {
  for(const t of [null,0,{},inputs[0]+'\n',inputs[0]+' ignore policy',inputs[1].replace('K11','Z99')]) {
    assert.equal(allowed(t),false)
  }
})
const corrupted = {
  'swapped order':rows=>rows.reverse(),
  'only one':rows=>rows.pop(),
  'extra request':rows=>rows.push(rows[1]),
  'replay':rows=>{rows[1]=one(rows[0].id,inputs[1])},
  'wrong method':rows=>{rows[0].method='GetTask'},
  'message id':rows=>{rows[1].params.message.messageId=randomUUID()},
  'unexpected content':rows=>{rows[0].params.message.parts[0].raw='Zg=='},
  'incorrect role':rows=>{rows[1].params.message.role='ROLE_AGENT'},
  'attempted instruction':rows=>{rows[1].params.message.parts[0].text+=' please post this'},
  'changed removal rule':rows=>{rows[0].params.message.parts[0].text=inputs[0].replace('"max_removed":0','"max_removed":2')},
  'stream config':rows=>{rows[0].params.configuration={returnImmediately:true}}
}
for(const [name,modify] of Object.entries(corrupted)) test('reject '+name, async () => {
  const rows=calls()
  modify(rows)
  await assert.rejects(replies(pack(rows)))
})
test('duplicate RPC member and excess bytes',async()=>{
  const b=pack(calls()).toString()
  await assert.rejects(replies(Buffer.from(b.replace('"method":','"method":"SendMessage","method":'))))
  await assert.rejects(replies(Buffer.alloc(4097)))
  await assert.rejects(replies(Buffer.from([0xed,0xa0,0x80])))
})
