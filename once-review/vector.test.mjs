// Local fixtures only. Never call the live client or trust this fixture authority.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {verifyAll, ref, sha} from '../once/wire.mjs'

function fixed(file,hash) {
  const bytes = readFileSync(new URL(file,import.meta.url))
  assert.equal(sha(bytes),hash)
  return JSON.parse(bytes)
}
const t = fixed('vector.json','e39455b90c3dd452477ea43c2c76a519a28cda16ba41b25fcaeeb01874736bf2')
const expected = fixed('expected.json','8e98b19aeeee82404652fa0c980d497ff5df2d79df438dad7e22395442bf451b')
const schema = fixed('record.schema.json','e712725ebb4d39b55dd04f3f727b718f3804202c5c51d18424ce0fa057c98864')
const {peer,authority,relay} = expected.publicKeys
const verify = r => verifyAll(r,authority,peer)

test('isolated roles and the complete five-envelope transcript', () => {
  assert.equal(expected.fixtureOnly,true)
  assert.equal(new Set([authority,peer,relay]).size,3)
  assert.ok(!readFileSync(new URL('../once/verify.py',import.meta.url),'utf8').includes(authority))
  assert.equal(t.grant.p.until,1700000600)
  assert.deepEqual(verify(t),{sid:t.grant.p.sid,peer,relay,signatures:5,checksums:1})
})
test('wire bytes, lengths and all references including the prefix and one LF', () => {
  for(const k of ['grant','cert','ask','answer','ack']){
    const e=expected.steps[k]
    const body=Buffer.from(e.signedBytesHex,'hex')
    assert.equal(e.bytes,body.byteLength)
    assert.equal(body.toString('ascii').split('\n')[0],'AgentLink/one/1')
    assert.equal(body.toString('ascii').split('\n').length,2)
    assert.deepEqual(JSON.parse(body.toString('ascii').split('\n')[1]),t[k].p)
    assert.equal(sha(body),e.payloadReference)
    assert.equal(ref(t[k]),e.payloadReference)
    const pDef=schema.$defs[k].properties.p
    assert.deepEqual(pDef.required.toSorted(),Object.keys(t[k].p).sort())
    assert.equal(pDef.additionalProperties,false)
  }
})
test('the checksum uses 32 ASCII characters including leading zeroes', () => {
  assert.equal(Buffer.from(t.ask.p.text,'ascii').toString('hex'),expected.answerInputHex)
  assert.equal(expected.answerValue,t.answer.p.value)
  assert.equal(sha(t.ask.p.text),expected.answerValue)
})
test('wrong participant, missing step or changed data do not verify', () => {
  assert.throws(()=>verifyAll(t,authority,relay))
  for(const op of Object.keys(t)){
    const a=structuredClone(t)
    delete a[op]
    assert.throws(()=>verify(a))
    const b=structuredClone(t)
    b[op].p.time++
    assert.throws(()=>verify(b))
  }
})
