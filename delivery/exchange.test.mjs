import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,rmSync,lstatSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {verifyExchange,verifyExchangeSide,readExchangeFile} from './exchange.mjs'
import {publicSampleCode as expected} from './exchange-core.mjs'
import {messengerPins} from '../assistant/receipt.mjs'

const here=path=>fileURLToPath(new URL(path,import.meta.url))
const [one,two]=['request','result'].map(name=>here('./example/'+name+'.exchange.json'))
const first=readExchangeFile(one), second=readExchangeFile(two)
const encode=x=>Buffer.from(JSON.stringify(x))
function scratch(t){
 const root=mkdtempSync(join(tmpdir(),'agent-link-exchange-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 return root
}
function run(name,...args){
 return spawnSync(process.execPath,['--no-warnings',here(name),...args],{timeout:12000,encoding:'utf8'})
}

test('the installed Python and browser examples are exactly the same historical record',async()=>{
 const files=[one,two]
 for(const [i,role] of ['request','result'].entries()){
  const copy=readFileSync(here('../python/agentlink_messenger/sample-'+role+'.exchange.json'))
  const bytes=readFileSync(files[i])
  assert.equal(copy.toString().trim(),bytes.toString().trim())
  const side=await verifyExchangeSide(copy,{expectedCode:expected})
  assert.equal(side.role,role)
  assert.equal(side.signatures,10)
  assert.equal(side.publishedSample,true)
  assert.equal(side.code,expected)
  const open=JSON.parse(bytes)
  open.closure=null
  assert.equal((await verifyExchangeSide(encode(open))).publishedSample,true)
 }
 const both=await verifyExchange(second,first,expected)
 assert.equal(both.signatures,20)
 assert.equal(both.closures,2)
 assert.equal(both.request.role,'request')
 assert.equal(both.publishedSample,true)
 assert.equal(both.executionConfirmed,false)
 assert.equal(both.independentOperatorsConfirmed,false)
})

test('rejects incorrect trust anchors, mixed roles, incomplete closure and ambiguous encodings',async()=>{
 const pins=structuredClone(messengerPins)
 const [onePin,otherPin]=Object.values(pins)
 onePin.key=otherPin.key
 await assert.rejects(verifyExchangeSide(first,{pins}))
 await assert.rejects(verifyExchange(first,first,expected))
 await assert.rejects(verifyExchange(second,first,expected.slice(1)))
 await assert.rejects(verifyExchange(first,second,expected,{requireClosed:0}))
 const open={...JSON.parse(first),closure:null}
 await assert.rejects(verifyExchange(encode(open),second,expected))
 const partial=await verifyExchange(second,encode(open),expected,{requireClosed:false})
 assert.equal(partial.closures,1)
 assert.equal(partial.signatures,18)
 const changed=JSON.parse(first)
 changed.closure=JSON.parse(second).closure
 for(const raw of [encode(changed),encode({...open,url:'file:'}),Buffer.alloc(24577),Buffer.from([255,254,255]),
     Buffer.from(first.toString().replace('"role":','"role":"result","role":')),
     Buffer.from(first.toString().replace('"format"','"\\u0066ormat"')),
     Buffer.concat([Buffer.from([239,187,191]),first])])await assert.rejects(verifyExchangeSide(raw))
 const pretty=JSON.stringify(JSON.parse(first),null,2).replaceAll('\n','\r\n')
 assert.equal((await verifyExchangeSide(Buffer.from(pretty))).code,expected)
})

test('command accepts either order and emits no misleading success output on failure',t=>{
 const root=scratch(t)
 const call=(...args)=>run('./verify-exchange.mjs',...args)
 const check=call('verify',two,one,expected)
 assert.equal(check.status,0)
 assert.equal(JSON.parse(check.stdout).codeMatched,true)
 assert.equal(JSON.parse(check.stdout).publishedSample,true)
 const solo=call('inspect',one)
 assert.equal(solo.status,0)
 assert.equal(JSON.parse(solo.stdout).paired,false)
 assert.equal(JSON.parse(solo.stdout).codeMatched,false)
 for(const args of [['inspect',root],['verify',one,two,'bad'],['verify',one,one,expected],['verify',one,two]]){
  const v=call(...args)
  assert.notEqual(v.status,0)
  assert.equal(v.stdout,'')
  assert(!v.stderr.includes(expected))
 }
 const big=join(root,'oversize.json')
 writeFileSync(big,Buffer.alloc(24577))
 assert.throws(()=>readExchangeFile(big))
})

test('build outputs a single deterministic offline file with two matching content hashes',t=>{
 const path=scratch(t)
 const html=join(path,'agent-link-exchange-5.17.html')
 const build=run('./inspector/build.mjs',path)
 assert.equal(build.status,0)
 const s=readFileSync(html,'utf8')
 const digest=(x,fmt='base64')=>createHash('sha256').update(x).digest(fmt)
 assert(build.stdout.includes(digest(s,'hex')))
 assert(lstatSync(html).size<190000)
 for(const tag of ['script','style']){
  const blocks=[...s.matchAll(new RegExp('<'+tag+'>([\\s\\S]*?)</'+tag+'>','g'))]
  assert.equal(blocks.length,1)
  assert(s.includes(tag+"-src 'sha256-"+digest(blocks[0][1])+"'"))
 }
 for(const key of ['default','connect','object','worker','frame'])assert(s.includes(key+"-src 'none'"))
 assert(s.includes("base-uri 'none'")&&s.includes("form-action 'none'"))
 assert.doesNotMatch(s,/\bfetch\s*\(|WebSocket|sendBeacon|XMLHttpRequest|sessionStorage|localStorage|indexedDB|\.innerHTML/i)
 const again=run('./inspector/build.mjs',scratch(t))
 assert.equal(again.status,0)
 assert.equal(again.stdout,build.stdout)
 assert.notEqual(run('./inspector/build.mjs',path).status,0)
 assert.equal(readFileSync(html,'utf8'),s)
})

test('the web reader serves the same code and styles and authenticates both asset bytes',t=>{
 const root=scratch(t)
 const html=join(root,'agent-link-exchange-5.17.html')
 assert.equal(run('./inspector/build.mjs',root).status,0)
 const web=join(root,'web')
 const publish=()=>run('./inspector/web.mjs',html,web)
 assert.equal(publish().status,0)
 const read=name=>readFileSync(join(web,name),'utf8')
 const doc=read('check-exchange.html')
 const raw=readFileSync(html,'utf8')
 assert.equal(read('exchange-5.17.bin'),raw)
 assert(doc.includes("connect-src 'none'")&&doc.includes("form-action 'none'"))
 assert.doesNotMatch(doc,/<style>|<script>|https?:\/\/(?!www\.w3\.org\/2000\/svg)/i)
 for(const [tag,ext] of [['script','js'],['style','css']]){
  const name='exchange-reader-5.17.'+ext,content=read(name)
  const sri='sha256-'+createHash('sha256').update(content).digest('base64')
  assert(doc.includes('"/'+name+'" integrity="'+sri+'"'))
  assert(raw.includes('<'+tag+'>'+content+'</'+tag+'>'))
  if(tag==='script')assert(doc.includes("script-src '"+sri+"'"))
 }
 assert.notEqual(publish().status,0)
 assert.equal(read('check-exchange.html'),doc)
 const tampered=join(root,'mismatch.html')
 writeFileSync(tampered,raw.replace('<script>','<script> '))
 assert.notEqual(run('./inspector/web.mjs',tampered,join(root,'mismatch')).status,0)
})
