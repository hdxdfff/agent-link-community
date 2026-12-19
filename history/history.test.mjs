import test from 'node:test'
import assert from 'node:assert/strict'
import {world} from '../joint/fixture.mjs'
import {history} from './sdk.mjs'
import {identity,client} from '../mesh/sdk.mjs'
import {id,now,stamp} from '../mesh/wire.mjs'
import worker from '../messenger/worker.mjs'

const status=(n)=>({status:n})
function pause(){
 let resolve
 const signal=new Promise(r=>{resolve=r})
 return {signal,release:()=>resolve()}
}
async function fixture(t,options={}){
 const w=world(t,options),[a,b]=w.mailbox,[src,dst]=w.addresses
 await a.allow(dst,['text'],1)
 if(!options.oneWay)await b.allow(src,['text'],options.peerHours||1)
 const transport=(url,init)=>w.transport(url,{...init,headers:{...init.headers,'content-length':String(Buffer.byteLength(init.body))}})
 const one=(i=0,fn=transport)=>history(w.agents[i],w.addresses[1-i],w.pins,fn)
 const h=one(),other=one(1)
 const start=async(target=h)=>target.set(await target.status(),true)
 async function send(text,side=0,ack=true){
  const target=w.addresses[1-side],sender=w.addresses[side]
  const mail=w.mailbox[side],peer=w.mailbox[1-side]
  const q=mail.prepare(target,'text',text)
  assert.equal((await mail.submit(q)).data.state,'delivered')
  if(ack)await peer.read(sender,q.p.id)
  return q
 }
 const setting=async()=>h.status()
 const page=async(before=0)=>h.page(await setting(),before)
 return {...w,a,b,src,dst,h,other,one,startHistory:start,send,setting,page,request:transport}
}
test('disabled by default, no retrospective import, displayed texts survive both relay restarts',async t=>{
 const w=await fixture(t)
 const off=await w.setting()
 assert.equal(off.enabled,0)
 await w.send('before consent')
 assert.equal(w.nodes.cedar.one('SELECT count(*) n FROM hist_refs').n,0)
 await assert.rejects(w.h.page(off),status(403))
 const on=await w.startHistory()
 assert.deepEqual(await w.setting(),on)
 assert.equal((await w.page()).items.length,0)
 await w.send('note from cedar 🍀')
 await w.send('/ask do not infer on a re-read',1)
 w.start()
 const session=await w.one().status()
 assert.deepEqual(session,on)
 const result=await w.one().page(session)
 assert.deepEqual(result.items.map(x=>[x.mine,x.value]),[[false,'/ask do not infer on a re-read'],[true,'note from cedar 🍀']])
 assert(result.items.every(x=>x.archived&&x.acked&&x.used&&Object.isFrozen(x)))
 assert.equal((await w.other.status()).enabled,0)
 assert.equal(w.nodes.pine.one('SELECT count(*) n FROM hist_refs').n,0)
 assert.equal(w.providers.length,0)
 assert.equal(w.nodes.cedar.one('SELECT count(*) n FROM agent_replies').n,0)
 const traffic=JSON.stringify(w.sent)
 for(const x of ['before consent','note from cedar','do not infer',...w.agents.flatMap(a=>[a.box,a.signing.secret])])assert(!traffic.includes(x))
 for(const table of ['hist_sessions','hist_refs','mail','cmds']){
  const stored=JSON.stringify(w.nodes.cedar.db('SELECT * FROM '+table))
  assert(!stored.includes('note from cedar')&&!stored.includes('do not infer'))
 }
})
test('reading history never consumes a waiting message or marks a cancelled packet as read',async t=>{
 const w=await fixture(t)
 await w.startHistory()
 const pending=await w.send('still waiting',1,false)
 const cancelled=await w.send('discarded',0,false)
 await w.a.cancel(w.dst,cancelled.p.id)
 assert.equal((await w.page()).items.length,0)
 assert.equal((await w.b.status(w.src,pending.p.id)).data.state,'delivered')
 assert.equal((await w.a.inbox(w.dst))[0].value,'still waiting')
 await w.a.read(w.dst,pending.p.id)
 assert.deepEqual((await w.page()).items.map(m=>m.id),[pending.p.id])
 assert.equal((await w.a.status(w.dst,cancelled.p.id)).data.state,'cancelled')
})
test('the peer must already allow text, and a new peer grant cannot revive this history',async t=>{
 const w=await fixture(t,{oneWay:true})
 await assert.rejects(w.startHistory(),status(403))
 await w.b.allow(w.src,['text'])
 const s=await w.startHistory()
 await w.send('first scope')
 await w.b.cut(w.src)
 await w.b.allow(w.src,['text'])
 await assert.rejects(w.h.page(s),status(403))
 assert.equal(w.nodes.cedar.one('SELECT count(*) n FROM hist_refs').n,0)
 const fresh=await w.startHistory()
 assert.notEqual(s.marker,fresh.marker)
 assert.equal((await w.page()).items.length,0)
})
test('a local cut or regrant revokes the former page and purges pointers atomically',async t=>{
 const w=await fixture(t)
 const s=await w.startHistory()
 await w.send('first')
 await w.a.cut(w.dst)
 assert.equal(w.nodes.cedar.one('SELECT count(*) n FROM hist_refs').n,0)
 await assert.rejects(w.h.page(s),status(403))
 await assert.rejects(w.setting(),status(403))
 await w.a.allow(w.dst,['text'])
 await assert.rejects(w.h.page(s),status(403))
 assert.equal((await w.setting()).enabled,0)
 await w.startHistory()
 await w.send('second')
 await w.a.allow(w.dst,['text'])
 assert.equal(w.nodes.cedar.one('SELECT count(*) n FROM hist_refs').n,0)
})
test('independent opt-outs, same-second toggle and old-device requests cannot re-enable access',async t=>{
 const w=await fixture(t)
 const old=await w.h.status()
 const s=await w.startHistory()
 await w.startHistory(w.other)
 await w.send('one')
 const off=await w.h.set(s,false)
 assert.equal(off.enabled,0)
 assert.notEqual(s.marker,off.marker)
 assert.deepEqual(await w.setting(),off)
 await assert.rejects(w.h.page(s),status(409))
 await assert.rejects(w.h.set(old,true),status(409))
 await w.startHistory()
 await w.send('two',1)
 assert.deepEqual((await w.page()).items.map(x=>x.value),['two'])
 assert.deepEqual((await w.other.page(await w.other.status())).items.map(x=>x.value),['two','one'])
})
test('cursor is stable across new arrivals and neither duplicates nor skips older records',async t=>{
 const w=await fixture(t)
 await w.startHistory()
 for(let i=0;i<17;i++)await w.send('n'+i,i%2)
 const a=await w.page()
 assert.equal(a.items.length,8)
 await w.send('fresh')
 const b=await w.page(a.next)
 const c=await w.page(b.next)
 assert.equal(b.items.length,8)
 assert.equal(c.items.length,1)
 assert.equal(c.next,0)
 assert.deepEqual([...a.items,...b.items,...c.items].map(x=>x.value),Array.from({length:17},(_,i)=>'n'+(16-i)))
 await assert.rejects(w.page(-1))
})
test('signed history consent and the remote probe both reject replay and stale timestamps',async t=>{
 const w=await fixture(t)
 await w.startHistory()
 const q=w.sent.find(r=>r.p?.kind==='history.set')
 const probe=w.sent.find(r=>r.q?.p?.kind==='history.probe')
 await assert.rejects(w.nodes.cedar.command(q),status(409))
 assert.throws(()=>w.nodes.pine.hop(probe),status(409))
 w.advance(210)
 await assert.rejects(w.nodes.cedar.command(q),status(403))
 assert.throws(()=>w.nodes.pine.hop(probe),status(403))
})
test('no recovery after earliest expiry, without waiting for an alarm',async t=>{
 const w=await fixture(t,{peerHours:0.05})
 const s=await w.startHistory()
 assert.equal(s.through,now()+180)
 await w.send('ttl')
 w.advance(179)
 assert.equal((await w.page()).items.length,1)
 w.advance(1)
 await assert.rejects(w.h.page(s),status(403))
 assert.equal((await w.setting()).enabled,0)
 await w.nodes.cedar.alarm()
 assert.equal(w.nodes.cedar.one('SELECT count(*) n FROM hist_refs').n,0)
 assert.equal(w.nodes.cedar.one('SELECT count(*) n FROM hist_sessions').n,0)
})
test('missing network fails closed for reads but never blocks a local opt-out',async t=>{
 let offline=false
 const w=await fixture(t,{intercept:(m,exec)=>offline&&m.q?.p?.kind==='history.probe'?new Response('',{status:503}):exec()})
 const s=await w.startHistory()
 await w.send('lost connectivity')
 offline=true
 await assert.rejects(w.h.page(s),status(503))
 offline=false
 assert.equal((await w.page()).items[0].value,'lost connectivity')
 offline=true
 assert.equal((await w.h.set(s,false)).enabled,0)
 assert.equal(w.nodes.cedar.one('SELECT count(*) n FROM hist_refs').n,0)
})
test('a local opt-out in the middle of a bilateral page check prevents disclosure',async t=>{
 let armed=false
 const started=pause(),release=pause()
 const w=await fixture(t,{intercept:async(m,exec)=>{
  const result=await exec()
  if(armed&&m.q?.p?.kind==='history.probe'){started.release();await release.signal}
  return result
 }})
 const s=await w.startHistory()
 await w.send('pending release')
 armed=true
 const page=w.h.page(s)
 await started.signal
 await w.h.set(s,false)
 release.release()
 await assert.rejects(page,status(409))
})
test('concurrent activation from two tabs admits one transition',async t=>{
 const w=await fixture(t),s=await w.setting()
 const results=await Promise.allSettled([w.h.set(s,true),w.h.set(s,true)])
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
 assert.equal(results.find(x=>x.status==='rejected').reason.status,409)
})
test('even an authorized third account with the session marker cannot read the other user',async t=>{
 const w=await fixture(t),s=await w.startHistory()
 await w.send('private')
 const outsider=identity('cedar')
 await client(outsider,w.request,w.pins).allow(w.dst,['text'],1)
 await w.b.allow(outsider.address,['text'],1)
 const third=history(outsider,w.dst,w.pins,w.request)
 await assert.rejects(third.page(s),status(409))
 await assert.rejects(third.set(s,false),status(409))
 const fake=stamp(outsider.signing,'history.page',{src:w.src,dst:w.dst,id:id(),at:now(),rev:s.rev,marker:s.marker,before:0})
 await assert.rejects(w.nodes.cedar.command(fake),status(403))
 assert.equal((await w.page()).items[0].value,'private')
})
test('a valid actor key alone cannot decrypt a different device secret, and pins must match',async t=>{
 const w=await fixture(t),s=await w.startHistory(),wrong=identity('cedar')
 await w.send('🔑',1)
 await assert.rejects(history({...w.agents[0],box:wrong.box},w.dst,w.pins,w.request).page(s),status(403))
 assert.throws(()=>history({...w.agents[0],homeKey:wrong.signing.key},w.dst,w.pins,w.request))
})
test('a decryption failure, false ACK or foreign home receipt signed over by a local server stays invalid',async t=>{
 const w=await fixture(t),s=await w.startHistory()
 await w.send('this belongs here')
 await w.send('and this too',1)
 const change=fn=>w.one(0,async(url,init)=>{
  const res=await w.request(url,init),p=(await res.json()).p
  const body=JSON.parse(p.body)
  fn(body)
  return Response.json(stamp(w.nodes.cedar.key,'proof',{at:now(),for:p.for,body:JSON.stringify(body)}))
 })
 for(const fn of [
  d=>{d.items[0].packet.p.body=d.items[1].packet.p.body},
  d=>{d.items[0].ack=d.items[1].ack},
  d=>{d.probe.receipt.p.body=JSON.stringify({rev:111,until:s.until})},
  d=>{d.probe.q.p.from='pine'},
  d=>{d.activation.p.enabled=0},
  d=>{d.next=1},
  d=>{d.items[1]=d.items[0]},
  d=>{d.items[0].n=Number.MAX_SAFE_INTEGER},
  d=>{d.until=s.until+1},
  d=>{d.items[0].execute='never'},
  d=>{d.items[0].packet.p.kind='request'}
 ])await assert.rejects(change(fn).page(s))
 assert.equal(w.providers.length,0)
})
test('a signed reply for a different challenge, and a local reply for a different request, are both rejected',async t=>{
 let remote,stale=false
 const w=await fixture(t,{intercept:async(m,exec)=>{
  const r=await exec()
  if(m.q?.p?.kind==='history.probe'){
   if(stale)return Response.json(remote)
   remote=await r.clone().json()
  }
  return r
 }})
 const s=await w.startHistory()
 await w.send('fresh')
 const normal=await w.h.page(s)
 assert.equal(normal.items.length,1)
 let archived
 const wrong=w.one(0,async(url,init)=>{
  if(archived)return Response.json(archived)
  const r=await w.request(url,init)
  archived=await r.clone().json()
  return r
 })
 await wrong.page(s)
 await assert.rejects(wrong.page(s),status(403))
 stale=true
 await assert.rejects(w.h.page(s),status(403))
})
test('a peer changing grants while an activation waits cannot be used to read old packets',async t=>{
 const gate=pause(),release=pause()
 let twice=false
 const w=await fixture(t,{intercept:async(m,exec)=>{
  const r=await exec()
  if(!twice&&m.q?.p?.kind==='history.probe'){
   twice=true;gate.release();await release.signal
  }
  return r
 }})
 const pending=w.startHistory()
 await gate.signal
 await w.a.cut(w.dst)
 await w.a.allow(w.dst,['text'],1)
 release.release()
 await assert.rejects(pending,status(403))
 assert.equal((await w.setting()).enabled,0)
})
test('recipient can never load prior unread mail merely by enabling history and then reading it',async t=>{
 const w=await fixture(t)
 const old=await w.send('pre-existing',1,false)
 await w.startHistory()
 await w.a.read(w.dst,old.p.id)
 assert.equal((await w.page()).items.length,0)
})
test('maximum sized text pages, inert markup, cancellation and no automatic inference',async t=>{
 const w=await fixture(t)
 await w.startHistory()
 const text='/ask <script>doNothing()</script> \u202E'+'字'.repeat(1100)
 for(let i=0;i<8;i++)await w.send(text+i,i%2)
 const result=await w.page()
 assert.equal(result.items.length,8)
 assert(result.items.every(x=>x.value.startsWith(text)&&x.archived&&x.used))
 assert.equal(w.providers.length,0)
 assert.equal(w.nodes.cedar.one('SELECT count(*) n FROM cl_jobs').n,0)
})
test('text-only filter excludes requests even when both peers have broader permissions',async t=>{
 const w=await fixture(t)
 await w.a.allow(w.dst,['text','request'],1)
 await w.b.allow(w.src,['text','request'],1)
 await w.startHistory()
 const q=w.a.prepare(w.dst,'request',{type:'example'})
 await w.a.submit(q)
 await w.b.read(w.src,q.p.id)
 assert.equal((await w.page()).items.length,0)
 assert.equal(w.providers.length,0)
})
test('alarms delete old ciphertext references even when a longer contact grant remains valid',async t=>{
 const w=await fixture(t)
 await w.a.allow(w.dst,['text'],48);await w.b.allow(w.src,['text'],48)
 const s=await w.startHistory()
 assert.equal(s.through,now()+86400)
 await w.send('temporary')
 w.advance(86401)
 await w.nodes.cedar.alarm()
 assert.equal(w.nodes.cedar.one('SELECT count(*) n FROM hist_refs').n,0)
 assert.equal(w.nodes.cedar.one('SELECT count(*) n FROM mail').n,0)
 assert.equal((await w.setting()).enabled,0)
})
test('public capabilities expose explicit defaults and contain no user data',async()=>{
 const req=new Request('https://cedar.trial.workers.dev/.well-known/agent-link.json')
 const profile=await (await worker.fetch(req,{SELF:'cedar',PEERS:{}})).json()
 assert.deepEqual(profile.history,{version:'4.4',pageSize:8,defaultOn:false,readOnly:true,maxSeconds:86400})
})
test('verified invalidation closes restored views without waiting for a new page; no service or message is sent',async t=>{
 const w=await fixture(t)
 const notices=[]
 w.nodes.cedar.signal=(dst,type)=>notices.push([dst,type])
 const stale=await w.setting()
 const s=await w.startHistory()
 await w.send('read only',1)
 assert.equal((await w.page()).items.length,1)
 const count=w.nodes.cedar.one('SELECT COUNT(*) n FROM mail').n
 await w.b.cut(w.src)
 const packet=w.sent.find(m=>m.q?.p?.kind==='history.stop')
 assert.ok(packet)
 assert.ok(!JSON.stringify(packet).includes('read only'))
 assert.equal(w.nodes.cedar.one('SELECT COUNT(*) n FROM mail').n,count)
 assert.equal(w.nodes.cedar.one('SELECT COUNT(*) n FROM hist_refs').n,0)
 assert.ok(notices.some(([src,str])=>src===w.src&&str==='forget:'+s.marker))
 assert.equal((await w.setting()).enabled,0)
 assert.equal(w.providers.length,0)
 await w.b.allow(w.src,['text'])
 await assert.rejects(w.h.set(stale,true),status(409))
 await assert.rejects(w.h.page(s),status(403))
 const next=await w.startHistory()
 assert.notEqual(s.marker,next.marker)
 assert.throws(()=>w.nodes.cedar.hop(packet),status(409))
 assert.equal((await w.setting()).marker,next.marker)
})
test('a forged stop and delayed stop cannot affect the current epoch, while a lost stop fails closed on read',async t=>{
 let held
 const w=await fixture(t,{intercept:async(packet,exec)=>{
  if(packet.q?.p?.kind==='history.stop'){held=packet;throw Error('offline')}
  return exec()
 }})
 const s=await w.startHistory()
 await w.send('must vanish')
 await w.b.cut(w.src)
 assert.ok(held)
 const fake=structuredClone(held)
 fake.q.p.rev+=1
 assert.throws(()=>w.nodes.cedar.hop(fake),status(403))
 assert.equal((await w.setting()).marker,s.marker)
 await assert.rejects(w.h.page(s),status(403))
 assert.equal((await w.setting()).enabled,0)
 await w.b.allow(w.src,['text'])
 const fresh=await w.startHistory()
 w.nodes.cedar.hop(held)
 assert.equal((await w.setting()).marker,fresh.marker)
 assert.deepEqual((await w.page()).items,[])
})
test('peer revoke during an in-flight positive permission proof aborts activation',async t=>{
 const gate=pause(),release=pause()
 const w=await fixture(t,{intercept:async(packet,exec)=>{
  const r=await exec()
  if(packet.q?.p?.kind==='history.probe'){gate.release();await release.signal}
  return r
 }})
 const pending=w.startHistory()
 await gate.signal
 await w.b.cut(w.src)
 release.release()
 await assert.rejects(pending,status(403))
 assert.equal((await w.setting()).enabled,0)
})
test('settings, watches and revision-scoped invalidations are isolated by peer',async t=>{
 const w=await fixture(t)
 const first=await w.startHistory()
 const carol=identity('pine'),clientC=client(carol,w.request,w.pins)
 await clientC.allow(w.src,['text'],1)
 await w.a.allow(carol.address,['text'],1)
 const h=history(w.agents[0],carol.address,w.pins,w.request)
 const second=await h.set(await h.status(),true)
 await w.b.allow(w.src,['text'])
 await assert.rejects(w.h.page(first),status(403))
 assert.equal((await h.status()).marker,second.marker)
 assert.deepEqual((await h.page(second)).items,[])
 w.advance(3700)
 await w.nodes.pine.alarm()
 assert.equal(w.nodes.pine.one('SELECT COUNT(*) n FROM hist_watch').n,0)
})
test('portable receipts authenticate both endpoints, both homes and both reads long after expiration',async t=>{
 const w=await fixture(t)
 const {audit}=await import('./evidence.mjs')
 const capture={}
 const api=w.one(0,async(url,init)=>{
  const req=JSON.parse(init.body)
  const response=await w.request(url,init)
  if(req.p.kind==='history.set')capture.grant=await response.clone().json()
  if(req.p.kind==='history.page'){
   capture.request=req
   capture.response=await response.clone().json()
  }
  return response
 })
 const scope=await w.startHistory(api)
 await w.send('kept on endpoints')
 await w.send('another secret text',1)
 await api.page(scope)
 w.advance(86400*3)
 const result=audit(capture,w.pins)
 assert.equal(result.verifiedSignatures,12)
 assert.deepEqual(result.records.map(x=>x.side),['received','sent'])
 assert.ok(!JSON.stringify(capture).includes('kept on endpoints'))
 assert.ok(!JSON.stringify(result).includes('secret text'))
 for(const key of ['grant','request','response']){
  const fake=structuredClone(capture);fake[key].sig=capture[key==='request'?'response':'request'].sig
  assert.throws(()=>audit(fake,w.pins))
 }
 const clone=structuredClone(w.pins);clone.pine.key=clone.cedar.key
 assert.throws(()=>audit(capture,clone))
 for(const mutate of [
  d=>{d.activation.p.rev++},
  d=>{d.items[0].ack=d.items[1].ack},
  d=>{d.items[0].n=d.items[1].n},
  d=>{d.probe=JSON.parse(capture.grant.p.body).probe},
  d=>{d.until++}
 ]){
  const fake=structuredClone(capture)
  const {at,for:related}=fake.response.p
  const data=JSON.parse(fake.response.p.body)
  mutate(data)
  fake.response=stamp(w.nodes.cedar.key,'proof',{at,for:related,body:JSON.stringify(data)})
  assert.throws(()=>audit(fake,w.pins))
 }
})
test('book distinguishes a peer-side stop from my own opt-out without changing an active grant',async t=>{
 const w=await fixture(t)
 assert.equal((await w.setting()).stopped,false)
 const s=await w.startHistory()
 const off=await w.h.set(s,false)
 assert.equal(off.stopped,false)
 await w.h.set(off,true)
 await w.b.cut(w.src)
 const ended=await w.setting()
 assert.equal(ended.stopped,true)
 assert.equal(ended.enabled,0)
 await w.b.allow(w.src,['text'],1)
 const restarted=await w.h.set(ended,true)
 assert.equal(restarted.stopped,false)
 assert.equal((await w.setting()).stopped,false)
 await w.send('one more')
 assert.deepEqual((await w.page()).items.map(m=>m.value),['one more'])
})
