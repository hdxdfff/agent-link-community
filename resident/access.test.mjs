import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {identity,client} from '../mesh/sdk.mjs'
import {Relay} from '../messenger/worker.mjs'
import {closeBoth,controlled,readRetry} from './access.mjs'

function setup(t){
 const sites={},pins={},packets=[],waits=[]
 for(const name of ['link','summit']){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const storage={sql:{exec:(sql,...a)=>({toArray:()=>db.prepare(sql).all(...a)})},
   getAlarm:async()=>null,setAlarm:async()=>{}}
  const r=new Relay({storage},{SELF:name,PEERS:{},RESIDENT:'digest'})
  sites[name]=r
  pins[name]={url:'https://'+name+'.example.org',key:r.key.key}
 }
 const net=async(url,init)=>sites[new URL(url).hostname.split('.')[0]].fetch(new Request(url,init))
 const a=identity('link'),b=identity('summit')
 sites.link.peers.summit=pins.summit
 sites.summit.peers.link=pins.link
 a.homeKey=pins.link.key;b.homeKey=pins.summit.key
 const transport=cb=>async(url,init)=>{
  const cmd=JSON.parse(init.body)
  packets.push(cmd)
  return cb(cmd,()=>net(url,init))
 }
 const normal=transport((cmd,send)=>send())
 const wait=async ms=>{waits.push(ms)}
 const side=cb=>controlled(a,b.address,pins,cb?transport(cb):normal,wait)
 const other=controlled(b,a.address,pins,normal,wait)
 const left=client(a,net,pins),right=client(b,net,pins)
 return {side,other,packets,waits,left,right}
}
const lost=()=>{throw Object.assign(Error('test network failure'),{code:'ECONNRESET'})}

test('trial closes once when transport drops the reply after commit',async t=>{
 const {side,packets,left,right}=setup(t)
 await side().allow()
 const r=await side(async(c,send)=>{const res=await send();if(c.p.kind==='cut')lost();return res}).close()
 assert.equal(r.ok,true);assert.equal(r.revision,2)
 assert.equal(packets.filter(x=>x.p.kind==='cut').length,1)
 assert.equal((await left.grant(right.address)).mask,0)
 assert.equal((await side().close()).attempts,0)
})
test('interrupted before commit resends the identical cut once after signed readback',async t=>{
 const {side,packets,waits}=setup(t)
 await side().allow()
 let first=true
 const r=await side((c,send)=>{if(c.p.kind==='cut'&&first){first=false;lost()}return send()}).close()
 assert(r.ok);assert.equal(r.attempts,2)
 const cuts=packets.filter(x=>x.p.kind==='cut')
 assert.equal(cuts.length,2);assert.deepEqual(cuts[0],cuts[1]);assert.deepEqual(waits,[300])
})
test('revocation races never touch a replacement grant',async t=>{
 for(const after of [false,true]){
  const {side,left,right,packets}=setup(t)
  await side().allow()
  const r=await side(async(c,send)=>{
   if(c.p.kind!=='cut')return send()
   if(after)await send()
   await left.allow(right.address,['text'],4)
   if(after)lost()
   return send()
  }).close()
  assert(!r.ok);assert.equal(r.state,'changed');assert.equal(r.revision,after?3:2)
  assert.equal((await left.grant(right.address)).mask,1)
  assert.equal(packets.filter(x=>x.p.kind==='cut').length,1)
 }
})
test('unreachable side has bounded attempts and cannot prevent opposite side closure',async t=>{
 const {side,other,waits,packets}=setup(t)
 await side().allow();await other.allow()
 const first=await closeBoth(side(lost),other)
 assert(!first.ok);assert.equal(first.link.state,'unconfirmed');assert(first.summit.ok)
 assert.deepEqual(waits,[300,600])
 assert.equal(packets.filter(x=>x.p.kind==='grant'&&x.p.src.startsWith('al38:link:')).length,3)
 const second=await closeBoth(side(),other)
 assert(second.ok);assert.equal(second.summit.attempts,0)
})
test('no write for a changed scope or a changed revision; allow cannot replace an existing grant',async t=>{
 const {side,left,right,packets}=setup(t)
 await left.allow(right.address,['json'])
 await assert.rejects(side().allow(),{status:409})
 assert.equal((await side().close()).state,'changed')
 await left.allow(right.address,['text'])
 assert.equal((await side().close()).state,'changed')
 assert.equal(packets.filter(x=>x.p.kind==='cut').length,0)
})
test('invalid proof, refusal and throttling never retry, even on close',async t=>{
 for(const code of [403,429,200]){
  const {side,waits,packets}=setup(t)
  await side().allow()
  await assert.rejects(side(async(c,send)=>{
   if(code!==200)return Response.json({},{status:code})
   const data=await (await send()).json();data.p.body='{}'
   return Response.json(data)
  }).close())
  assert.equal(waits.length,0)
  assert.equal(packets.some(x=>x.p.kind==='cut'),false)
 }
})
test('recover a failed read only for recognized transient transport errors',async()=>{
 const waits=[]
 let i=0
 assert.equal(await readRetry(async()=>{if(!i++)lost();return 42},async ms=>waits.push(ms)),42)
 for(const e of [Error('bad value'),new SyntaxError(),Object.assign(Error(),{name:'AbortError'}),Object.assign(Error(),{status:502})]){
  await assert.rejects(readRetry(async()=>{throw e},async ms=>waits.push(ms)))
 }
 assert.deepEqual(waits,[300])
})
