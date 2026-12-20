import {test} from 'node:test'
import assert from 'node:assert/strict'
import {identity} from '../mesh/agent.mjs'
import {check} from '../mesh/wire.mjs'
import {cardFingerprint,issueCard,inspectCard,confirmCard} from './card-node.mjs'

test('verify self-signed cards in each direction without a network request',async(t)=>{
 t.mock.method(globalThis,'fetch',()=>assert.fail('network'))
 const links=[identity('link'),identity('summit')]
 for(const [me,other] of [links,links.toReversed()]){
  const text=await issueCard(me)
  const card=await confirmCard(other.address,text,await cardFingerprint(me.address))
  assert.equal(card.address,me.address)
  assert.equal(card.expires-card.issued,1800)
  assert.ok(Object.isFrozen(card))
  assert.notEqual(text,await issueCard(me))
  assert.equal(text.length,me===links[0]?228:230)
  const p={at:card.issued,id:card.id,key:me.signing.key,kind:'contact.card',src:me.address,until:card.expires,v:1}
  const packet={p,sig:text.split('.').at(-1)}
  assert.deepEqual(check(packet,me.signing.key,'contact.card','src at id until v'),p)
  assert.throws(()=>check(packet,me.signing.key,'allow','src at id until v'))
 }
 assert.equal(fetch.mock.callCount(),0)
})

test('pin, identity, lifetime and approved contact scope are independent',async(t)=>{
 const a=identity('link'),b=identity('summit'),c=identity('summit')
 const text=await issueCard(b)
 const card=await inspectCard(text)
 for(const fp of ['',undefined,card.fingerprint.slice(0,12),await cardFingerprint(c.address),card.fingerprint+'\n']){
  await assert.rejects(confirmCard(a.address,text,fp),{kind:'fingerprint'})
 }
 for(const addr of [c.address,b.address,b.address.replace(':summit:',':link:')]){
  await assert.rejects(confirmCard(addr,text,card.fingerprint),{kind:'network'})
 }
 await assert.rejects(issueCard({...c,signing:b.signing}))
 await assert.rejects(issueCard(identity('arc')))
 const time=t.mock.method(Date,'now',()=>1000*(card.issued-61))
 await assert.rejects(inspectCard(text),{kind:'expired'})
 time.mock.mockImplementation(()=>1000*(card.issued-60))
 assert.equal((await inspectCard(text)).id,card.id)
 time.mock.mockImplementation(()=>1000*(card.expires-1))
 assert.equal((await inspectCard(text)).id,card.id)
 time.mock.mockImplementation(()=>1000*card.expires)
 await assert.rejects(inspectCard(text),{kind:'expired'})
})

test('mutated, padded and noncanonical inputs fail without echoing pasted text',async()=>{
 const txt=await issueCard(identity('summit'))
 const parts=txt.split('.'),other=(await issueCard(identity('summit'))).split('.')
 const invalid=[null,{},'',txt+'\u200d',txt+'\n',txt.slice(0,-1),txt+'=',txt+'.',txt.toUpperCase(),
  'ALC1.'+'0'.repeat(34000),txt.replace('ALC1','АLC1'),txt.replace(parts[2],parts[3])]
 for(const [i,value] of ['ALC2','link',other[2],other[3],String(+parts[4]+1),other[5],other[6]].entries()){
  invalid.push(parts.with(i,value).join('.'))
 }
 for(const data of invalid){
  await assert.rejects(inspectCard(data),{kind:'invalid',message:'Contact check failed'})
 }
})
