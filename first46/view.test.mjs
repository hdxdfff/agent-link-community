import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {keypair,now} from '../federation/wire.mjs'
import {signedView} from './view.mjs'
import {fetchView as installed} from './public/view.mjs'

// Test a separate copy with an isolated public pin and fixed receiver clock.
// The shipped browser module has no override and must reject the fixture.
const pair=keypair(),at=now()
const source=readFileSync(new URL('./public/view.mjs',import.meta.url),'utf8')
 .replace("import {issuer} from './issuer.mjs'","const issuer="+JSON.stringify(pair.key))
 .replace("'./trial.js'",JSON.stringify(new URL('./public/trial.js',import.meta.url).href))
 .replace('const t=now()','const t='+at)
const {fetchView}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
const agents='/api/agents',applications='/api/applications'
const preview={available:true,at,source:'public-issues',partial:false,rows:[]}
const row={key:pair.key,role:'operations',issue:3,login:'local-test',digest:'1'.repeat(64),expires:at+100,reviewed:true}
const roster=t=>({at:t,services:[{},{}],members:{available:true,at:t,partial:false,validUntil:at+90,
 rows:[row],verified:1,goal:10}})
const packet=(t=at)=>signedView(pair,agents,roster(t),t)
function network(t){
 let count=0,response
 t.mock.method(globalThis,'fetch',async(path,options)=>{
  count++
  assert.ok(path===agents||path===applications)
  assert.equal(options.credentials,'omit')
  assert.equal(options.cache,'no-store')
  assert.equal(options.redirect,'error')
  return response
 })
 return {read:(r,path=agents,open=fetchView)=>{
   response=r
   return open(path,{}).then(reply=>reply.json())
 },count:()=>count}
}

test('separate read-only routes, installed issuer, exactly one GET and no applicant selector',async t=>{
 const {read,count}=network(t)
 assert.deepEqual(await read(packet()),roster(at))
 assert.deepEqual(await read(signedView(pair,applications,preview,at),applications),preview)
 await assert.rejects(read(packet(),agents,installed))
 await assert.rejects(read(packet(),applications))
 await assert.rejects(read(signedView(pair,applications,preview,at)))
 await assert.rejects(read(packet(),agents+'?user=local-test'))
 assert.equal(count(),5)
 assert.throws(()=>signedView(pair,'/trial/open',{}))
})
test('verify response time and keep the original data expiry independent of receipt issuance',async t=>{
 const {read}=network(t)
 for(const offset of [-90,0,20])assert.deepEqual(await read(packet(at+offset)),roster(at+offset))
 for(const offset of [-91,21])await assert.rejects(read(packet(at+offset)))
 const v=roster(at)
 for(const patch of [{at:at-7201},{validUntil:at},{validUntil:at+101},{verified:2},{verified:true},
  {rows:[row,row],verified:2},{rows:[{...row,login:'hdxdfff'}]}, {rows:[{...row,reviewed:1}]}]){
  await assert.rejects(read(signedView(pair,agents,{...v,members:{...v.members,...patch}},at)))
 }
 await assert.rejects(read(signedView(pair,applications,{...preview,at:at-301},at),applications))
})
test('body, byte limits, stale headers, duplicate fields and unrecognized issuer fail closed',async t=>{
 const {read}=network(t)
 const raw=JSON.stringify(roster(at)),header='x-agent-link-view'
 const good=packet().headers.get(header)
 for(const claim of [null,good.replace('{','{ '),good+good,'a'.repeat(641),good.replace('digest','at')]){
  await assert.rejects(read(new Response(raw,{headers:claim?{[header]:claim}:{}})))
 }
 for(const bytes of [raw+' ',raw.replace('local-test','other-test'),raw.replace('verified":1','verified":9'),
    raw.replace('{','{"at":0,'),new Uint8Array(65537)]){
  await assert.rejects(read(new Response(bytes,{headers:{[header]:good}})))
 }
 await assert.rejects(read(signedView(keypair(),agents,roster(at),at)))
 assert.throws(()=>signedView(pair,agents,{excess:'a'.repeat(65537)},at))
})
