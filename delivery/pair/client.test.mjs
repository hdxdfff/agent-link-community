import test from 'node:test'
import assert from 'node:assert/strict'
import nacl from '../../mesh/vendor/nacl-fast.cjs'
import {exercise} from '../folio/fixture.mjs'
import {exchange,pairKey} from './client.mjs'
import {matchArchives} from './match.mjs'
import {bounds,verifyArchive,selection,combined} from './check.mjs'
import worker from '../../messenger/worker.mjs'
import pins from '../../messenger/pins.json' with {type:'json'}
import {stamp,hash,id} from '../../mesh/wire.mjs'
globalThis.nacl=nacl
const json=JSON.stringify
const fails=(promise,kind)=>assert.rejects(promise,kind?e=>e.kind===kind:undefined)

async function lab(t){
 const f=await exercise(t),{nodes,sample,agents,mailbox}=f
 const allowed={limit:async()=>({success:true})}
 const link={SELF:'link',MESH:{idFromName:s=>s,get:()=>nodes.link},LIMIT:allowed}
 const summit={SELF:'summit',SUMMIT_WEB:{},PEERS:{link:{...pins.link,binding:'P0'}},
  P0:{fetch:r=>worker.fetch(r,link)},LIMIT:allowed}
 const log=[],grants=[]
 const deps=await Promise.all(agents.map(async(a,i)=>{
  const home=i?'summit':'link',origin=pins[home].url,env=i?summit:link
  const me={addr:a.address,box:a.box}
  const signer=await crypto.subtle.importKey('pkcs8',Buffer.from(a.signing.secret,'base64url'),'Ed25519',false,['sign'])
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  const dst=agents[1-i].address
  const db={row:undefined,read:async()=>structuredClone(db.row),swap:async(k,old,next,valid)=>{
   if(!valid()||json(db.row)!==json(old))return false
   db.row=structuredClone(next);return true
  }}
  const raw=(body,headers={},conf=env,url=origin+'/v1/web-parcel')=>worker.fetch(new Request(url,{
   method:'POST',body,headers:{'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body)),
     'X-Agent-Link-Receipt':'folio-pair-1',Origin:origin,'Sec-Fetch-Site':'same-origin',...headers}
  }),conf)
  const request=async(path,options)=>{
   assert.equal(path,'/v1/web-parcel')
   assert.equal(options.redirect,'error')
   assert.equal(options.credentials,'omit')
   assert.equal(options.referrerPolicy,'no-referrer')
   assert.equal(options.mode,'same-origin')
   const packet=JSON.parse(options.body)
   log.push({home,action:packet.q.p.action,packet})
   return raw(options.body)
  }
  const grant=async()=>{grants.push(i);return mailbox[i].grant(dst)}
  return {me,dst,key,owner:hash(me.addr),raw,signer,db,pins:sample.pins,valid:()=>true,grant,request,env}
 }))
 const files=deps.map((_,i)=>[i,i?3:2,i?4:5,i+6].map(n=>json(sample.records[n])+'\n'))
 const client=(i,options={})=>exchange({...deps[i],...options})
 const a=await client(0),b=await client(1)
 const reviewed=await Promise.all([a.preview(files[0]),b.preview(files[1])])
 const [x,y]=reviewed.map(d=>d.approval)
 const prepare=async()=>{await a.prepare(files[0],x);await b.prepare(files[1],y)}
 const main=async()=>{
  await prepare()
  assert.equal((await a.advance(x)).phase,'waiting')
  assert.equal((await b.advance(y)).phase,'uploaded')
  const joined=await a.advance(x)
  assert.equal(joined.phase,'accepted')
  return joined
 }
 const rows=()=>nodes.link.one('SELECT * FROM proof_relay')
 return {...f,link,summit,rows,log,grants,deps,files,reviewed,client,a,b,x,y,prepare,main}
}

