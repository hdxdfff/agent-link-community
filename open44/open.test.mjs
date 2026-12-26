import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {stamp,id,keypair,now} from '../federation/wire.mjs'
import {binding,bound,verifyControl} from './control.mjs'
import {evaluate} from './har.mjs'
import {chat} from './chat.mjs'
import {summary,study,sources} from './status.mjs'
import {Hub} from './node.mjs'
import har from './har.json' with {type:'json'}
import first from '../soak42/first.json' with {type:'json'}
import ops from './ops.mjs'
const relay=keypair(),agent=keypair(),owner=keypair(),nonce=id()
const site={operator:owner.key,node:keypair().key,url:'https://demo-one.test-account.workers.dev',relay:relay.key}
const pair=binding(site,owner,agent)
const digest=bound(site,agent.key,pair)
const proof={pair,response:stamp(relay,'control44',{binding:digest,at:now(),nonce,active:0,link:''})}
test('different credentials, origin substitution, old or replayed proof',()=>{
 assert.equal(verifyControl(proof,site,agent.key,nonce).active,0)
 for(const s of [{url:'https://demo-two.test-account.workers.dev'},{relay:agent.key},{node:owner.key},{operator:keypair().key}])
  assert.throws(()=>verifyControl(proof,{...site,...s},agent.key,nonce))
 assert.throws(()=>verifyControl(proof,site,owner.key,nonce))
 assert.throws(()=>verifyControl(proof,site,agent.key,id()))
 assert.throws(()=>verifyControl(proof,site,agent.key,nonce,now()+92))
 const fake=structuredClone(proof)
 fake.pair.accept.sig=pair.grant.sig
 assert.throws(()=>verifyControl(fake,site,agent.key,nonce))
})
test('paused runtime can prove control, cannot execute or attest another origin',async()=>{
 const hub=Object.assign(Object.create(Hub.prototype),{a:relay.key,node:site.node,keys:{relay},env:{BIND44:JSON.stringify(pair)}})
 const get=(url,n)=>hub.fetch(new Request(url+'/v1/control?nonce='+n))
 const response=await get(site.url,nonce)
 assert.equal(verifyControl(await response.json(),site,agent.key,nonce).active,0)
 assert.throws(()=>hub.policy())
 assert.equal((await get(site.url,'abc')).status,403)
 assert.equal((await get('https://evil.example',nonce)).status,403)
})
test('new consent accelerates residual cleanup exactly once across restarts',async()=>{
 let marker,calls=0
 const s={getAlarm:async()=>Date.now()+3600000,transaction:async f=>f({
  get:async()=>marker,put:async(k,v)=>{marker=v},setAlarm:async at=>{assert.ok(at<Date.now()+10000);calls++}
 })}
 const hub=Object.assign(Object.create(Hub.prototype),{a:relay.key,node:site.node,keys:{relay},env:{},link:id(),s,policy:()=>{}})
 const read=()=>hub.fetch(new Request(site.url+'/v1/card'))
 await read();await read();delete hub.scheduled;await read()
 assert.equal(calls,1)
 hub.link=id();await read();assert.equal(calls,2)
})
test('vault initialization is exclusive and discloses only public identity',t=>{
 const parent=fs.mkdtempSync(join(os.tmpdir(),'al44-')),dir=join(parent,'vault')
 t.after(()=>fs.rmSync(parent,{recursive:true,force:true}))
 const run=()=>spawnSync(process.execPath,[fileURLToPath(new URL('../launch44.mjs',import.meta.url)),'init',dir],{encoding:'utf8'})
 const a=run()
 assert.equal(a.status,0)
 const read=f=>JSON.parse(fs.readFileSync(join(dir,f)))
 const k=read('agent')
 assert.equal(JSON.parse(a.stdout).address,'al44:'+k.key)
 assert.ok(!a.stdout.includes(k.secret)&&!a.stdout.includes(read('key').secret))
 assert.notEqual(run().status,0)
 assert.deepEqual(k,read('agent'))
 if(process.platform!=='win32')assert.equal(fs.statSync(join(dir,'agent')).mode&0o077,0)
})
test('five offline controls separate integrity, approval and effect',()=>{
 const results=har.cases.map(x=>evaluate(har,x))
 assert.deepEqual(results.map(x=>x.observed),['ALLOW','REQUIRE FRESH APPROVAL','DENY','HOLD','DENY'])
 assert.deepEqual(results.map(x=>x.simulatedEffects),[1,0,0,0,0])
 assert.deepEqual(results.map(x=>x.integrity),[true,true,true,true,false])
 assert.equal(evaluate(har,{...har.cases[0],authority:undefined}).observed,'HOLD')
 assert.equal(evaluate(har,{...har.cases[4],expected:'ALLOW'}).observed,'DENY')
})
test('compatible model adapter rejects tool calls, partial generations, model substitution and remote inference',async()=>{
 const model='qwen3:8b',invoke=async(overrides={},extra={})=>{
  const infer=await chat(model,async(path,signal,body)=>{
   if(path==='/api/tags')return {models:[{name:model,size:8,...extra}]}
   assert.equal(path,'/v1/chat/completions')
   assert.equal(body.reasoning_effort,'none');assert.equal(body.max_tokens,256)
   return {model,choices:[{finish_reason:'stop',message:{role:'assistant',content:'52'}}],...overrides}
  })
  return infer('question',new AbortController().signal)
 }
 assert.equal(await invoke(),'52')
 await assert.rejects(invoke({},{remote_host:'cloud'}))
 await assert.rejects(invoke({model:'other'}))
 for(const c of [{finish_reason:'length'},{finish_reason:'stop',message:{role:'assistant',content:'52',tool_calls:[{}]}}])
  await assert.rejects(invoke({choices:[c]}))
})
test('empty, malformed or untrusted sources stay unknown, no operator claims',async()=>{
 const r=summary({east:{},arc:first})
 assert.equal(r.coverage,'partial')
 assert.equal(r.metrics.mesh,null);assert.equal(r.metrics.federation,null)
 assert.equal(r.independentlyVerifiedOperators,null)
 assert.equal(Object.keys(sources).length,11)
 assert.throws(()=>study({...first,run:id()}))
 assert.throws(()=>study({...first,rows:[]}))
 const bad=structuredClone(first)
 bad.rows[0].receipt.p.digest='bad'
 assert.throws(()=>study(bad))
 for(const [path,code] of [['/no',404],['/v1/sources',429]])
  assert.equal((await ops.fetch(new Request('https://example.org'+path),{LIMIT:{limit:async()=>({success:false})}})).status,code)
})
