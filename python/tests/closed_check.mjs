// Test-only trust roots belong to two in-memory fixtures, never a file supplied to the CLI.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {verifyContactConversation} from '../../talk/closed.mjs'

const {pins,files,rotated,codes}=JSON.parse(readFileSync(0,'utf8'))
assert.equal(pins.link.url,'https://link.trial.workers.dev')
assert.equal(pins.summit.url,'https://summit.trial.workers.dev')
const params={pins,hostCode:codes.host_code,guestCode:codes.guest_code,conversationCode:codes.conversation_code}
const run=([a,b,owner,requester,c,d],options=params)=>verifyContactConversation(
 {meetings:[a,b],owner,requester,revocations:[c,d]},options)
const result=await run(files)
const [a,b,s,v,c,d]=files
assert.deepEqual(result,await run([b,a,s,v,d,c]))
for(const [i,f] of files.entries()){
 for(const bad of ['{}',files[i^1],f.slice(0,-7),'null',f+'x',new Uint8Array([255])]){
  const changed=[...files]
  changed[i]=bad
  await assert.rejects(run(changed))
 }
}
for(const extra of [{hostCode:params.guestCode},{guestCode:undefined},{conversationCode:'a'.repeat(64)}])
 await assert.rejects(run(files,{...params,...extra}))
await assert.rejects(run([a,b,s,v,rotated,d]))
process.stdout.write(JSON.stringify(result))
