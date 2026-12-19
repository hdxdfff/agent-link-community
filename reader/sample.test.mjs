import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {audit} from './evidence.mjs'
const read=file=>JSON.parse(readFileSync(new URL(file,import.meta.url),'utf8'))
const pins=read('../messenger/pins.json')

test('the controlled two-message release and individual closure verify using the public pins',async()=>{
 const sample=read('receipt.json')
 const out=await audit(sample,pins)
 assert.deepEqual(out.directions,['received','sent'])
 assert.equal(out.verifiedSignatures,17)
 assert.equal(out.independentOperatorConfirmed,false)
 assert.ok(out.approved<=out.released&&out.released<=out.closed&&out.closed<out.expires)
})
test('omitting the release or replacing the approval never verifies as a historical exchange',async()=>{
 const sample=read('receipt.json')
 await assert.rejects(audit({...sample,response:sample.accepted},pins))
 await assert.rejects(audit({...sample,accepted:sample.response},pins))
 await assert.rejects(audit({...sample,permit:sample.grant},pins))
})
