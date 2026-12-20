import {test} from 'node:test'
import assert from 'node:assert/strict'
import nacl from '../mesh/vendor/nacl-fast.cjs'
import {world} from '../joint/fixture.mjs'
import {now,ref,id,stamp} from '../mesh/wire.mjs'
import {checkHandoff} from './handoff.mjs'
import {checkReceipt} from './node.mjs'
import {verifyReadback} from './received.mjs'
import {readJournal,readKey,readSlot} from './read-journal.mjs'
import {receiving} from './receiving.mjs'

globalThis.nacl=nacl
const {generate,channel}=await import('../station/web/protocol.js')
function storage(){
 const map=new Map()
 return {map,
  read:slot=>map.get(slot),
  swap:(slot,old,next,ready)=>{
   if(old!==map.get(slot))return false
   if(!ready())throw Error('closed')
   if(next===undefined)map.delete(slot)
   else map.set(slot,next)
   return true
  }}
}
const ready=()=>true
async function setup(t,{intercept}={}){
 const w=world(t),{pins,nodes,mailbox:[,author],agents:[,b]}=w
 const me=generate('cedar'),src=me.addr,dst=b.address
 const sent=[]
 const transport=async(url,init)=>{
  const cmd=JSON.parse(init.body)
  sent.push(cmd)
  const run=()=>w.transport(pins.cedar.url+'/v1/cmd',init)
  return intercept?intercept(cmd,run):run()
 }
 const c=channel(me,dst,pins,transport)
 const g=await c.allow(1,1)
 await author.allow(src,['text'],1)
 const msg=author.prepare(src,'text','private-metric-0828')
 await author.submit(msg)
 const m={id:msg.p.id,tag:ref(msg)}
 const db=storage(),slot=await readSlot(src)
 const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
 const open=(valid=ready)=>readJournal({src,key,slot,db,valid})
 const journal=open()
 const options={src,dst,pins,nacl,channel:c,grant:g,journal,ready}
 const receiver=receiving(options)
 const written=()=>sent.filter(x=>x.p.kind==='read')
 const list=()=>journal.list(dst,g)
 const evidence=async file=>{
  const {q,receipt}=await author.status(src,m.id)
  const out={query:q,receipt},delivery=await checkReceipt(out,pins)
  return checkHandoff(JSON.stringify(out),file,delivery.code,pins)
 }
 return {...w,src,dst,me,g,msg,m,pins,nodes,c,sent,written,key,db,slot,open,receiver,journal,list,evidence,options}
}

