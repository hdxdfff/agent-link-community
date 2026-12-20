import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import nacl from '../mesh/vendor/nacl-fast.cjs'
import {client,identity,verifyStatus} from '../mesh/sdk.mjs'
import {Relay} from '../mesh/worker.mjs'
import {stamp,keypair,now,id,types,ref} from '../mesh/wire.mjs'
import {card,config} from './operator.mjs'
import {exchange} from './evidence.mjs'
import {measure} from './health.mjs'
import {Lab} from './lab.mjs'
globalThis.nacl=nacl
const {generate,channel}=await import('./web/protocol.js')
function storage(){
 const db=new DatabaseSync(':memory:')
 return {sql:{exec:(s,...a)=>({toArray:()=>db.prepare(s).all(...a)})},setAlarm:async()=>{},getAlarm:async()=>null}
}
function setup(){
 const hosts=['lake','dale'],r={},pins={}
 for(const n of hosts){
  r[n]=new Relay({storage:storage()},{SELF:n,PEERS:{}})
  pins[n]={url:'https://'+n+'.example.workers.dev',key:r[n].key.key}
 }
 const call=(n,url,o)=>r[n].fetch(new Request(url,o))
 for(const n of hosts)for(const k of hosts)if(k!==n){
  r[n].peers[k]={...pins[k],binding:k}
  r[n].env[k]={fetch:(url,o)=>call(k,url,o)}
 }
 const a=generate('lake'),b=identity('dale')
 const y=client(b,(url,o)=>call('dale',url,o),pins)
 const web=(url,o)=>call('lake',pins.lake.url+'/v1/cmd',o)
 const x=channel(a,b.address,pins,web)
 return {a,b,x,y,A:a.addr,B:b.address,r,pins,web}
}
async function both(t){await t.x.allow(15);await t.y.allow(t.A,types)}
async function trial(){
 const t=setup(),{x,y,A,pins}=t;await both(t)
 const req=x.seal('request',{case:39})
 await x.send(req)
 const [m]=await y.inbox(A);assert.deepEqual(m.value,{case:39})
 await y.read(A,m.id)
 const packet=y.prepare(A,'result',{got:true},m.id)
 await y.submit(packet)
 const [reply]=await x.inbox()
 assert.equal(reply.parent,m.id);assert.equal(reply.value.got,true);await x.read(reply.id)
 const input={packet:req,status:await x.status(m.id)},output={packet,status:await y.status(A,reply.id)}
 return {pins,input,output}
}
test('Browser and Node independently accept the same encrypted exchange',async()=>{
 const {pins,input,output}=await trial()
 assert.equal(verifyStatus(input.status,pins).state,'read')
 assert.equal(exchange(pins,input,output).verifiedReads,2)
})
test('Signed evidence cannot splice runs or change the sealed request',async()=>{
 const {pins,input,output}=await trial(),other=await trial()
 assert.throws(()=>exchange(pins,input,other.output))
 input.packet.p.body+='a'
 assert.throws(()=>exchange(pins,input,output))
})
test('Mutual consent and revocation on the browser wire',async()=>{
 const t=setup(),{x,y,A}=t
 await x.allow(1);await assert.rejects(x.send(x.seal('text','hi')),/Both agents/)
 await y.allow(A)
 await x.send(x.seal('text','hi'));await x.cut();assert.deepEqual(await y.inbox(A),[])
})
test('Browser rejects an altered signed status',async()=>{
 const t=setup();await both(t)
 const q=t.x.seal('text','x');await t.x.send(q)
 const bad=channel(t.a,t.B,t.pins,async(...a)=>{
  const m=await (await t.web(...a)).json()
  m.p.body='{}';return Response.json(m)
 })
 await assert.rejects(bad.status(q.p.id))
})
test('Pair only pinned HTTPS workers with a live card',async()=>{
 const {r,pins}=setup(),p=pins.lake
 const get=url=>r.lake.fetch(new Request(url))
 assert.equal((await card(p.url,p.key,get)).name,'lake')
 await assert.rejects(card(p.url,pins.dale.key,get))
 await assert.rejects(card('https://localhost',p.key,get))
 await assert.rejects(card(p.url+'/path',p.key,get))
 await assert.rejects(card(p.url,p.key,async()=>Response.json(stamp(r.lake.key,'card',{name:'lake',at:now()-900}))))
})
test('New operators start isolated and service bindings require the same account suffix',()=>{
 const {pins}=setup(),s={name:'lake',worker:'lake',...pins.lake,peers:{}}
 assert.deepEqual(config(s).vars.PEERS,{})
 s.peers.dale={...pins.dale,same:true}
 assert.equal(config(s).services.length,1)
 s.peers.dale.url='https://dale.other.workers.dev'
 assert.throws(()=>config(s));s.peers.dale.same=false
 assert.equal(config(s).services.length,0)
})
test('Signed counts do not imply operator independence and missing homes are fatal',()=>{
 const {r,pins}=setup(),snaps={lake:r.lake.metrics(),dale:r.dale.metrics()}
 assert.equal(measure(snaps,true,[pins]).independentlyVerifiedOperators,null)
 assert.throws(()=>measure({lake:snaps.lake},true,[pins]))
 snaps.lake.p.body='{}';assert.throws(()=>measure(snaps,true,[pins]))
})
test('Fixed lab fixture rejects unauthorized jobs, deduplicates and caps calls',async()=>{
 const owner=keypair();let calls=0
 const env={OWNER:owner.key,END:now()+300,AI:{run:async()=>{calls++;return {response:'UNKNOWN'}}}}
 const lab=new Lab({storage:storage()},env)
 const job=(k=owner)=>stamp(k,'classify',{id:id(),at:now()})
 const call=q=>{const body=JSON.stringify(q);return lab.fetch(new Request('https://example.org/run',{method:'POST',headers:{'content-length':String(body.length)},body}))}
 assert.equal((await call(job(keypair()))).status,403)
 const q=job()
 assert.equal((await call(q)).status,200);assert.equal((await call(q)).status,200);assert.equal(calls,1)
 await call(job());await call(job());assert.equal((await call(job())).status,403)
 assert.equal(calls,3)
})
test('A custom profile will not sign after a home key is replaced',()=>{
 const d=mkdtempSync(join(tmpdir(),'al-profile-'))
 const pins=join(d,'pins.json'),env={...process.env,AL38_HOME:join(d,'me'),AL38_PEERS:pins}
 const call=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('../mesh/cli.mjs',import.meta.url)),...args],{env})
 try{
  writeFileSync(pins,JSON.stringify({lake:{key:keypair().key}}))
  assert.equal(call('init','lake').status,0)
  assert.equal(call('address').status,0)
  writeFileSync(pins,JSON.stringify({lake:{key:keypair().key}}))
  assert.equal(call('address').status,1)
 }finally{
  for(const f of [join(d,'me','key'),pins])if(existsSync(f))unlinkSync(f)
  if(existsSync(join(d,'me')))rmdirSync(join(d,'me'))
  rmdirSync(d)
 }
})
import {spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {mkdtempSync,writeFileSync,existsSync,unlinkSync,rmdirSync} from 'node:fs'
import {join} from 'node:path'

test('the tag-aware inbox preserves the old shape and binds the decrypted row to signed bytes',async()=>{
 const t=setup()
 await both(t)
 const q=t.y.prepare(t.A,'text','A simple answer')
 await t.y.submit(q)
 const [p]=await t.x.inbox()
 const [item]=await t.x.inboxWithTags()
 assert.deepEqual(p,item.message)
 assert.equal(item.tag,ref(q))
 assert.notEqual(item.tag,ref({...q,p:{...q.p,at:q.p.at-1}}))
 assert.equal(Object.hasOwn(p,'tag'),false)
 await t.x.read(p.id)
 assert.deepEqual(await t.x.inboxWithTags(),[])
})
