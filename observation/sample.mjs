// Authenticated record of an intentionally dropped local reply on project-operated relays.
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {readJson} from '../joint/files.mjs'
import {verifyStatus} from '../mesh/agent.mjs'
import {ref} from '../mesh/wire.mjs'
import {assess,validate,reportBytes,returnID} from './protocol.mjs'

const load=f=>readJson(fileURLToPath(new URL('./sample/'+f+'.json',import.meta.url)))
const pins=readJson(fileURLToPath(new URL('../messenger/pins.json',import.meta.url)))
const plan=validate(load('plan')),observation=load('observation')
const {body}=load('report')
reportBytes(plan,Buffer.from(body,'base64url'))
const hidden=assess(plan),revealed=assess(plan,observation)
assert.equal(hidden.action,'check-status')
assert.equal(revealed.action,'do-not-resend')
function verify(f,state,reverse=false){
 const snap=load(f),{q}=snap,s=verifyStatus(snap,pins)
 const from=reverse?plan.destination:plan.source,to=reverse?plan.source:plan.destination
 assert.equal(q.p.src,from)
 assert.equal(q.p.dst,to)
 assert.equal(s.id,reverse?returnID(plan,pins):plan.id)
 assert.equal(s.state,state)
 assert.ok(snap.receipt.p.at>=plan.start&&snap.receipt.p.at<plan.end)
 assert.equal(snap.receipt.p.for,ref(q))
 return s
}
const accepted=verify('delivered','delivered'),read=verify('read','read')
assert.equal(accepted.tag,read.tag)
assert.notEqual(read.tag,verify('return','read',true).tag)
console.log(JSON.stringify({mode:'project-operated, one computer, Windows + WSL, offline replay',
 id:plan.id,bytes:plan.bytes,transport:[accepted.state,read.state],observationReturn:'read',
 hidden,revealed},null,2))