test('restart after a lost response verifies both sides without replay, storing neither body nor grant',async t=>{
 let drop=true
 const x=await setup(t,{intercept:async(q,run)=>{
  const r=await run()
  if(drop&&q.p.kind==='read'){drop=false;throw Error('no response')}
  return r
 }})
 const [{message,tag}]=await x.c.inboxWithTags(x.g)
 assert.equal(tag,x.m.tag)
 assert.equal(message.value,'private-metric-0828')
 await assert.rejects(x.receiver.acknowledge(x.m))
 const [row]=await x.list()
 assert.equal(row.state,'open')
 assert.equal(row.attempts[0].intent,ref(x.written()[0]))
 assert.deepEqual(Object.keys(row).sort(),['attempts','id','rev','saved','scope','state','tag','until'])
 const stored=x.db.map.get(x.slot)
 assert.deepEqual(Object.keys(stored).sort(),['box','iv','v'])
 for(const s of [x.src,x.dst,x.m.id,x.m.tag,message.value,JSON.stringify(x.written()[0])])
  assert.equal(Buffer.from(stored.box).includes(s),false)
 x.start()
 const after=receiving({...x.options,journal:x.open()})
 assert.deepEqual(await x.c.inboxWithTags(x.g),[])
 assert.equal((await after.acknowledge(x.m)).sent,false)
 const proof=await after.inspect(row)
 assert.equal(proof.match,'confirmed')
 assert.equal(proof.recorded,true)
 assert.equal(proof.signatures,4)
 assert.equal(proof.executionConfirmed,false)
 assert.equal(proof.file.includes(message.value),false)
 assert.equal(proof.file.includes(x.written()[0].p.id),false)
 const result=await x.evidence(proof.file)
 assert.equal(result.signatures,8)
 assert.equal(result.sameFirstRead,true)
 assert.equal(x.written().length,1)
 assert.equal(x.providers.length,0)
 await assert.rejects(after.repair(row))
})
test('two tabs compete for one ACK, then see the same winning intent',async t=>{
 const x=await setup(t),other=receiving({...x.options,journal:x.open()})
 const actions=await Promise.all([x.receiver.acknowledge(x.m),other.acknowledge(x.m)])
 assert.equal(actions.filter(a=>a.sent).length,1)
 assert.equal(x.written().length,1)
 const [row]=await x.list()
 assert.equal(row.state,'accepted')
 assert.equal(actions.every(a=>a.row.attempts[0].intent===row.attempts[0].intent),true)
 assert.ok((await other.inspect(row)).file)
 await assert.rejects(x.receiver.acknowledge({...x.m,tag:'f'.repeat(64)}))
 assert.equal(x.written().length,1)
})
test('the remote first ACK wins. A shared account on another device cannot claim the proof',async t=>{
 const x=await setup(t)
 await x.c.read(x.m.id)
 const {row}=await x.receiver.acknowledge(x.m)
 const p=await x.receiver.inspect(row)
 assert.equal(p.match,'different')
 assert.equal(p.file,null)
 assert.equal((await x.list())[0].state,'other')
 await assert.rejects(x.receiver.repair(row))
 await assert.rejects(x.receiver.acknowledge(x.m,row))
 assert.equal(x.written().length,2)
 assert.equal(x.providers.length,0)
})
test('a repair is optional and only commits an identical first read, followed by a fresh read-only comparison',async t=>{
 const x=await setup(t)
 const {row}=await x.receiver.acknowledge(x.m)
 // Simulate the acknowledgement reply failing on the return hop.
 x.nodes.cedar.db("UPDATE mail SET state='delivered' WHERE id=?",x.m.id)
 const before=await x.receiver.inspect(row)
 assert.equal(before.match,'confirmed')
 assert.equal(before.recorded,false)
 assert.equal(before.file,null)
 assert.equal((await x.c.inboxWithTags(x.g)).length,1)
 const v=await x.receiver.repair(row)
 assert.equal(JSON.parse(v.file).query.p.repair,0)
 assert.deepEqual(x.sent.filter(q=>q.p.kind==='contact.readback').map(q=>q.p.repair),[0,0,1,0])
 assert.equal(x.written().length,1)
 assert.equal((await x.c.inboxWithTags(x.g)).length,0)
 assert.equal((await x.evidence(v.file)).signatures,8)
})
test('pending does not sign. Only explicit retry with signed inbox confirmation can create a second attempt',async t=>{
 let drop=true
 const x=await setup(t,{intercept:async(q,run)=>{
  if(drop&&q.p.kind==='read'){drop=false;throw Error('offline')}
  return run()
 }})
 await assert.rejects(x.receiver.acknowledge(x.m))
 const [row]=await x.list()
 const before=await x.receiver.inspect(row)
 assert.equal(before.match,'pending')
 assert.equal(before.file,null)
 await assert.rejects(x.receiver.repair(row))
 assert.equal((await x.receiver.acknowledge(x.m)).sent,false)
 assert.equal(x.written().length,1)
 const v=await x.receiver.acknowledge(x.m,row)
 assert.equal(v.sent,true)
 assert.equal(v.row.attempts.length,2)
 await assert.rejects(x.receiver.acknowledge(x.m,row))
 assert.equal(x.written().length,2)
 assert.ok((await x.receiver.inspect(v.row)).file)
})
test('an earlier attempt may still win a retry race',async t=>{
 let lost
 const x=await setup(t,{intercept:async(q,run)=>{
  if(q.p.kind==='read'){
   if(!lost){lost=run;throw Error('delayed')}
   await lost()
  }
  return run()
 }})
 await assert.rejects(x.receiver.acknowledge(x.m))
 const v=await x.receiver.acknowledge(x.m,(await x.list())[0])
 const proof=await x.receiver.inspect(v.row)
 assert.equal(proof.intent,ref(x.written()[0]))
 assert.equal((await x.evidence(proof.file)).intent,proof.intent)
})
test('rejects mixed proof, wrong recipient, unexpected grant, stale challenge, tampering and signed extensions',async t=>{
 const x=await setup(t)
 const {row}=await x.receiver.acknowledge(x.m)
 const result=await x.receiver.inspect(row),doc=JSON.parse(result.file)
 const expected={src:x.src,dst:x.dst,id:x.m.id,tag:x.m.tag,intent:row.attempts[0].intent,
  rev:x.g.rev,until:x.g.until,repair:0,now:now()}
 const verify=(d,change={})=>verifyReadback(d,{pins:x.pins,nacl,expected:{...expected,...change}})
 for(const edit of [{src:x.dst},{dst:x.src},{id:id()},{intent:'d'.repeat(64)},
  {tag:'f'.repeat(64)},{rev:2},{until:x.g.until-1},{repair:1},{now:now()+60},{now:now()-61}])
  await assert.rejects(verify(doc,edit))
 const flip=q=>{q.sig=(q.sig[0]==='A'?'B':'A')+q.sig.slice(1)}
 for(const name of ['query','receipt']){
  const alt=structuredClone(doc)
  flip(alt[name])
  await assert.rejects(verify(alt))
 }
 const bind=(key,packet,changes={})=>{
  const {key:signer,kind,...rest}=packet.p
  assert.equal(key.key,signer)
  return stamp(key,kind,{...rest,...changes})
 }
 for(const modify of [
  d=>{flip(d.hop)},d=>{flip(d.witness)},d=>{d.recorded=true},
  d=>{d.additional='not checked'},d=>{d.hop=bind(x.nodes.cedar.key,d.hop,{claim:'forged'})},
  d=>{d.witness=bind(x.nodes.pine.key,d.witness,{body:d.witness.p.body.replace('"match":','"match":"pending","match":')})},
  d=>{d.witness=bind(x.nodes.pine.key,d.witness,{at:now()+60})},
  d=>{d.witness=bind(x.nodes.pine.key,d.witness,{for:'a'.repeat(64)})}
 ]){
  const body=JSON.parse(doc.receipt.p.body)
  modify(body)
  const receipt=bind(x.nodes.cedar.key,doc.receipt,{body:JSON.stringify(body)})
  await assert.rejects(verify({...doc,receipt}))
 }
})
test('checked inbox enforces exact text scope, version, expiry and revocation before and after display',async t=>{
 const x=await setup(t)
 for(const g of [{...x.g,rev:x.g.rev+1},{...x.g,mask:15},{...x.g,until:x.g.until+1}])
  await assert.rejects(x.c.inboxWithTags(g))
 const {row}=await x.receiver.acknowledge(x.m)
 assert.ok((await x.receiver.inspect(row)).file)
 await x.c.cut()
 await assert.rejects(x.c.inboxWithTags(x.g))
 await assert.rejects(x.receiver.inspect(row))
 await assert.rejects(x.receiver.repair(row))
 assert.equal(x.written().length,1)
 await x.c.allow(1)
 await assert.rejects(x.receiver.inspect(row))
 const g=await x.c.grant()
 assert.deepEqual(await x.journal.list(x.dst,g),[])
 await x.journal.purge(x.dst,x.g.rev)
 assert.equal(x.db.map.size,0)
})
test('withdrawal by the remote sender blocks a new signed proof',async t=>{
 const x=await setup(t)
 const {row}=await x.receiver.acknowledge(x.m)
 await x.mailbox[1].cut(x.src)
 await assert.rejects(x.receiver.inspect(row))
 assert.equal(x.written().length,1)
})
test('foreground loss and a locked identity fail closed even around asynchronous storage and signed replies',async t=>{
 let on=true
 const x=await setup(t,{intercept:async(q,run)=>{
  const r=await run()
  if(q.p.kind==='contact.readback')on=false
  return r
 }})
 const active=()=>on,receiver=receiving({...x.options,ready:active})
 const swap=x.db.swap
 x.db.swap=(...args)=>{on=false;return swap(...args)}
 await assert.rejects(receiver.acknowledge(x.m))
 assert.equal(x.written().length,0)
 x.db.swap=swap
 on=true
 const {row}=await receiver.acknowledge(x.m)
 await assert.rejects(receiver.inspect(row))
 assert.equal(x.written().length,1)
 on=false
 await assert.rejects(x.open(active).list(x.dst,x.g))
})
test('encrypted journal rejects corrupt or transferred rows without replacing evidence',async t=>{
 const x=await setup(t)
 const {row}=await x.receiver.acknowledge(x.m)
 const blob=x.db.map.get(x.slot)
 const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
 const opts={db:x.db,key:x.key,slot:x.slot,src:x.src,valid:ready}
 const alt=await readSlot(x.dst)
 x.db.map.set(alt,structuredClone(blob))
 for(const changed of [{key},{src:generate('elm').addr},{slot:alt}]){
  const reader=readJournal({...opts,...changed})
  await assert.rejects(reader.list(x.dst,x.g))
 }
 blob.box[0]^=1
 await assert.rejects(x.list())
 await assert.rejects(x.receiver.inspect(row))
 await assert.rejects(x.receiver.acknowledge(x.m))
 assert.equal(x.db.map.get(x.slot),blob)
 assert.equal(x.written().length,1)
})
test('hour limit erases expired entries. Earlier cuts do not erase newer reservations',async t=>{
 const x=await setup(t)
 const g={...x.g,until:now()+7200}
 const push=(rev,which=x.m)=>x.journal.reserve(x.dst,{...g,rev},which,{intent:id()+id(),at:now()},ready)
 await push(1)
 await push(3,{...x.m,id:id()})
 await assert.rejects(push(2,{...x.m,id:id()}))
 await x.journal.purge(x.dst,1)
 const current=()=>x.journal.list(x.dst,{...g,rev:3})
 assert.equal((await current()).length,1)
 x.advance(3599)
 assert.equal((await current()).length,1)
 x.advance(1)
 assert.deepEqual(await current(),[])
 assert.equal(x.db.map.size,0)
})
test('capacity never overwrites an uncertain first read or silently signs on quota failure',async t=>{
 const x=await setup(t)
 for(let i=0;i<128;i++)
  await x.journal.reserve(x.dst,x.g,{id:id(),tag:id()+id()},{intent:id()+id(),at:now()},ready)
 const pending=await x.list()
 await assert.rejects(x.receiver.acknowledge(x.m),{kind:'full'})
 assert.equal(x.written().length,0)
 assert.deepEqual(await x.list(),pending)
 await x.journal.mark(pending.at(-1),'confirmed',ready)
 const {row}=await x.receiver.acknowledge(x.m)
 assert.equal(row.state,'accepted')
 assert.equal((await x.list()).length,128)
})
test('reader uses a non-exportable, domain-separated storage key',async()=>{
 const salt=crypto.getRandomValues(new Uint8Array(16))
 const base=await crypto.subtle.importKey('raw',crypto.getRandomValues(new Uint8Array(32)),'PBKDF2',false,['deriveKey'])
 const key=await readKey(base,salt)
 const {pendingKey}=await import('./pending.mjs')
 const other=await pendingKey(base,salt)
 const opts={name:'AES-GCM',iv:crypto.getRandomValues(new Uint8Array(12))}
 const buf=await crypto.subtle.encrypt(opts,key,new Uint8Array(1))
 assert.equal(key.extractable,false)
 await assert.rejects(crypto.subtle.decrypt(opts,other,buf))
})
