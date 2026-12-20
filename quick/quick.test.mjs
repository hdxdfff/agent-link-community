import test from 'node:test'
import assert from 'node:assert/strict'
import {world} from './fixture.mjs'
import {verifyPublic} from './protocol.mjs'
test('two independent agents exchange both signed checks and cut both grants with restarts',async t=>{
 const w=world(t)
 const log=await w.run()
 const v=verifyPublic(w.state.bundle,w.profile)
 assert.equal(v.results,2)
 assert.equal(v.reads,4)
 assert.equal(v.closures,2)
 assert.equal(v.independentOperatorConfirmed,false)
 for(const n of Object.values(w.nodes)){
  assert.equal(n.one("SELECT COUNT(*) n FROM grants WHERE mask>0").n,0)
  assert.equal(n.one("SELECT COUNT(*) n FROM mail WHERE state='read'").n,4)
 }
 assert.equal(w.nodes.summit.one("SELECT phase FROM public_trials").phase,'complete')
 assert(log.length<=5)
})
import {keypair,now,stamp,id,ref} from '../mesh/wire.mjs'
import {identity} from '../mesh/agent.mjs'
import {signedRequest,offerDetails,verifyRequest} from './protocol.mjs'

test('accounts and operators must both sign and pin both relays',async t=>{
 const w=world(t)
 const packet=signedRequest(w.profile,w.me,w.owner,'join')
 const unbound=structuredClone(packet)
 unbound.binding=stamp(keypair(),'public.participant',{parent:ref(packet.q)})
 await assert.rejects(w.official().command(unbound),{status:403})
 const changed=structuredClone(packet)
 changed.q.p.server=keypair().key
 await assert.rejects(w.official().command(changed))
 assert.throws(()=>signedRequest(w.profile,w.me,w.owner,'inference'))
 assert.equal(w.nodes.summit.one('SELECT COUNT(*) AS n FROM public_trials').n,0)
 const receipt=await w.official().command(packet)
 assert.deepEqual(await w.official().command(packet),receipt)
 assert.equal(w.nodes.summit.one('SELECT COUNT(*) AS n FROM grants').n,0)
 const {ticket}=offerDetails(w.profile,{request:packet,receipt})
 const other=keypair()
 await assert.rejects(w.official().command(signedRequest(w.profile,w.me,other,'step',ticket)),{status:403})
 w.advance(46)
 await assert.rejects(w.official().command(packet),{status:408})
})
test('a signed service response cannot be reused on different participant, role or proof',async t=>{
 const w=world(t)
 await w.run()
 const doc=w.state.bundle
 for(const flip of [
  x=>x.enrollment.request.q.p.guest=x.enrollment.request.q.p.guest.slice(0,-1),
  x=>x.enrollment.receipt.p.at++,
  x=>x.proofs[1]=x.proofs[0],
  x=>x.proofs[0].outcomes[1].answer.p.digest='a'.repeat(64),
  x=>x.proofs[0].closed.receipt.p.at++,
  x=>x.proofs[1].legs[0].permit.allow.p.until+=1,
  x=>x.version+='a'
 ]){
  const replacement=structuredClone(doc)
  flip(replacement)
  assert.throws(()=>verifyPublic(replacement,w.profile))
 }
 assert.throws(()=>verifyPublic(doc,{...w.profile,summit:{...w.profile.summit,key:keypair().key}}))
 assert.doesNotMatch(JSON.stringify(doc),/"secret"|"signing"|"box"/)
})
test('after a lost activation the same directory and recipient can safely advance',async t=>{
 let lost=false
 const w=world(t,async(m,exec)=>{
  const response=await exec()
  if(m.q?.p?.action==='step'&&!lost){lost=true;throw Error('connection lost')}
  return response
 })
 await assert.rejects(w.visit().step(),/connection lost/)
 w.start()
 await w.run()
 for(const n of Object.values(w.nodes))assert.equal(n.one("SELECT COUNT(*) AS n FROM mail").n,4)
 assert.equal(w.nodes.summit.one('SELECT COUNT(*) AS n FROM public_trials').n,1)
 const r=await w.visit().step()
 assert.equal(r.phase,'complete')
 assert(lost)
})
test('fresh controls cannot use a closed, expired or cancelled authority',async t=>{
 const w=world(t)
 await w.visit().step()
 const stop=await w.visit().stop()
 assert.equal(stop.phase,'stopped')
 w.advance(6);w.start()
 assert.equal((await w.visit().step()).phase,'stopped')
 const {ticket}=offerDetails(w.profile,w.state.enrollment)
 const q=signedRequest(w.profile,w.me,w.owner,'step',ticket)
 const reply=await w.official().command(q)
 assert.equal(JSON.parse(reply.p.body).phase,'stopped')
 for(const n of Object.values(w.nodes))assert.equal(n.one("SELECT COUNT(*) AS n FROM grants WHERE mask>0").n,0)
 assert.doesNotMatch(w.nodes.summit.one('SELECT body FROM public_trials').body,/"secret"|"box"|"signing"/)
})
test('abandoned check expires without extending authority or storing active secrets',async t=>{
 const w=world(t)
 await w.visit().step()
 const {ticket}=offerDetails(w.profile,w.state.enrollment)
 w.advance(620)
 w.start()
 const reply=await w.official().command(signedRequest(w.profile,w.me,w.owner,'step',ticket))
 assert.equal(JSON.parse(reply.p.body).phase,'expired')
 assert.equal(w.nodes.summit.one('SELECT body FROM public_trials').body,'{}')
 assert.equal((await w.visit().step()).phase,'stopped')
 for(const n of Object.values(w.nodes))assert.equal(n.one("SELECT COUNT(*) AS n FROM grants WHERE mask>0 AND until>?",now()).n,0)
})
test('service refuses a new message ID or an unrelated sender even with an active check',async t=>{
 const w=world(t)
 await w.visit().step()
 const {pair}=offerDetails(w.profile,w.state.enrollment)
 for(const type of ['request','result','text','json']){
  assert.throws(()=>w.official().beforePut({id:id(),type,src:w.me.address,dst:pair.people[1],parent:''}))
 }
 const q=w.sent.find(x=>x.q?.p?.action==='step')
 await assert.rejects(w.official().command(q),{status:409})
})
test('concurrent offer limit survives controller restart',async t=>{
 const w=world(t)
 const guest=()=>signedRequest(w.profile,{...identity('link'),homeKey:w.profile.link.key},keypair(),'join')
 for(let i=0;i<6;i++)await w.official().command(guest(),'fixture-'+i)
 w.start()
 await assert.rejects(w.official().command(guest()),{status:429})
 w.advance(601)
 await w.official().command(guest())
 assert.equal(w.nodes.summit.one("SELECT count(*) n FROM public_trials WHERE phase='offered'").n,1)
})
test('a delayed join and service activation share the original ten-minute deadline',async t=>{
 let delayed=false
 const w=world(t,async(m,exec)=>{
  if(m.q?.p?.action==='join')w.advance(21)
  if(m.q?.p?.action==='step'&&!delayed){w.advance(16);delayed=true}
  return exec()
 })
 const started=now()
 await w.run()
 const {pair,validUntil}=offerDetails(w.profile,w.state.enrollment)
 assert.equal(validUntil,started+600)
 assert.equal(pair.deadline,validUntil)
 assert.equal(w.nodes.summit.one('SELECT expires FROM public_trials').expires,validUntil)
 for(const leg of w.state.bundle.proofs[0].legs){
  assert.equal(leg.permit.allow.p.until,validUntil)
  assert(leg.permit.allow.p.at>started)
 }
 verifyPublic(w.state.bundle,w.profile)
})
test('an offer accepted near the cutoff cannot mint a fresh ten-minute lease',async t=>{
 const w=world(t)
 const join=signedRequest(w.profile,w.me,w.owner,'join')
 const receipt=await w.official().command(join)
 const {ticket,validUntil}=offerDetails(w.profile,{request:join,receipt})
 w.advance(594)
 await w.official().command(signedRequest(w.profile,w.me,w.owner,'step',ticket))
 const row=w.nodes.summit.one('SELECT expires,body FROM public_trials')
 assert.equal(row.expires,validUntil)
 assert.equal(JSON.parse(row.body).state.permit.allow.p.until,validUntil)
 w.advance(6)
 const r=await w.official().command(signedRequest(w.profile,w.me,w.owner,'step',ticket))
 assert.equal(JSON.parse(r.p.body).phase,'expired')
 assert.equal(w.nodes.summit.one('SELECT body FROM public_trials').body,'{}')
})
test('lost join is recovered with a fresh two-key proof, without replacing the offer or consuming an extra start',async t=>{
 let dropped=false
 const w=world(t,async(msg,accept)=>{
  const reply=await accept()
  if(msg.q?.p.action==='join'&&!dropped){dropped=true;throw Error('missing reply')}
  return reply
 })
 await assert.rejects(w.visit().init(),/missing reply/)
 const db=w.nodes.summit
 const enrollment=JSON.parse(db.one('SELECT body FROM public_trials').body).enrollment
 const {validUntil}=offerDetails(w.profile,enrollment)
 w.advance(70);w.start()
 await w.visit().init()
 assert.deepEqual(w.state.enrollment,enrollment)
 assert.equal(w.state.local.permit.allow.p.until,validUntil)
 assert.equal(w.nodes.summit.one('SELECT COUNT(*) n FROM public_trials').n,1)
 assert.equal(w.nodes.summit.one('SELECT COUNT(*) n FROM grants').n,0)
 const histories=JSON.parse(w.nodes.summit.one('SELECT hits FROM public_admission').hits)
 assert.deepEqual(Object.values(histories),[1])
 await w.run()
 assert.equal(verifyPublic(w.state.bundle,w.profile).closures,2)
})
test('offer recovery cannot switch controllers, recover an unrelated offer or revive an expired agreement',async t=>{
 const w=world(t)
 const join=signedRequest(w.profile,w.me,w.owner,'join')
 await w.official().command(join)
 const recover=(owner=w.owner,key=ref(join.q))=>w.official().command(signedRequest(w.profile,w.me,owner,'recover',key))
 await assert.rejects(recover(keypair()),{status:403})
 await assert.rejects(recover(w.owner,'a'.repeat(64)),{status:403})
 const receipt=await recover()
 const visible=JSON.parse(receipt.p.body)
 assert.deepEqual(Object.keys(visible),['enrollment'])
 assert.doesNotMatch(receipt.p.body,/"secret"|"box"|"signing"|"salt"/)
 w.advance(601)
 await assert.rejects(recover(),{status:410})
 assert.equal(w.nodes.summit.one('SELECT COUNT(*) n FROM grants').n,0)
})
test('hourly fairness excludes direct network identifiers from durable records and is independent from trial identity',async t=>{
 const w=world(t)
 const create=()=>signedRequest(w.profile,{...identity('link'),homeKey:w.profile.link.key},keypair(),'join')
 const gate=source=>w.official().command(create(),source)
 const source='2001:db8::100'
 for(let i=0;i<3;i++)await gate(source)
 w.start()
 await assert.rejects(gate(source),{status:429})
 await gate('2001:db8::200')
 const stored=w.nodes.summit.one('SELECT hits FROM public_admission')
 assert.deepEqual(Object.values(JSON.parse(stored.hits)).sort(),[1,3])
 assert(!stored.hits.includes('2001:db8'))
 assert(!JSON.stringify(w.nodes.summit.db('SELECT * FROM public_trials')).includes('2001:db8'))
 w.advance(3601)
 w.official().prune()
 assert.equal(w.nodes.summit.one('SELECT COUNT(*) n FROM public_admission').n,0)
 await gate(source)
})
test('rolling admission survives restart and releases slots by age, not midnight',async t=>{
 const w=world(t)
 const gate=i=>w.official().command(signedRequest(w.profile,{...identity('link'),homeKey:w.profile.link.key},keypair(),'join'),'source-'+i)
 for(let n=0;n<16;n++){
  if(n%5===0)w.advance(605)
  await gate(n)
 }
 w.advance(1900);w.start()
 await assert.rejects(gate(17),{status:429})
 w.advance(86401)
 await gate(18)
 assert.equal(w.nodes.summit.one('SELECT COUNT(*) n FROM public_trials').n,1)
})
import {readiness} from './readiness.mjs'
test('availability proves both pinned relays without a new identity, command or trial',async t=>{
 const w=world(t)
 let prior
 const probe=async(url,init)=>{
  assert.equal(init.method,'GET')
  assert.equal(init.redirect,'error')
  assert.equal(init.credentials,'omit')
  assert(!init.body)
  if(url.startsWith(w.profile.link.url))return w.nodes.link.fetch(new Request(url,init))
  assert(url.startsWith(w.profile.summit.url+'/v1/public-check?nonce='))
  const q=new URL(url).searchParams.get('nonce')
  const response=w.official().readiness(q,'source')
  prior=response
  return Response.json(response)
 }
 const result=await readiness(w.profile,probe)
 assert.equal(result.phase,'ready')
 assert.equal(result.grantCreated,false)
 assert.equal(result.signatures,2)
 assert.equal(result.retryAfterSeconds,0)
 const old=prior
 await assert.rejects(readiness(w.profile,(u,i)=>u.startsWith(w.profile.link.url)?probe(u,i):Response.json(old)),{status:403})
 const db=w.nodes.summit
 for(const table of ['public_trials','public_admission','grants','cmds','mail'])assert.equal(db.one('SELECT COUNT(*) n FROM '+table).n,0)
})
test('a saturated source gets only a signed backoff and cannot take a fourth slot',async t=>{
 const w=world(t)
 const create=()=>signedRequest(w.profile,{...identity('link'),homeKey:w.profile.link.key},keypair(),'join')
 for(let i=0;i<3;i++)await w.official().command(create(),'A')
 const users=JSON.stringify(w.nodes.summit.one('SELECT * FROM public_admission'))
 const s=w.official().readiness(id(),'A')
 assert(s.p.wait>0&&s.p.wait<=3600&&s.p.wait%300===0)
 assert.equal(w.official().readiness(id(),'B').p.wait,0)
 assert.equal(JSON.stringify(w.nodes.summit.one('SELECT * FROM public_admission')),users)
 await assert.rejects(w.official().command(create(),'A'),{status:429})
 assert.equal(w.nodes.summit.one('SELECT count(*) n FROM public_trials').n,3)
})
test('the original service expiry is still enforced after disconnection and restart',async t=>{
 const w=world(t)
 const join=signedRequest(w.profile,w.me,w.owner,'join')
 const receipt=await w.official().command(join)
 w.state.join=join
 w.advance(601);w.start()
 await assert.rejects(w.visit().init(),{status:410})
 assert.equal(w.nodes.summit.one('SELECT count(*) n FROM grants').n,0)
 assert.throws(()=>offerDetails(w.profile,{request:join,receipt},true),{status:410})
})
test('a failed write does not use a slot or push another caller into retry',async t=>{
 const w=world(t),h=w.nodes.summit
 const original=h.db
 h.db=(sql,...p)=>{
  if(sql.startsWith('INSERT INTO public_trials'))throw Error('transaction test')
  return original(sql,...p)
 }
 await assert.rejects(w.visit().init(),/transaction test/)
 h.db=original
 assert.equal(h.one('SELECT COUNT(*) n FROM public_admission').n,0)
 assert.equal(h.one('SELECT COUNT(*) n FROM public_trials').n,0)
 await w.run()
 assert.equal(verifyPublic(w.state.bundle,w.profile).closures,2)
})
