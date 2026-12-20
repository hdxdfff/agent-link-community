import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,lstatSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createNode,read,station,offer,withTrial} from './files.mjs'
import {keypair,stamp,now} from '../mesh/wire.mjs'
function lab(t){
 const tmp=mkdtempSync(join(tmpdir(),'al-operator-'))
 t.after(()=>rmSync(tmp,{recursive:true,force:true}))
 const root=join(tmp,'owner'),node=createNode(root,'delta'),folder=join(root,'trial')
 const origin='https://'+node.script+'.sandbox.workers.dev'
 const key=keypair(),name=node.name,operator=node.owner
 const serve=async()=>Response.json(stamp(key,'trial.card',{at:now(),name,origin,operator}))
 return {tmp,root,node,folder,key,origin,serve,operator}
}
test('only the signed public offer is shared, the deployment only knows the operator public key',async t=>{
 const w=lab(t)
 const summary=await offer(w.folder,w.origin,w.serve)
 assert.equal(summary.key,w.key.key)
 assert.equal(summary.owner,w.node.owner)
 const cfg=station(w.node)
 assert(!cfg.ai&&!cfg.services)
 assert.equal(cfg.vars.OWNER,w.node.owner)
 for(const file of [join(w.root,'wrangler.json'),join(w.root,'node.json'),join(w.folder,'offer.json')]){
  const text=readFileSync(file,'utf8')
  assert(!text.includes('secret'))
  for(const k of [join(w.root,'operator.key'),join(w.folder,'agent.key')])assert(!text.includes(read(k,true).secret))
 }
 if(process.platform!=='win32'){
  assert.equal(lstatSync(w.root).mode&0o077,0)
  assert.equal(lstatSync(join(w.root,'operator.key')).mode&0o077,0)
 }
 await assert.rejects(offer(w.folder,w.origin,w.serve))
 assert.throws(()=>createNode(w.root,'delta'))
})
test('refuse a changed relay key, origin, or operator before publication',async t=>{
 const w=lab(t)
 await offer(w.folder,w.origin,w.serve)
 const another=join(w.root,'next')
 await assert.rejects(offer(another,'https://another.operator.workers.dev',()=>assert.fail()))
 for(const [key,owner] of [[keypair(),w.operator],[w.key,keypair().key]]){
  await assert.rejects(offer(another,w.origin,async()=>Response.json(stamp(key,'trial.card',{at:now(),name:'delta',origin:w.origin,operator:owner}))))
 }
})
test('private files are exclusive, resume uses the same checkpoint',async t=>{
 const w=lab(t)
 await offer(w.folder,w.origin,w.serve)
 await withTrial(w.folder,async store=>{
  store.put('checkpoint.json',{ok:1})
  assert.throws(()=>store.put('checkpoint.json',{ok:2}))
  await assert.rejects(withTrial(w.folder,()=>assert.fail()))
 })
 await withTrial(w.folder,async store=>assert.deepEqual(store.get('checkpoint.json'),{ok:1}))
})
test('sample requires two verified closures under a known, separately recorded code',async()=>{
 const {verifyClosed}=await import('./protocol.mjs')
 const file=JSON.parse(readFileSync(new URL('./sample.json',import.meta.url)))
 const v=verifyClosed(file.bundle,'de5909c2718d8c6d9ce51f31836eeaf29ce93112bc4c42fa55c9a70a960adbcd',file.closures)
 assert.equal(v.signatures,16)
 assert.deepEqual(v.hosted,[])
 assert.equal(v.summary,'dfb8cdff6fb63373c146242d809cd843da2b4c1894608a0f2c2a3faf04c0a9b7')
})
test('pilot cannot select another service by supplying a binding or extra key through configuration',t=>{
 const w=lab(t)
 assert.throws(()=>station({...w.node,flag:true}))
 assert.throws(()=>station({...w.node,script:'another'}))
 assert.throws(()=>station(w.node,'https://unrelated.sandbox.workers.dev'))
 assert.throws(()=>station(w.node,w.origin))
})

test('operator reader accepts layout changes but rejects ambiguous evidence before using it',t=>{
 const {tmp}=lab(t)
 const path=join(tmp,'untrusted.json')
 const packet={label:'a b \"c\" \\d',side:0}
 for(const spaces of [0,2,4]){
  const json=JSON.stringify(packet,null,spaces).replaceAll('\n','\r\n')+'\r\n'
  writeFileSync(path,json)
  assert.deepEqual(read(path),packet)
  if(spaces===4)assert.throws(()=>read(path,false,true))
 }
 for(const bad of ['{"side":0,"side":0}','{"side":-0}','{"side":1.0}','{"side":1e0}',
      '{"\\u0073ide":0}','\ufeff{"side":0}',Buffer.from([0x22,0x80,0x22])]){
  writeFileSync(path,bad)
  assert.throws(()=>read(path))
 }
})