test('different revisions, reciprocal seal, original proofs and two independently portable observations',async t=>{
 const l=await lab(t)
 assert.equal(l.log.length+l.grants.length,0)
 assert.equal(l.reviewed[0].slot,l.reviewed[1].slot)
 assert.notEqual(l.x,l.y)
 assert.deepEqual(l.reviewed.map(x=>x.revision),[3,1])
 await l.main()
 const v=await l.b.advance(l.y)
 const u=await (await l.client(0)).advance(l.x)
 assert.equal(l.rows().lfile,null)
 assert.equal(l.rows().sfile,null)
 assert.equal(l.log.length+2,l.grants.length)
 for(const [i,d] of [u,v].entries()){
  assert.equal(d.phase,'complete')
  const r=await verifyArchive(d.archive,l.sample.pins)
  assert.equal(r.observer,['link','summit'][i])
  assert.equal(r.code,u.result.code)
  assert.ok(r.offline&&r.report.complete&&!r.executionConfirmed&&!r.operatorsVerified&&!r.liveGrantChecked)
  assert.equal(r.signatures,37)
  assert.equal(r.confirmations,2)
  assert.equal(r.report.matched,2)
  assert.equal((await (await l.client(i)).status()).archive,d.archive)
  const grant=await l.deps[i].grant()
  assert.equal(grant.mask,0)
  assert.equal(grant.until,0)
 }
 const puts=l.log.filter(m=>m.action==='put')
 assert.equal(puts.length,2)
 for(const {packet} of puts){
  assert.equal(packet.parcel.length,bounds.packet)
  assert.ok(!packet.parcel.includes('receipt'))
  assert.equal(packet.cut,null)
  assert.equal(packet.match,null)
  assert.ok(!packet.parcel.includes(l.sample.records[2].query.p.src))
 }
 assert.ok(l.log.every(x=>!json(x).includes('lab response')))
 assert.deepEqual(l.log.map(x=>x.action),['join','join','put','join','put','get','confirm','join','get','confirm','join'])
 const tamper=async fn=>{
  const d=JSON.parse(u.archive)
  fn(d)
  await fails(verifyArchive(json(d),l.sample.pins))
 }
 await tamper(d=>{d.link[0]=d.summit[0]})
 await tamper(d=>{d.link.pop()})
 await tamper(d=>{d.summit.push(d.summit[0])})
 await tamper(d=>{d.receipt=JSON.parse(v.archive).receipt})
 await tamper(d=>{d.query.p.id=id()})
 await tamper(d=>{d.format='other'})
 await tamper(d=>{d.comment='hidden'})
 await fails(verifyArchive(u.archive,pins))
 await l.a.remove(l.x)
 assert.equal(await l.a.status(),null)
 assert.ok((await l.b.status()).archive)
})
test('a declined, malformed, wrong-side or stale preview has no external effect',async t=>{
 const {a,b,x,y,files,log,grants,sample,deps}=await lab(t)
 const [u,v]=files
 await fails(a.prepare(u,y),'consent')
 await fails(b.prepare(v,x),'consent')
 for(const bad of [[],u.slice(1),[...u,u[0]],v,[...u,v[0]],u.map(t=>t.replace('readback','wrong')),
  [...u,'{"file":"not signed"}'],[...u,'0'.repeat(bounds.record+1)],Array(11).fill(u[0]),[...u,'['.repeat(17)]])
  await fails(a.preview(bad))
 assert.equal((await a.preview(u.slice().reverse())).approval,x)
 assert.equal((await a.preview(u.map(s=>s.trim()+'\r\n'))).approval,x)
 assert.equal(await a.status(),null)
 assert.equal(log.length+grants.length,0)
 const peer=await selection(v,sample.pins,deps[1].me.addr,deps[0].me.addr)
 await fails(combined(peer,peer,sample.pins),'pair')
})
test('fresh grant checks guard preparation and every further upload',async t=>{
 const l=await lab(t)
 const wrong=await l.client(1,{grant:async()=>({mask:0,until:0,rev:4})})
 await fails(wrong.prepare(l.files[1],l.y),'grant')
 await l.prepare()
 await l.a.advance(l.x)
 let n=0
 const changed=await l.client(1,{grant:async()=>++n===1?l.deps[1].grant():{mask:1,until:123,rev:3}})
 await fails(changed.advance(l.y),'grant')
 assert.deepEqual(l.log.map(x=>x.action),['join','join'])
 assert.equal(l.rows().sfile,null)
 await l.mailbox[0].allow(l.deps[0].dst,['text'],1)
 await fails(l.a.advance(l.x),'grant')
 await fails(l.b.advance(l.y),'refused')
 await l.mailbox[0].cut(l.deps[0].dst)
 await fails(l.a.advance(l.x),'grant')
 await fails(l.b.advance(l.y),'refused')
 assert.equal((await l.a.advance(l.x,true)).phase,'stopped')
 assert.equal(l.rows().state,null)
})
test('stop discards an uploaded envelope and late peers cannot revive it',async t=>{
 const l=await lab(t)
 await l.prepare()
 await l.a.advance(l.x)
 await l.b.advance(l.y)
 assert.equal(l.rows().sfile.length,bounds.packet)
 const offline=await l.client(0,{request:async()=>{throw Error()}})
 await fails(offline.advance(l.x,true),'transport')
 await fails(l.a.advance(l.x),'stopping')
 assert.equal((await (await l.client(0)).status()).phase,'stopping')
 assert.equal((await l.a.advance(l.x,true)).phase,'stopped')
 assert.equal(await l.a.status(),null)
 assert.equal(l.rows().state,null)
 assert.equal(l.rows().sfile,null)
 await fails(l.b.advance(l.y),'expired')
})
for(const lost of ['join','put','get','confirm']){
 test('lost '+lost+' response, restart with the same grant, no duplicate acknowledgement',async t=>{
  const l=await lab(t)
  await l.prepare()
  await l.a.advance(l.x)
  const who=lost==='get'||lost==='confirm'?0:1
  if(!who)await l.b.advance(l.y)
  const actor=await l.client(who,{request:async(...args)=>{
   const response=await l.deps[who].request(...args)
   if(l.log.at(-1).action===lost)throw Error('radio off')
   return response
  }})
  await fails(actor.advance(who?l.y:l.x),'transport')
  assert.equal(l.log.at(-1).action,lost)
  if(who)assert.equal((await (await l.client(1)).advance(l.y)).phase,'uploaded')
  assert.equal((await (await l.client(0)).advance(l.x)).phase,'accepted')
  const a=await l.b.advance(l.y)
  l.advance(300)
  const b=await l.a.advance(l.x)
  assert.equal(a.result.code,b.result.code)
  for(const h of ['link','summit']){
   const calls=l.log.filter(e=>e.home===h)
   assert.equal(calls.filter(x=>x.action==='confirm').length,1)
   assert.equal(calls.filter(x=>x.action==='put').length,1)
   assert.equal(new Set(calls.map(x=>x.packet.q.p.id)).size,calls.length)
  }
 })
}
test('no silent restart after the earlier deadline',async t=>{
 const l=await lab(t)
 await l.a.prepare(l.files[0],l.x)
 await l.a.advance(l.x)
 l.advance(1770)
 await l.b.prepare(l.files[1],l.y)
 const b=await l.b.advance(l.y)
 assert.equal(b.until,(await l.a.status()).until)
 l.advance(30)
 assert.equal((await l.b.status()).phase,'expired')
 await fails(l.a.advance(l.x),'expired')
 await fails(l.b.advance(l.y),'expired')
 await fails(l.b.prepare(l.files[1],l.y),'busy')
 await fails(l.b.remove(l.x),'consent')
 await l.b.remove(l.y)
 assert.equal(await l.b.status(),null)
})
test('storage is authenticated per identity, and a race cannot replace another consent',async t=>{
 const l=await lab(t)
 const material=await crypto.subtle.importKey('raw',crypto.getRandomValues(new Uint8Array(32)),'PBKDF2',false,['deriveKey'])
 const key=await pairKey(material,new Uint8Array(16))
 assert.equal(key.extractable,false)
 const pair=await Promise.allSettled([l.a.prepare(l.files[0],l.x),l.a.prepare(l.files[0],l.x)])
 assert.equal(pair.filter(p=>p.status==='fulfilled').length,1)
 assert.equal(l.log.length,0)
 const db=l.deps[0].db
 assert.deepEqual(Object.keys(db.row),['v','iv','box'])
 assert.ok(!Buffer.from(db.row.box).includes(Buffer.from(l.deps[0].me.addr)))
 await fails((await l.client(0,{key})).status())
 await fails((await l.client(0,{owner:hash('other')})).status())
 await fails((await l.client(0,{valid:()=>false})).advance(l.x),'closed')
 await fails((await l.client(0,{signal:AbortSignal.abort()})).status(),'closed')
 db.row.box[0]^=1
 await fails(l.a.advance(l.x))
 assert.equal(l.log.length,0)
})
test('closing a contact in the middle of a grant query stops new relay calls',async t=>{
 const l=await lab(t)
 await l.prepare()
 let active=true
 const closed=await l.client(0,{valid:()=>active,grant:async()=>{active=false;return l.deps[0].grant()}})
 await fails(closed.advance(l.x),'closed')
 assert.equal(l.log.length,0)
})
test('both web boundaries reject browser credentials, arbitrary relay choices and replays',async t=>{
 const l=await lab(t)
 await l.prepare()
 await l.a.advance(l.x)
 const cmd=l.log.at(-1).packet
 const body=json(cmd)
 const {raw}=l.deps[0]
 for(const h of [{Cookie:'dummy'},{Authorization:'dummy'},{'Content-Encoding':'gzip'},{Origin:pins.summit.url},
  {'Sec-Fetch-Site':'cross-site'},{'Content-type':'text/plain'},{'X-Agent-Link-Receipt':'else'}])
  assert.equal((await raw(body,h)).status,403)
 assert.equal((await raw(body,{},l.link,pins.link.url+'/v1/web-parcel?a')).status,403)
 assert.equal((await raw(body,{},l.link,pins.summit.url+'/v1/web-parcel')).status,404)
 assert.equal((await raw(body,{},l.link,pins.link.url+'/v1/parcel')).status,400)
 for(const s of [body+' ',json({...cmd,peer:'third'}),'['.repeat(bounds.wire+1)])assert.equal((await raw(s)).status,400)
 assert.equal((await raw(body,{'Content-Length':'1'})).status,400)
 assert.equal((await raw(body,{}, {...l.link,LIMIT:{limit:async()=>({success:false})}})).status,429)
 assert.equal((await raw(body)).status,409)
 assert.equal((await l.deps[1].raw(body)).status,403)
 await l.b.advance(l.y)
 const summit=json(l.log.at(-1).packet)
 assert.equal((await l.deps[1].raw(summit,{}, {...l.summit,PEERS:{}})).status,503)
 assert.equal((await l.deps[1].raw(summit,{}, {...l.summit,SUMMIT_WEB:null})).status,404)
 assert.equal((await l.deps[1].raw(summit,{}, {...l.summit,P0:{fetch:async()=>Response.redirect(pins.link.url)}})).status,502)
})
test('a substituted reply or signature does not advance either party',async t=>{
 const l=await lab(t)
 await l.prepare()
 const corrupt=await l.client(0,{request:async(...args)=>{
  const reply=await l.deps[0].request(...args)
  const receipt=await reply.json()
  receipt.p.body=receipt.p.body.replace('"uploaded":0','"uploaded":1')
  return Response.json(receipt)
 }})
 await fails(corrupt.advance(l.x))
 assert.equal((await l.a.status()).phase,'prepared')
 for(const res of [Response.json({}),new Response('x'.repeat(bounds.wire+1),{headers:{'content-type':'application/json'}}),
  new Response('x'),new Response('{}',{status:410}),Response.redirect(pins.summit.url)]){
  await fails((await l.client(0,{request:async()=>res})).advance(l.x))
 }
 assert.equal((await l.a.status()).phase,'prepared')
 await l.a.advance(l.x)
 const cmd=l.log.at(-1).packet
 cmd.q.p.id=id()
 assert.equal((await l.deps[0].raw(json(cmd))).status,403)
 assert.equal(l.rows().lfile,null)
})
test('a relay-signed view cannot fake the other agent confirming the joint result',async t=>{
 const l=await lab(t)
 await l.main()
 await l.b.advance(l.y)
 const u=await l.a.advance(l.x)
 const r=JSON.parse(u.archive)
 const fake=JSON.parse(r.receipt.p.body)
 fake.state.summitMatch.p.code=hash('fiction')
 r.receipt=l.nodes.link.reply(r.query,fake)
 await fails(verifyArchive(json(r),l.sample.pins))
 // Even a correctly signed substitution cannot contradict the local digest.
 const {kind,key,...fields}=fake.state.summitMatch.p
 fake.state.summitMatch=stamp(l.agents[1].signing,kind,fields)
 r.receipt=l.nodes.link.reply(r.query,fake)
 await fails(verifyArchive(json(r),l.sample.pins),'commitment')
})
test('a local query budget survives refresh, keeping stop available',async t=>{
 const l=await lab(t)
 await l.prepare()
 for(let i=0;i<47;i++)await l.a.advance(l.x)
 const after=await l.client(0)
 await fails(after.advance(l.x),'quota')
 assert.equal(l.log.length,47)
 assert.equal((await after.advance(l.x,true)).phase,'stopped')
})

