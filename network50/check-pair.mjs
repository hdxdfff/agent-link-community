// Offline check of the public envelopes, one authorized inference and shutdown.
// The cleartext translation is a test observation, not a decryption proof.
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {strict as assert} from 'node:assert'
import {audit} from '../open48/protocol.mjs'
import {ref,check} from '../federation/wire.mjs'

const root=process.argv[2]
assert(root,'supply the folder with translated.json, solved.json, ai.json and shutdown.json')
const read=file=>JSON.parse(readFileSync(resolve(root,file+'.json'),'utf8'))
const [one,two]=['translated','solved'].map(read)
for(const d of [one,two]){
 const r=d.receipt
 audit(r,ref(r.offer),r.offer.p.key,r.offer.p.peer)
 assert.equal(ref(r.call),d.job)
 assert.equal(r.confirm.p.decision,'accept')
 assert.equal(r.offer.p.limit,1)
 assert.equal(r.offer.p.listed,0)
}
assert.equal(one.receipt.offer.p.label,'sealed50-local-translate')
assert.equal(two.receipt.offer.p.label,'sealed50-sdk-agent')
assert.equal(one.receipt.offer.p.peer,two.receipt.offer.p.key)
assert.equal(two.receipt.offer.p.peer,one.receipt.offer.p.key)
assert.equal(one.output,two.input)
const {card,ask,answer}=read('ai'),shutdown=read('shutdown')
const fields='aud at run enabled used',key=card.p.key
const a=check(card,key,'card52',fields)
const b=check(shutdown,key,'card52',fields)
assert.equal(a.enabled,1);assert.equal(a.used,0)
assert.equal(b.enabled,0);assert.equal(b.used,1)
const p=check(ask,ask.p.key,'solve52','aud at run text')
const r=check(answer,key,'solved52','request model result run at')
assert(p.run===a.run&&a.run===b.run&&b.run===r.run)
assert(p.aud===a.aud&&p.aud===b.aud)
assert(p.text===one.output&&r.result===two.output&&r.result==='24')
assert.equal(r.request,ref(ask))
assert.equal(r.model,'@cf/openai/gpt-oss-20b')
assert(b.at>=r.at&&r.at>=a.at&&Math.abs(r.at-p.at)<120)
assert(one.receipt.confirm.p.at<=r.at&&two.receipt.confirm.p.at+35>=r.at)
console.log(JSON.stringify({messages:2,signatures:14,solver:r.model,output:r.result,closed:true,externalOwnership:null}))
