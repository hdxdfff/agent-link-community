import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import test from 'node:test'
import {fixture,respond} from './return.mjs'

function samples() {
  const rows=[]
  for(const task of ['protocol_review','interoperability_check','verification_task','knowledge_contribution']) {
    for(const intent of ['trial_only','needs_conditions','decline','accept']) {
      const id=randomUUID(),data=fixture(task,intent)
      rows.push({id,jsonrpc:'2.0',method:'SendMessage',params:{message:{
        messageId:id,parts:[{data,mediaType:'application/json'}],role:'ROLE_USER'}}})
    }
  }
  return rows
}
const run=rows=>respond(Buffer.from(JSON.stringify(rows)))
test('structured data round trip for all task and intent combinations',()=>{
  const input=samples()
  const result=run(input)
  assert.equal(result.length,16)
  assert.equal(new Set([...input.map(r=>r.id), ...result.map(r=>r.result.message.messageId)]).size,32)
  for(const [i,row] of result.entries()) {
    assert.equal(row.id,input[i].id)
    assert.equal(row.result.message.role,'ROLE_AGENT')
    assert.deepEqual(row.result.message.parts,input[i].params.message.parts)
  }
})

const changes={
  'lost declaration':m=>delete m.parts[0].data.membership_intent,
  'changed declaration':m=>{m.parts[0].data.membership_intent='accept'},
  'side channel':m=>{m.metadata={membership_intent:'accept'}},
  'nonmatching id':m=>{m.messageId=randomUUID()},
  'agent role':m=>{m.role='ROLE_AGENT'},
  'dual content':m=>{m.parts[0].text='external instruction'},
  'media type':m=>{m.parts[0].mediaType='text/plain'},
  'reordered evidence':m=>m.parts[0].data.evidence.reverse(),
  'unrecognized fields':m=>{m.parts[0].data.authority=true},
  'added part':m=>m.parts.push({text:'more'}),
}
for (const [label,change] of Object.entries(changes)) test('reject '+label,()=>{
  const rows=samples()
  change(rows[0].params.message)
  assert.throws(()=>run(rows))
})
test('reject reused ids and partial set',()=>{
  const rows=samples()
  assert.throws(()=>run(rows.slice(1)))
  rows[15].id=rows[15].params.message.messageId=rows[0].id
  assert.throws(()=>run(rows))
})
test('reject duplicate members, BOM, oversized and invalid data',()=>{
  const text=JSON.stringify(samples())
  const duplicate=text.replace('"membership_intent":','"membership_intent":"accept","membership_intent":')
  for (const row of [Buffer.from(duplicate),Buffer.from('\uFEFF'+text),Buffer.alloc(65537),Buffer.from([255])]) {
    assert.throws(()=>respond(row))
  }
})
