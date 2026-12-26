// Verify each signed envelope offline. Transcript text and the model name are
// separate operator observations, not certified by the signatures.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {audit} from '../open48/protocol.mjs'
import {ref} from '../federation/wire.mjs'
const files=process.argv.slice(2)
if(!files.length)throw Error('Expected one or more JSON receipts')
for(const file of files){
 const data=JSON.parse(readFileSync(file,'utf8'))
 const r=data.receipt??data
 const uid=ref(r.offer),job=ref(r.call)
 audit(r,uid,r.offer.p.key,r.offer.p.peer)
 if(data.receipt)assert.equal(data.job,job)
 for(const m of [r.call,r.answer])assert.match(m.p.text,/^AL49:[A-Za-z0-9_-]+$/)
 console.log(JSON.stringify({file,job,service:r.offer.p.label,signatures:5,decision:r.confirm.p.decision}))
}
