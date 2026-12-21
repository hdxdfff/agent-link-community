import test from 'node:test'
import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
import nacl from '../mesh/vendor/nacl-fast.cjs'
import {world} from '../joint/fixture.mjs'
import {id,now,check,stamp} from '../mesh/wire.mjs'
import {localContacts,contactSlot} from './card-store.mjs'
import {meetWire} from './intro-wire.mjs'
import {verifyRevocation} from '../talk/closed.mjs'
import {verifyDelivery} from '../delivery/proof.mjs'
import {preview,join,scopedTransport,checkedGrant,validMessage} from './summit/policy.mjs'
globalThis.nacl=nacl
const {vault}=await import('./summit/vault.mjs')
const {mailbox}=await import('./summit/mail.mjs')
const {subscribe,watch}=await import('./summit/signal.mjs')
const yes=()=>true
const no=()=>false
const reject=(p,kind)=>assert.rejects(p,kind?{kind}:undefined)
const json=JSON.stringify
function database(){
 const data=new Map()
 const same=({slot,old})=>isDeepStrictEqual(data.get(slot),old)
 const put=({slot,next})=>next===undefined?data.delete(slot):data.set(slot,structuredClone(next))
 return {data,read:async slot=>structuredClone(data.get(slot)),
  async swap(slot,old,next,ok){
   if(!same({slot,old})||!ok())return false
   put({slot,next});return true
  },
  async swapPair(a,b,ok){
   if(!same(a)||!same(b)||!ok())return false
   put(a);put(b);return true
  }}
}
async function setup(t){
 const w=world(t,{cardHomes:true}),db=database(),calls=[],log=[],password=id()+id()
 const a=w.agents[0],pins=w.pins,me=w.mailbox[0]
 let lose=null,after,before
 async function request(path,opts){
  assert.equal(path,'/v1/cmd')
  assert.equal(opts.credentials,'omit')
  assert.equal(opts.referrer,'')
  assert.equal(opts.redirect,'error')
  const p=JSON.parse(opts.body).p
  log.push(p.kind)
  if(before?.kind===p.kind){const f=before.run;before=null;await f(JSON.parse(opts.body))}
  const reply=await w.transport(pins.summit.url+path,opts)
  if(lose===p.kind){lose=null;throw Error('connection closed')}
  if(after?.kind===p.kind){const f=after.run;after=null;await f()}
  return reply
 }
 async function transport(home,body){
  calls.push(JSON.parse(body))
  const result=await w.nodes[home].fetch(new Request(pins[home].url+'/v1/meet',{method:'POST',
   headers:{'Content-Type':'application/json','Content-Length':String(body.length)},body}))
  assert.equal(result.status,200)
  return result.text()
 }
 const signer=await crypto.subtle.importKey('pkcs8',Buffer.from(a.signing.secret,'base64url'),'Ed25519',false,['sign'])
 const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
 const host=localContacts({src:a.address,key,slot:await contactSlot(id()),db:database(),valid:yes}).introductions({pins,signer,transport})
 const safe=vault({pins,transport,db,request})
 const create=()=>safe.open({create:true,password,confirm:password},yes)
 const unlock=()=>safe.open({create:false,password},yes)
 const pair=async()=>{
  const letter=await host.invite('ridge'),x=await preview(letter.invitation,pins,transport),s=await create()
  const guest=await join(s.meet,x,'林间',yes),mine=await host.resume(letter.revision)
  const first=await host.confirm(mine.revision,guest.myCode)
  const last=await s.meet.confirm(guest.revision,mine.myCode)
  const ready=await host.resume(first.revision)
  assert.ok(ready.pin&&last.pin)
  const c=await mailbox(s,last.pin,yes)
  return {s,pin:last.pin,c,letter,ready,last,access:async()=>{
   const g=await c.change(await c.access(),900)
   await me.allow(s.src,['text'],1)
   return g
  }}
 }
 return {w,pins,calls,db,me,log,transport,host,safe,pair,create,unlock,signer,
  before:(kind,run)=>{before={kind,run}},drop:kind=>{lose=kind},hook:(kind,run)=>{after={kind,run}}}
}
test('cold preview sends no local identity and joining binds a fresh matching offer',async t=>{
 const {pins,calls,host,safe,transport,create,w}=await setup(t)
 const offer=await host.invite('summitdesk')
 await reject(preview('https://example.net',pins,transport),'locator')
 await reject(preview(offer.invitation.replace('link','summit'),pins,transport),'network')
 assert.equal(calls.length,1)
 const shown=await preview(offer.invitation,pins,transport)
 assert.equal(await safe.exists(),false)
 assert.deepEqual(Object.keys(calls[1].p).sort(),['at','id','kind','room'])
 assert.deepEqual(Object.keys(calls[1]),['p'])
 const s=await create()
 for(const patch of [{address:s.src},{fingerprint:'0'.repeat(64)},{until:shown.until+1}])
  await reject(join(s.meet,{...shown,...patch},'leaf',yes),'changed')
 await reject(join(s.meet,shown,'leaf',no),'expired')
 await reject(join(s.meet,shown,'official',yes),'label')
 assert.equal(calls.some(x=>x.p.kind==='meet.join'),false)
 const desk=await join(s.meet,shown,'leaf',yes)
 await reject(s.meet.confirm(desk.revision,desk.myCode),'mismatch')
 assert.equal((await s.book.list()).length,0)
 assert.equal(w.providers.length,0)
})
test('identity creation across competing tabs, wrong unlock, tamper and locked sessions fail closed',async t=>{
 const {create,safe,unlock,db}=await setup(t)
 await reject(safe.open({create:true,password:'tiny',confirm:'tiny'},yes),'pass')
 await reject(safe.open({create:true,password:id(),confirm:id()},yes),'confirm')
 const race=await Promise.allSettled([create(),create()])
 assert.equal(race.filter(r=>r.status==='fulfilled').length,1)
 const s=race.find(x=>x.value).value
 s.close()
 await reject(s.book.list(),'closed')
 await reject(safe.open({create:false,password:id()},yes),'password')
 assert.ok((await unlock()).src===s.src)
 assert.equal(db.data.size,1)
 for(const entry of db.data.values()){
  assert.deepEqual(Object.keys(entry).sort(),['box','iv','salt','v'])
  entry.box[0]^=1
 }
 await reject(unlock(),'password')
 await reject(create(),'raced')
})
test('one pin per side, no grant implied, two independent offline receipts and rollback-safe lock',async t=>{
 const {w,pair,pins,unlock,log}=await setup(t)
 const {s,pin,c,ready,last}=await pair()
 assert.equal(log.length,0)
 assert.deepEqual(await c.access(),{mask:0,until:0,rev:0})
 const evidence=await s.meet.receipt(pin)
 const pairProof=await meetWire(pins).match(ready.record,evidence.record,{host:ready.myCode,guest:last.myCode})
 assert.equal(pairProof.host.role,'host')
 await reject(c.send(await c.access(),'hi'),'stale')
 await reject(c.change(await c.access(),7200))
 s.close()
 await reject(c.access(),'closed')
 const s2=await unlock()
 assert.equal((await s2.book.list()).length,1)
 assert.ok((await s2.meet.receipt(pin)).record===evidence.record)
 w.advance(86401)
 assert.equal(await s2.meet.receipt(pin),null)
 assert.equal(w.providers.length,0)
})
test('two-way text, explicit read, two receipts, mutual cut and forget without inference',async t=>{
 const {w,pair,me,pins,log,db}=await setup(t)
 const {s,c,pin}=await pair()
 const g=await c.change(await c.access(),900)
 await reject(c.send(g,'not permitted yet'),'refusedSend')
 assert.ok(!(await c.load(g)).pending)
 await me.allow(s.src,['text'],1)
 const body='This line never appears in cleartext in storage.'
 const delivery=await c.send(g,body)
 assert.equal(delivery.value.state,'delivered')
 assert.equal(delivery.value.signatures,4)
 const [m]=await me.inbox(s.src)
 assert.ok(m.value===body)
 await me.read(s.src,m.id)
 const checked=await c.status(g,(await c.load(g)).outgoing[0])
 const final=await verifyDelivery(JSON.parse(checked.file),{pins})
 assert.ok(final.clientRead&&!final.executionConfirmed)
 const packet=me.prepare(s.src,'text','<svg onload=alert(1)>')
 await me.submit(packet)
 const item=(await c.load(g)).inbox[0]
 assert.equal(log.includes('read'),false)
 assert.ok(item.text.startsWith('<svg'))
 const back=await c.acknowledge(g,item)
 assert.ok(back.file&&back.recorded&&back.signatures===4&&!back.executionConfirmed)
 assert.equal((await me.status(s.src,item.id)).data.state,'read')
 assert.equal((await c.load(g)).inbox.length,0)
 for(const row of db.data.values())for(const str of [body,pin.label,pin.address,s.src,packet.p.body])
  assert.ok(!Buffer.from(row.box).includes(Buffer.from(str)))
 await reject(c.forget(),'active')
 await me.cut(s.src)
 await reject(c.send(g,'revoked'),'refusedSend')
 let file
 const revoked=await c.change(g,0,text=>{file=text})
 assert.equal(verifyRevocation(file,{pins}).revision,1)
 assert.deepEqual(revoked,{rev:2,mask:0,until:0})
 await reject(c.load(g),'stale')
 await c.forget()
 assert.equal((await s.book.list()).length,0)
 await reject(c.access(),'missing')
 assert.equal(w.providers.length,0)
})
test('a lost send response survives lock and relay restart, resolves the same ID exactly once',async t=>{
 const {w,pair,drop,unlock,log,me}=await setup(t)
 const {s,pin,c,access}=await pair()
 const g=await access()
 drop('contact.text')
 await reject(c.send(g,'only once'),'transport')
 s.close()
 w.advance(74)
 w.start()
 const restored=await unlock(),retry=await mailbox(restored,pin,yes)
 const {pending}=await retry.load(g)
 assert.equal(pending.op,'send')
 await reject(retry.send(g,'no duplicate'),'pending')
 const status=await retry.recover(g,pending)
 assert.equal(status.value.state,'delivered')
 assert.equal(status.value.id,pending.id)
 assert.equal((await retry.load(g)).outgoing[0].text,null)
 assert.equal((await me.inbox(s.src)).length,1)
 assert.equal(log.filter(x=>x==='contact.text').length,1)
 await reject(retry.recover(g,pending),'changed')
 drop('cancel')
 const cancelled=await retry.cancel(g,(await retry.load(g)).outgoing[0])
 assert.equal(cancelled.value.state,'cancelled')
 assert.equal(log.filter(x=>x==='cancel').length,1)
 assert.equal((await me.inbox(s.src)).length,0)
})
test('a lost read response is observed after reopening, no repeated read or recreated grant',async t=>{
 const {w,pair,drop,unlock,log,me}=await setup(t)
 const {s,pin,c,access}=await pair()
 const g=await access()
 await me.submit(me.prepare(s.src,'text','private return'))
 const batch=await c.load(g)
 drop('read')
 await reject(c.acknowledge(g,batch.inbox[0]),'transport')
 s.close()
 w.advance(68)
 const other=await mailbox(await unlock(),pin,yes)
 const row=(await other.load(g)).reads[0]
 assert.equal(row.state,'open')
 const observed=await other.inspect(g,row)
 assert.ok(observed.recorded&&observed.file)
 assert.equal(log.filter(x=>x==='read').length,1)
 w.advance(835)
 await reject(other.inspect(g,row),'stale')
 assert.equal(log.filter(x=>x==='allow').length,1)
})
test('two tabs cannot double-send, replace a pin or act after stale consent',async t=>{
 const {pair,log,unlock,hook}=await setup(t)
 const {s,pin,c,access}=await pair()
 const g=await access(),other=await mailbox(await unlock(),pin,yes)
 const both=await Promise.allSettled([c.send(g,'one'),other.send(g,'two')])
 assert.equal(both.filter(x=>x.status==='fulfilled').length,1)
 assert.equal(log.filter(x=>x==='contact.text').length,1)
 const cut=await other.change(g,0)
 await reject(c.send(g,'reject'),'stale')
 await reject(other.change(g,3600),'stale')
 await reject(c.load(g),'stale')
 const next=await c.change(cut,900)
 assert.equal((await c.load(next)).outgoing.length,0)
 hook('grant',()=>s.close())
 await reject(c.send(next,'lock in flight'),'closed')
 assert.equal(log.filter(x=>x==='contact.text').length,1)
})
test('a different relay, stale nonce and forged hint cannot subscribe or create a message',async t=>{
 const {w,pins}=await setup(t)
 const a=w.agents[1],src=a.address
 const signer=await crypto.subtle.importKey('pkcs8',Buffer.from(a.signing.secret,'base64url'),'Ed25519',false,['sign'])
 const ok={src,pins,signer,valid:yes}
 const challenge=id(),packet=stamp(w.nodes.summit.key,'challenge',{at:now(),challenge})
 const signed=JSON.parse(await subscribe(json(packet),ok))
 assert.equal(check(signed,a.signing.key,'subscribe','src at challenge').challenge,challenge)
 await reject(subscribe(json(packet),{...ok,valid:no}),'closed')
 await reject(subscribe(json(stamp(w.nodes.link.key,'challenge',{at:now(),challenge})),ok))
 await reject(subscribe(json({...packet,p:{...packet.p,challenge:id()}}),ok))
 await reject(subscribe('ready',ok))
 const hints=[],states=[],opens=[]
 const host=Object.assign(new EventTarget(),{navigator:{onLine:true},WebSocket:class{
  constructor(url){this.url=url;this.sent=[];opens.push(this)}
  close(){this.end=true}
  send(data){this.sent.push(data)}
 }})
 const stop=watch({...ok,host,onState:x=>states.push(x),onHint:x=>hints.push(x)})
 t.after(stop)
 const ws=opens[0]
 assert.equal(ws.url,pins.summit.url.replace('https','wss')+'/v1/signal')
 await ws.onmessage({data:json(packet)})
 assert.equal(ws.sent.length,1)
 await ws.onmessage({data:'ready'})
 await ws.onmessage({data:'sync'})
 await ws.onmessage({data:'{"kind":"read"}'})
 assert.ok(ws.end)
 assert.deepEqual(hints,['ready','sync'])
 host.navigator.onLine=false
 host.dispatchEvent(new Event('offline'))
 host.navigator.onLine=true
 host.dispatchEvent(new Event('online'))
 assert.equal(opens.length,2)
 await opens[1].onmessage({data:'ready'})
 assert.equal(opens[1].sent.length,0)
 assert.deepEqual(hints,['ready','sync'])
 stop()
 host.dispatchEvent(new Event('online'))
 assert.equal(opens.length,2)
 w.advance(61)
 await reject(subscribe(json(packet),ok),'untrusted')
})
test('the Summit transport admits neither arbitrary URLs, broader scopes, tasks nor malformed responses',async()=>{
 const src='one',dst='two',seen=[]
 let response
 const scoped=scopedTransport(src,dst,yes,async(path,opts)=>{
  seen.push(path)
  assert.equal(opts.mode,'same-origin')
  return response
 })
 const call=p=>scoped('https://example.org/ignored',{body:json({p:{src,dst,...p}})})
 for(const p of [{kind:'send',type:'text',parent:''},{kind:'allow',until:now()+900,mask:15},{kind:'allow',until:now()+7200,mask:1},
  {kind:'send',type:'request',parent:''},{kind:'send',type:'text',parent:id()},{kind:'agent.take'},
  {kind:'grant',dst:src},{kind:'read',src:dst},{kind:'history.set'},{kind:'inbox'}])await reject(call(p),'refused')
 assert.deepEqual(seen,[])
 for(const text of ['{"ok":true,"ok":true}','{"ok":true} ','x'.repeat(48001)]){
  response=new Response(text,{headers:{'Content-Type':'application/json'}})
  await reject(call({kind:'grant'}),'untrusted')
 }
 assert.ok(seen.every(path=>path==='/v1/cmd'))
 for(const bad of ['','  ','\u2067code','\u0000','\ud888'])assert.throws(()=>validMessage(bad))
 for(const bad of [{mask:1,rev:0,until:now()+90},{mask:0,until:1,rev:2},{rev:-1,mask:0,until:0},
  {mask:1,rev:2,until:now()+30,x:1}])assert.throws(()=>checkedGrant(bad))
})
test('revoked or cancelled incoming mail cannot be acknowledged from an old screen',async t=>{
 const {pair,me,log}=await setup(t)
 const {s,c,access}=await pair(),g=await access()
 await me.submit(me.prepare(s.src,'text','one'))
 const [first]=(await c.load(g)).inbox
 await me.cancel(s.src,first.id)
 await reject(c.acknowledge(g,first),'stale')
 await me.submit(me.prepare(s.src,'text','two'))
 const [second]=(await c.load(g)).inbox
 await me.cut(s.src)
 await reject(c.acknowledge(g,second),'stale')
 assert.equal(log.includes('read'),false)
})
test('delayed text cannot spend a replacement grant with the same expiration',async t=>{
 const {w,pair,unlock,before,me,log}=await setup(t)
 const {s,pin,c,access}=await pair()
 const g=await access(),other=await mailbox(await unlock(),pin,yes)
 let captured,next
 before('contact.text',async q=>{
  captured=q
  const cutoff=await other.change(g,0)
  next=await other.change(cutoff,900)
 })
 await reject(c.send(g,'old window'),'refusedSend')
 assert.equal(next.rev,g.rev+2)
 assert.equal(next.until,g.until)
 assert.equal(captured.p.rev,g.rev)
 assert.equal(captured.p.until,g.until)
 assert.equal(captured.p.relay,w.pins.summit.key)
 assert.equal((await me.inbox(s.src)).length,0)
 assert.equal(w.nodes.summit.one('SELECT COUNT(*) n FROM mail').n,0)
 for(const patch of [{},{rev:next.rev},{until:next.until+1},{relay:w.pins.link.key},{target:id()}]){
  const bad={...captured,p:{...captured.p,...patch}}
  await assert.rejects(w.nodes.summit.command(bad))
 }
 const fresh=await other.send(next,'explicit new submission')
 assert.equal(fresh.value.state,'delivered')
 assert.deepEqual((await me.inbox(s.src)).map(m=>m.value),['explicit new submission'])
 assert.equal(log.filter(k=>k==='send').length,0)
})
test('a scoped text declaration is not reusable, interchangeable or a service endpoint',async t=>{
 const {w,pair,before}=await setup(t)
 const {c,access}=await pair()
 const g=await access()
 let one,two
 before('contact.text',q=>{one=q})
 await c.send(g,'first')
 before('contact.text',q=>{two=q})
 await c.send(g,'second')
 const home=w.nodes.summit
 await assert.rejects(home.command(one),{status:409})
 await assert.rejects(home.command({...one,message:two.message}),{status:403})
 await assert.rejects(home.command({...two,other:1}))
 const x={...two.message,p:{...two.message.p,type:'request'}}
 await assert.rejects(home.command({...two,message:x}))
 assert.equal(home.one('SELECT count(*) n FROM mail').n,2)
 assert.equal(w.providers.length,0)
})