test('stop racing final confirmation can fetch the existing signed result without a second confirmation',async t=>{
 const l=await lab(t)
 await l.main()
 const actor=await l.client(1,{request:async(...args)=>{
  const response=await l.deps[1].request(...args)
  if(l.log.at(-1).action==='confirm')throw Error('connection interrupted')
  return response
 }})
 await fails(actor.advance(l.y),'transport')
 await fails(actor.advance(l.y,true),'conflict')
 await fails(actor.advance(l.y),'stopping')
 const done=await actor.reconcile(l.y)
 assert.equal(done.phase,'complete')
 assert.equal(l.log.filter(m=>m.action==='confirm').length,2)
 assert.equal(l.log.at(-1).action,'join')
 assert.equal((await l.a.advance(l.x)).result.code,done.result.code)
})
test('a second contact cannot read details, advance or unknowingly clear an earlier local exchange',async t=>{
 const l=await lab(t)
 await l.prepare()
 const other=await l.client(0,{dst:l.deps[0].dst.split(':').slice(0,3).join(':')+':'+l.deps[0].me.addr.split(':')[3]})
 const pending=await other.status()
 assert.equal(pending.phase,'other')
 assert.equal(pending.archive,undefined)
 await fails(other.remove(l.x),'consent')
 await fails(other.advance(pending.approval),'changed')
 await other.remove(pending.approval)
 assert.equal(await l.a.status(),null)
 assert.equal(l.log.length,0)
})
test('two distinct observer downloads are required even when the joint code is correct',async t=>{
 const l=await lab(t)
 await l.main()
 const b=await l.b.advance(l.y),a=await l.a.advance(l.x)
 const verify=(x,y,code)=>matchArchives(x,y,l.sample.pins,code)
 const code=a.result.code
 const value=await verify(a.archive,b.archive,code)
 assert.deepEqual(value,await verify(b.archive,a.archive,code))
 assert.equal(value.observers,2)
 assert.equal(value.checksPerFile,37)
 assert.equal(value.matched,2)
 assert.equal(value.confirmations,2)
 assert.equal(value.code,code)
 assert(value.expectedCompared&&!value.operatorsVerified&&!value.liveGrantChecked&&!value.executionConfirmed)
 assert.deepEqual(Object.keys(value.observedAt).sort(),['link','summit'])
 for(const s of [a.archive,b.archive]){
  await fails(verify(s,s+'\r\n',code),'observer')
 }
 await fails(verify(a.archive,b.archive,'0'.repeat(64)),'code')
 await fails(verify(a.archive,b.archive,undefined),'code')
 const doc=JSON.parse(a.archive)
 doc.receipt=JSON.parse(b.archive).receipt
 await fails(verify(json(doc),b.archive,code))
})
