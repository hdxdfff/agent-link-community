import {test} from 'node:test'
import assert from 'node:assert/strict'
import {world} from '../joint/fixture.mjs'
import {stamp,id,now,proof} from '../mesh/wire.mjs'
import {checkedProfile} from './checked.mjs'

async function setup(t,mask=['text']){
 const w=world(t),[a,b]=w.agents,[left,right]=w.mailbox
 const g=await left.allow(b.address,mask,1)
 await right.allow(a.address,mask,1)
 const h=w.nodes.cedar
 function packet(fields={},signer=a){
  return stamp(signer.signing,'contact.inbox',{src:a.address,dst:b.address,id:id(),at:now(),
   relay:h.key.key,mask:g.mask,rev:g.rev,until:g.until,...fields})
 }
 async function use(q){
  const r=await h.command(q)
  const v=proof(r,h.key.key,'proof',q)
  assert.deepEqual([v.rev,v.mask,v.until],[g.rev,g.mask,g.until])
  return v.items
 }
 return {...w,a,b,left,right,g,h,packet,use}
}
test('one scoped inbox keeps one replay nonce and no read or inference effect',async t=>{
 const {a,h,right,packet,use,providers}=await setup(t)
 const msg=right.prepare(a.address,'text','one')
 await right.submit(msg)
 assert.deepEqual(checkedProfile,{version:1,inbox:true,maxItems:4})
 const u=packet(),before=h.one('select count(*) n from cmds').n
 assert.deepEqual(await use(u),[msg])
 assert.equal(h.one('select count(*) n from cmds').n,before+1)
 await assert.rejects(use(u),{status:409})
 assert.equal(h.one('SELECT state FROM mail WHERE id=?',msg.p.id).state,'delivered')
 assert.equal(providers.length,0)
})
test('renewal never restores a previous grant or its inbox',async t=>{
 const {a,b,left,right,use,packet,h}=await setup(t)
 await right.submit(right.prepare(a.address,'text','hello'))
 const q=packet()
 await left.cut(b.address)
 const current=await left.allow(b.address,['text'],1)
 await assert.rejects(use(q),{status:403})
 const cmd=packet({rev:current.rev,until:current.until})
 const result=proof(await h.command(cmd),cmd.p.relay,'proof',cmd)
 assert.deepEqual(result.items,[])
})
test('only one exact grant, identity, contact and pinned relay, with no subcommands',async t=>{
 const {a,b,h,packet,use,g}=await setup(t)
 for(const changed of [{relay:b.signing.key},{rev:g.rev+1},{until:g.until+1},{mask:12},{mask:3},
  {id:'not-an-id'},{dst:a.address},{src:b.address},{at:now()-60},{mask:0},{at:now()+60}]){
  await assert.rejects(use(packet(changed)))
 }
 for(const changed of [{query:'status'},{target:id()},{op:'read'},{body:'x'}]){
  await assert.rejects(use(packet(changed)))
 }
 await assert.rejects(use(packet({},b)),{status:403})
 const changed=packet()
 changed.p.at+=2
 await assert.rejects(use(changed),{status:403})
 assert.equal(h.one('SELECT rev FROM grants WHERE me=? AND peer=?',a.address,b.address).rev,g.rev)
 assert.equal(h.one('SELECT count(*) AS n FROM mail').n,0)
})
test('in-flight duplicate refused before remote await, withdrawal beats an observation',async t=>{
 const {packet,use,h,left,b}=await setup(t)
 const collect=h.collectInbox.bind(h),req=packet()
 let enter,release
 const reached=new Promise(y=>enter=y),pause=new Promise(y=>release=y)
 h.collectInbox=async (...args)=>{
  const result=await collect(...args)
  enter()
  await pause
  return result
 }
 const read=use(req)
 await reached
 await assert.rejects(use(req),{status:409})
 await left.cut(b.address)
 release()
 await assert.rejects(read,{status:403})
})
test('empty queries must complete during the original grant and freshness window',async t=>{
 const {advance,packet,use,h}=await setup(t,['request','result'])
 const collect=h.collectInbox.bind(h)
 assert.deepEqual(await use(packet()),[])
 h.collectInbox=async (...args)=>{
  const result=await collect(...args)
  advance(60)
  return result
 }
 await assert.rejects(use(packet()),{status:403})
 advance(3601)
 await assert.rejects(use(packet()),{status:403})
})
test('the other side can withdraw delivery before an inspection',async t=>{
 const {a,right,h,use,packet}=await setup(t)
 const m=right.prepare(a.address,'text','before')
 await right.submit(m)
 await right.cut(a.address)
 assert.deepEqual(await use(packet()),[])
 assert.equal(h.one('SELECT state FROM mail WHERE id=?',m.p.id).state,'revoked')
})
test('a maximum four-item batch stays inside the original envelope bounds',async t=>{
 const {a,right,h,packet}=await setup(t)
 for(let n=0;n<5;n++)await right.submit(right.prepare(a.address,'text','w'.repeat(3400)))
 const q=packet(),r=await h.command(q)
 const result=proof(r,h.key.key,'proof',q)
 assert.equal(result.items.length,4)
 assert.ok(r.p.body.length<52000)
 assert.ok(JSON.stringify(r).length<60000)
})
