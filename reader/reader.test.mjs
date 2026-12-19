import test from 'node:test'
import assert from 'node:assert/strict'
import {world} from '../joint/fixture.mjs'
import {history} from '../history/sdk.mjs'
import {remoteControl,temporaryScreen} from './sdk.mjs'
import {identity} from '../mesh/sdk.mjs'
import {now,stamp,keypair,id,ref,hash} from '../mesh/wire.mjs'
import {profile,display,input,code} from './schema.mjs'
import worker from '../messenger/worker.mjs'

const status=n=>({status:n})
async function fixture(t,options={}){
 const w=world(t,options),[a,b]=w.mailbox,[me,peer]=w.agents
 const [src,dst]=w.addresses,captured=[]
 const transport=async(url,init)=>{
  const resp=await w.transport(url,{...init,headers:{...init.headers,'content-length':String(Buffer.byteLength(init.body))}})
  if(url.endsWith('/v1/reader'))captured.push({input:JSON.parse(init.body),status:resp.status,out:await resp.clone().json()})
  return resp
 }
 const post=packet=>transport(w.pins.cedar.url+'/v1/reader',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(packet)})
 const issue=async(kind,extra,who=me)=>post({q:stamp(who.signing,kind,{src:who.address,dst,id:id(),at:now(),...extra})})
 const create=()=>temporaryScreen('cedar',w.pins,transport)
 const owner=remoteControl(me,dst,w.pins,transport),archive=history(me,dst,w.pins,transport)
 const packet=(kind,index=0)=>captured.filter(r=>r.input.q.p.kind==='reader.'+kind)[index]
 const send=async(text,side=0,ack=true)=>{
  const q=w.mailbox[side].prepare(w.addresses[1-side],'text',text)
  await w.mailbox[side].submit(q)
  if(ack)await w.mailbox[1-side].read(w.addresses[side],q.p.id)
  return q.p.id
 }
 await a.allow(dst,['text'],1);await b.allow(src,['text'],1)
 const s=await archive.set(await archive.status(),true)
 const pair=async(items,duration=600)=>{
  const d=await create()
  const review=await owner.lookup(s,d.code)
  const access=await owner.share(review,items,duration)
  const found=await d.wait()
  assert.equal(found.match,access.match)
  return {d,access,found}
 }
 return {...w,src,dst,me,peer,s,a,b,captured,owner,archive,create,send,pair,post,issue,packet,transport}
}
test('one explicit selection opens after both relays restart and owner exits',async t=>{
 const w=await fixture(t),d=await w.create()
 assert.equal(await d.wait(),null)
 const mine=await w.send('Alpha · 合成已读')
 const omitted=await w.send('Omit this',1)
 const theirs=await w.send('/ask <script> do nothing',1)
 await w.send('pending',1,false)
 const view=await w.owner.lookup(w.s,display(d.code).toLowerCase())
 assert.deepEqual(view.items.map(i=>i.id),[theirs,omitted,mine])
 const consent=await w.owner.share(view,[mine,theirs])
 assert.equal(consent.count,2)
 assert.equal(consent.until,now()+900)
 await w.send('Future',1)
 const [screen]=await w.owner.list(w.s)
 assert.equal(screen.opened,0)
 w.start()
 const check=await d.wait()
 assert.equal(check.match,consent.match)
 await assert.rejects(d.view('no match'),status(403))
 await assert.rejects(d.renew(),status(403))
 const page=await d.view(consent.match)
 assert.equal(page.until,now()+20)
 assert.deepEqual(page.items.map(m=>[m.mine,m.value]),[[false,'/ask <script> do nothing'],[true,'Alpha · 合成已读']])
 assert.ok(page.items.every(i=>i.readOnly))
 assert.equal((await w.a.inbox(w.dst)).length,1)
 assert.equal((await w.owner.list(w.s))[0].opened,1)
 w.advance(10)
 assert.equal(await d.renew(),now()+20)
 const s=JSON.stringify(w.sent)+JSON.stringify(w.captured)+JSON.stringify(w.nodes.cedar.db('SELECT * FROM screens45'))
 for(const secret of ['Alpha ·','Omit this','do nothing','Future',w.me.box,w.me.signing.secret])assert.ok(!s.includes(secret))
 assert.equal(w.providers.length,0)
 assert.equal(await d.close(),true)
 assert.equal((await w.owner.list(w.s)).length,0)
 assert.equal(await w.owner.close(consent),true)
 await assert.rejects(d.renew(),status(410))
})
test('owner can cut one viewer while the second and 4.4 page stay live',async t=>{
 const w=await fixture(t),mid=await w.send('two')
 const [one,two]=await Promise.all([w.pair([mid]),w.pair([mid])])
 await Promise.all([one.d.view(one.found.match),two.d.view(two.found.match)])
 assert.equal((await w.owner.list(w.s)).length,2)
 await w.owner.close(one.access)
 await assert.rejects(one.d.renew(),status(410))
 await assert.rejects(one.d.view(one.found.match),status(410))
 assert.ok(await two.d.renew()>now())
 assert.equal((await w.archive.page(w.s)).items.length,1)
 assert.equal((await w.owner.list(w.s)).length,1)
})
for(const event of ['local cut','peer cut','history off','peer reauthorizes']){
 test(event+' removes the encrypted batch and prevents reactivation',async t=>{
  const w=await fixture(t),mid=await w.send('selected')
  const {d,access}=await w.pair([mid])
  await d.view(access.match)
  if(event==='local cut')await w.a.cut(w.dst)
  else if(event==='peer cut')await w.b.cut(w.src)
  else if(event==='history off')await w.archive.set(w.s,false)
  else await w.b.allow(w.src,['text'],1)
  assert.equal(w.nodes.cedar.one('SELECT COUNT(*) n FROM screens45').n,0)
  w.start()
  await assert.rejects(d.view(access.match),status(410))
  await assert.rejects(d.renew(),status(410))
  assert.equal((await w.post(w.packet('give').input)).status,409)
  if(event==='history off'){
   await w.archive.set(await w.archive.status(),true)
   await assert.rejects(d.wait(),status(410))
  }
 })
}
test('stale or stopped code is unavailable, including after replay and alarm',async t=>{
 const w=await fixture(t)
 const d=await w.create()
 await d.close()
 assert.equal((await w.post(w.packet('offer').input)).status,409)
 await assert.rejects(w.owner.lookup(w.s,d.code),status(410))
 const other=await w.create()
 w.advance(180)
 await assert.rejects(other.wait(),status(410))
 await w.nodes.cedar.alarm()
 assert.equal(w.nodes.cedar.one('SELECT count(*) n FROM screens45').n,0)
})
test('expiry is enforced on both sides and a disconnected screen cannot extend it',async t=>{
 const w=await fixture(t),mid=await w.send('approved')
 const {d,access}=await w.pair([mid],14)
 const page=await d.view(access.match)
 assert.equal(page.until,now()+14)
 w.advance(13);assert.equal(await d.renew(),now()+1)
 w.advance(1);await assert.rejects(d.renew(),status(410))
 assert.deepEqual(await w.owner.list(w.s),[])
 assert.equal(w.nodes.cedar.one('SELECT COUNT(*) n FROM screens45').n,0)
})
test('only a verified review object can be used once, and only for reviewed messages',async t=>{
 const w=await fixture(t),d=await w.create()
 const mid=await w.send('reviewed')
 const r=await w.owner.lookup(w.s,d.code)
 const next=await w.send('pending',1,false)
 await assert.rejects(w.owner.share({...r},[mid]),status(409))
 await assert.rejects(w.owner.share(r,[mid,mid]),status(400))
 await assert.rejects(w.owner.share(r,[next]),status(403))
 await assert.rejects(w.owner.share(r,[]),status(400))
 await assert.rejects(w.owner.share(r,[mid],901),status(400))
 assert.throws(()=>{r.items[0].value='changed'},TypeError)
 await w.owner.share(r,[mid])
 await assert.rejects(w.owner.share(r,[mid]),status(409))
 await assert.rejects(w.owner.lookup(w.s,d.code),status(410))
})
test('same offer racing on two profiles commits only one immutable selection',async t=>{
 const w=await fixture(t),d=await w.create()
 const m=await w.send('mine'),n=await w.send('theirs',1)
 const ra=await w.owner.lookup(w.s,d.code),rb=await w.owner.lookup(w.s,d.code)
 const attempts=await Promise.allSettled([w.owner.share(ra,[m]),w.owner.share(rb,[n])])
 assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1)
 assert.equal(attempts.find(x=>x.status==='rejected').reason.status,409)
 const {match}=await d.wait()
 assert.equal((await d.view(match)).items.length,1)
})
test('three simultaneous grants per identity, even when approvals overlap',async t=>{
 const w=await fixture(t),m=await w.send('bounded')
 const settled=await Promise.allSettled(Array.from({length:4},()=>w.pair([m])))
 assert.equal(settled.filter(x=>x.status==='fulfilled').length,profile.maxScreens)
 assert.equal(settled.find(x=>x.status==='rejected').reason.status,429)
 assert.equal((await w.owner.list(w.s)).length,3)
})
test('oversized, malformed or stale codes cannot select a different screen',()=>{
 assert.equal(input(display(code('a'.repeat(64))).toLowerCase()),code('a'.repeat(64)))
 for(const sample of ['','a'.repeat(100),'王'.repeat(16),{},'a'.repeat(15)+'!','//invalid','U'.repeat(16)])assert.throws(()=>input(sample))
})
test('an unrelated key cannot read, subscribe or stop even with every public identifier',async t=>{
 const w=await fixture(t),m=await w.send('owner only')
 const {access}=await w.pair([m])
 const signer=keypair(),fields={home:'cedar',id:id(),at:now(),offer:access.offer}
 for(const action of ['view','wait','stop','renew']){
  const data={...fields,id:id(),...(['view','renew'].includes(action)?{grant:access.binding}:{})}
  const q=stamp(signer,'reader.'+action,data)
  assert.equal((await w.post({q})).status,action==='stop'?403:410)
 }
 const b=identity('cedar')
 assert.equal((await w.issue('reader.close',{offer:access.offer,grant:access.binding},b)).status,403)
 assert.equal((await w.issue('reader.list',{rev:w.s.rev,marker:w.s.marker},b)).status,403)
 const challenge=id(),q=stamp(signer,'reader.subscribe',{at:now(),challenge,offer:access.offer})
 assert.throws(()=>w.nodes.cedar.screens.subscribe(q,challenge),status(410))
 assert.equal((await w.owner.list(w.s)).length,1)
})
test('reader commands cannot enter the chat or the service queue',async t=>{
 const w=await fixture(t),mid=await w.send('/ask tool',1)
 const {d,access}=await w.pair([mid])
 await d.view(access.match)
 const {q}=w.packet('view').input
 await assert.rejects(w.nodes.cedar.command(q))
 assert.throws(()=>w.nodes.cedar.book(q))
 const msg=w.packet('view').input
 assert.equal((await w.post(msg)).status,409)
 const other={...q,p:{...q.p,kind:'reader.renew',id:id()}}
 assert.equal((await w.post({q:other})).status,403)
 assert.equal((await w.post({...msg,extra:'secret'})).status,400)
 assert.equal(w.providers.length,0)
})
test('expired, replayed and wrong-device websocket challenges are rejected',async t=>{
 const w=await fixture(t),d=await w.create()
 const node=w.nodes.cedar,challenge=id()
 const q=await d.subscribe(stamp(node.key,'challenge',{challenge,at:now()}))
 assert.ok(node.screens.subscribe(q,challenge).src.startsWith('reader:'))
 assert.throws(()=>node.screens.subscribe(q,id()),status(403))
 await assert.rejects(d.subscribe(stamp(keypair(),'challenge',{challenge,at:now()})),status(403))
 w.advance(62)
 assert.throws(()=>node.screens.subscribe(q,challenge),status(403))
})
function gate(){
 let arrive,release
 const held=new Promise(r=>{arrive=r}),go=new Promise(r=>{release=r})
 let armed=false
 return {arm(){armed=true},held,release,
  intercept:async(msg,exec)=>{
   const r=await exec()
   if(armed&&msg.q?.p.kind==='reader.probe'){armed=false;arrive();await go}
   return r
  }
 }
}
for(const action of ['local','peer','owner','device','expired']){
 test('view refuses a previously signed remote proof when cut in flight by '+action,async t=>{
  const g=gate(),w=await fixture(t,g),mid=await w.send('late')
  const {d,access}=await w.pair([mid])
  g.arm()
  const pending=d.view(access.match)
  await g.held
  if(action==='local')await w.archive.set(w.s,false)
  if(action==='peer')await w.b.cut(w.src)
  if(action==='owner')await w.owner.close(access)
  if(action==='device')await d.close()
  if(action==='expired')w.advance(610)
  g.release()
  await assert.rejects(pending)
  assert.ok(w.packet('view').status>=400)
  assert.ok(!('p'in w.packet('view').out))
 })
}
test('a revoked offer cannot be committed after a delayed grant probe',async t=>{
 const g=gate(),w=await fixture(t,g),mid=await w.send('late')
 const d=await w.create(),r=await w.owner.lookup(w.s,d.code)
 g.arm()
 const pending=w.owner.share(r,[mid])
 await g.held;await d.close();g.release()
 await assert.rejects(pending,status(410))
 assert.deepEqual(await w.owner.list(w.s),[])
})
test('even when a peer notification is lost every open and renewal probes both homes again',async t=>{
 const w=await fixture(t,{intercept:(msg,exec)=>msg.q?.p.kind==='history.stop'?new Response('{}',{status:503}):exec()})
 const {d,access}=await w.pair([await w.send('never cache')])
 await d.view(access.match)
 await w.b.cut(w.src);await w.b.allow(w.src,['text'],1)
 assert.ok(w.nodes.cedar.screens.row(access.offer))
 await assert.rejects(d.renew(),status(403))
 await assert.rejects(d.view(access.match),status(403))
 for(const x of w.sent.filter(x=>x.q?.p.kind==='reader.probe')){
  assert.ok(!JSON.stringify(x).includes(access.offer))
  assert.ok(!JSON.stringify(x).includes(access.binding))
 }
})
test('server validates signed scope and eligibility even for a deliberately modified owner client',async t=>{
 const seen=[]
 const w=await fixture(t,{intercept:(msg,exec)=>{
  if(msg.q?.p.kind==='reader.give'){seen.push(msg);return new Response('{}',{status:503})}
  return exec()
 }})
 const old=await w.send('approved'),unread=await w.send('unread',1,false)
 const d=await w.create(),r=await w.owner.lookup(w.s,d.code)
 await assert.rejects(w.owner.share(r,[old]),status(503))
 const node=w.nodes.cedar
 const {q,body}=seen[0]
 for(const fields of [{targets:unread},{targets:id()},{targets:old+','+old},{targets:''},{other:q.p.other+1},{rev:2},{marker:id()},{until:now()+901},{at:now()-120},{digest:hash('mismatch')},{box:q.p.key},{type:'request'}]){
  const altered=stamp(w.me.signing,'reader.give',{...q.p,id:id(),...fields})
  await assert.rejects(node.screens.command({q:altered,body}))
 }
 await assert.rejects(node.screens.command({q,body:body+'A'}))
 assert.deepEqual(await w.owner.list(w.s),[])
})
test('an untrusted relay cannot replace a grant, probe, acknowledgement, encrypted packet or rewrapped body',async t=>{
 let alter
 const w=await fixture(t,{intercept:async(msg,exec)=>{
  const r=await exec()
  if(alter&&msg.q?.p.kind==='reader.view'){
   const d=JSON.parse((await r.json()).p.body)
   alter(d)
   return Response.json(w.nodes.cedar.reply(msg.q,d))
  }
  return r
 }})
 const {d,access}=await w.pair([await w.send('message')])
 for(const mutation of [
  x=>{x.grant.p.until++},x=>{x.until+=100},x=>{x.items[0].packet.p.body+='A'},
  x=>{x.items[0].ack.p.target=id()},x=>{x.items=[]},x=>{x.body+='a'},
  x=>{x.probe.receipt.p.at++},x=>{x.probe.q.p.rev++},
  x=>{x.probe.activation.p.dst=w.src},x=>{x.trigger='execute'}
 ]){
  alter=mutation
  await assert.rejects(d.view(access.match))
 }
 alter=null
 assert.equal((await d.view(access.match)).items[0].value,'message')
})
test('eight messages at the payload boundary are readable and one extra is not approved',async t=>{
 const w=await fixture(t),ids=[]
 const text='🚀'.repeat(790)
 for(let i=0;i<9;i++)ids.push(await w.send(i+text,i%2))
 const d=await w.create(),r=await w.owner.lookup(w.s,d.code)
 assert.equal(r.items.length,8)
 await assert.rejects(w.owner.share(r,ids))
 assert.equal((await w.pair(ids.slice(1))).found.count,8)
 const access=await w.owner.share(r,ids.slice(1))
 await d.wait()
 const page=await d.view(access.match)
 assert.equal(page.items[0].value,'8'+text)
 assert.ok(JSON.stringify(w.packet('view').out).length<210000)
})
test('edge requires same-origin JSON, bounded length, POST and the configured rate limiter',async()=>{
 let allowed=true,hits=0
 const env={LIMIT:{limit:async()=>({success:allowed})},MESH:{idFromName:()=>1,get:()=>({fetch:async()=>{hits++;return new Response('{}')}})}}
 const url='https://root.example/v1/reader'
 const ask=(headers={},method='POST')=>worker.fetch(new Request(url,{method,headers:{'content-type':'application/json','content-length':'2',...headers},body:method==='POST'?'{}':undefined}),env)
 assert.equal((await ask({origin:'https://other.example'})).status,403)
 assert.equal((await ask({'content-type':'text/plain'})).status,400)
 assert.equal((await ask({'content-length':'53000'})).status,400)
 assert.equal((await ask({},'GET')).status,400)
 allowed=false;assert.equal((await ask()).status,429)
 allowed=true;assert.equal((await ask({origin:'https://root.example'})).status,200)
 assert.equal(hits,1)
})
import {audit} from './evidence.mjs'
function capture(w,stop='close'){
 const packet=s=>w.packet(s)
 return {invitation:packet('offer').input.q,created:packet('offer').out,
  grant:packet('give').input.q,accepted:packet('give').out,
  view:packet('view').input.q,response:packet('view').out,
  stop:packet(stop).input.q,closed:packet(stop).out}
}
for(const role of ['owner','screen']){
 test('offline checks bind the invitation, verified selection, read scope and closure by '+role,async t=>{
  const w=await fixture(t),{d,access}=await w.pair([await w.send('one'),await w.send('two',1)])
  await d.view(access.match)
  if(role==='owner')await w.owner.close(access)
  else await d.close()
  const receipt=capture(w,role==='owner'?'close':'stop')
  w.advance(99999)
  const record=await audit(receipt,w.pins)
  assert.equal(record.verifiedSignatures,17)
  assert.equal(record.stoppedBy,role)
  assert.equal(record.independentOperatorConfirmed,false)
  assert.deepEqual(record.directions,['received','sent'])
  for(const part of Object.keys(receipt)){
   const altered=structuredClone(receipt)
   altered[part].p.at++
   await assert.rejects(audit(altered,w.pins))
  }
  const pins=structuredClone(w.pins)
  pins.pine.key=keypair().key
  await assert.rejects(audit(receipt,pins))
  assert.ok(!JSON.stringify(receipt).includes('"value"'))
 })
}
test('a closure for another screen of the same contact cannot complete this record',async t=>{
 const w=await fixture(t)
 const a=await w.send('one')
 const first=await w.pair([a])
 const second=await w.pair([a])
 await first.d.view(first.access.match)
 await w.owner.close(second.access)
 await assert.rejects(audit(capture(w),w.pins))
})
