import test from 'node:test'
import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
import {world} from '../joint/fixture.mjs'
import {identity} from '../mesh/agent.mjs'
import {stamp,now,id,ref} from '../mesh/wire.mjs'
import {localContacts,contactSlot} from './card-store.mjs'
import {meetingSlot} from './introductions.mjs'
import {meetWire} from './intro-wire.mjs'
import {sendIntroduction} from './intro-transport.mjs'
import gateway from './worker.mjs'
import pins from './pins.json' with {type:'json'}
const json=JSON.stringify
const link=pins.link.url
const endpoint=link+'/v1/web-meet'
const fail=kind=>Object.assign(new Error('No durable reply'),{kind})
const mustReject=(p,kind)=>assert.rejects(p,kind?{kind}:undefined)
function memory(){
 const data=new Map()
 const same=({slot,old})=>isDeepStrictEqual(data.get(slot),old)
 const put=({slot,next})=>next===undefined?data.delete(slot):data.set(slot,structuredClone(next))
 return {data,read:async slot=>structuredClone(data.get(slot)),
  async swap(slot,old,next,ok){
   if(!same({slot,old})||!ok())return false
   put({slot,next});return true
  },
  async swapPair(a,b,ok){
   if(!same(a)||!same(b)||a.slot===b.slot||!ok())return false
   put(a);put(b);return true
  }}
}
function relay(w){
 const sent=[]
 let limited=false
 const env={SELF:'link',PEERS:{summit:{...pins.summit,binding:'SUMMIT'}},
  LIMIT:{limit:async()=>({success:!limited})},
  MESH:{idFromName:n=>n,get:n=>{assert.equal(n,'mail');return w.nodes.link}},
  SUMMIT:{fetch:async req=>{
   assert.equal(req.url,pins.summit.url+'/v1/meet')
   assert.equal(req.redirect,'manual')
   assert.equal(req.headers.get('Origin'),null)
   assert.equal(req.headers.get('Referer'),null)
   assert.equal(req.headers.get('X-Extra'),null)
   sent.push(req.url)
   return w.nodes.summit.fetch(req)
  }}}
 function raw(body,home='link',extra={},url=endpoint,method='POST'){
  const headers={'Origin':link,'Sec-Fetch-Site':'same-origin','X-Agent-Link-Relay':home,
   'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body)),...extra}
  return gateway.fetch(new Request(url,{method,body,headers}),env)
 }
 return {raw,env,sent,limit:()=>{limited=true}}
}
async function setup(t){
 let inspect
 t.after(()=>inspect?.())
 const w=world(t,{cardHomes:true}),gate=relay(w)
 const api=meetWire(w.pins),calls=[]
 async function agent(i,me=w.agents[i]){
  const db=memory(),src=me.address,slot=await contactSlot(id())
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  const signer=await crypto.subtle.importKey('pkcs8',Buffer.from(me.signing.secret,'base64url'),'Ed25519',false,['sign'])
  const node=['link','summit'][i],journ=await meetingSlot(slot)
  let live=true,before,after,mutate
  async function transport(h,body){
   const q=JSON.parse(body)
   calls.push({node,h,q})
   if(before){const f=before;before=null;await f(q)}
   const result=node==='link'?await gate.raw(body,h):await w.nodes[h].fetch(new Request(pins[h].url+'/v1/meet',
    {method:'POST',headers:{'Content-Type':'application/json','Content-Length':String(body.length)},body}))
   if(result.status!==200)throw fail('http'+result.status)
   const receipt=await result.json()
   if(after){const f=after;after=null;await f()}
   const send=mutate;mutate=null
   return send?send(receipt,q,w.nodes[h].key):json(receipt)
  }
  function open(extra={},options={}){
   const book=localContacts({src,slot,key,db,valid:()=>live,...options})
   return {book,app:book.introductions({pins:w.pins,signer,transport,...extra})}
  }
  return {...open(),open,me,src,db,slot,journ,signer,close:()=>{live=false},
   before:f=>{before=f},after:f=>{after=f},modify:f=>{mutate=f}}
 }
 const a=await agent(0),b=await agent(1)
 const empty=()=>{
  assert.equal(w.providers.length+w.sent.length,0)
  for(const r of Object.values(w.nodes))for(const table of ['mail','cmds','contact_pins','aliases','grants'])
   assert.equal(r.one('SELECT count(*) n FROM '+table).n,0)
 }
 inspect=empty
 return {a,b,agent,w,gate,api,calls,empty}
}
async function pair(a,b){
 const offer=await a.app.invite('山谷')
 const peek=await b.app.preview(offer.invitation)
 const guest=await peek.join('listen')
 const host=await a.app.resume(offer.revision)
 assert.notEqual(host.myCode,guest.myCode)
 assert.equal(host.address,b.src)
 assert.equal(guest.address,a.src)
 return {offer,guest,host}
}
const state=async a=>(await a.open().app.status()).item
const clean=async()=>({mask:0,until:0,rev:0})
const lose=()=>{throw fail('transport')}
const digest=(q,kind,src,fields)=>stamp(q.signing,'meet.'+kind,{src,at:now(),id:id(),...fields})
const restamp=(receipt,key,fn)=>{
 const b=JSON.parse(receipt.p.body)
 fn(b)
 return json(stamp(key,'proof',{at:receipt.p.at,for:receipt.p.for,body:json(b)}))
}

for(const i of [0,1])test('encrypted ALM1 browser '+['host','guest'][i]+' reopens, verifies both records and saves only two pins',async t=>{
 const ctx=await setup(t),{api,w,calls}=ctx,[a,b]=i?[ctx.b,ctx.a]:[ctx.a,ctx.b]
 const {offer,host,guest}=await pair(a,b)
 assert.equal(offer.address,null)
 assert.equal(offer.myCode,null)
 assert.equal(host.invitation,null)
 const peek=calls.find(x=>x.q.p.kind==='meet.preview')
 assert.deepEqual(Object.keys(peek.q),['p'])
 assert.deepEqual(Object.keys(peek.q.p).sort(),['at','id','kind','room'])
 for(const {q} of calls)for(const v of ['山谷','listen',host.myCode,guest.myCode,offer.invitation])
  assert(!json(q).includes(v))
 for(const a0 of [a,b]){
  assert.equal((await a0.book.list()).length,0)
  assert.equal(a0.db.data.size,1)
  const ciphertext=Buffer.from(a0.db.data.get(a0.journ).box)
  for(const v of [a.src,b.src,offer.invitation,host.myCode,guest.myCode,'listen','山谷'])assert(!ciphertext.includes(v))
 }
 const x=await a.app.confirm(host.revision,guest.myCode)
 assert.equal(x.confirmed,true)
 assert.equal((await state(a)).otherConfirmed,false)
 assert.equal(x.pin,undefined)
 w.start()
 const y=await b.open().app.confirm(guest.revision,host.myCode)
 assert.equal(y.pin.address,a.src)
 assert.equal(await state(b),null)
 assert.equal((await a.book.list()).length,0)
 const z=await a.open().app.resume(x.revision)
 assert.equal(z.pin.address,b.src)
 assert.equal(await state(a),null)
 const codes={host:host.myCode,guest:guest.myCode}
 const checked=await api.match(y.record,z.record,codes)
 assert.equal(checked.host.signatures,6)
 assert.equal(checked.guest.signatures,5)
 assert.equal((await b.app.receipt(y.pin)).record,y.record)
 assert.equal((await a.open().app.receipt(z.pin)).record,z.record)
 await mustReject(api.match(y.record,y.record,codes))
 await mustReject(api.match(y.record,z.record,{...codes,guest:host.myCode}),'mismatch')
 await mustReject(api.offline(y.record+' '))
 await mustReject(meetWire(pins).offline(z.record))
 const n=calls.length
 await mustReject(a.app.resume(x.revision),'changed')
 await mustReject(a.app.confirm(x.revision,guest.myCode),'changed')
 await mustReject(a.app.invite('山谷'),'bound')
 assert.equal(calls.length,n)
 w.advance(601)
 await api.match(y.record,z.record,codes)
 assert.equal((await a.open().book.get('山谷')).address,b.src)
 await mustReject(a.book.forget('山谷',z.fingerprint,async()=>({mask:1,rev:2,until:now()+1})),'active')
 await a.book.forget('山谷',z.fingerprint,clean)
 assert.equal(await a.app.receipt(z.pin),null)
 assert.equal(a.db.data.has(a.journ),false)
 await mustReject(a.app.invite('山谷'),'bound')
 w.advance(86400)
 assert.equal(await b.app.receipt(y.pin),null)
 await state(b)
 assert.equal(b.db.data.has(b.journ),false)
 assert.equal((await b.book.get('listen')).address,a.src)
 assert.equal(calls.length,n)
})

test('wrong code, own code, whitespace, ambiguous invite and stale tabs do not sign anything',async t=>{
 const {a,b,calls}=await setup(t)
 const {host,guest,offer}=await pair(a,b)
 const n=calls.length
 for(const code of [host.myCode,'',null,'ffff',guest.myCode+'\n',' '+guest.myCode,guest.myCode.toUpperCase()])
  await mustReject(a.app.confirm(host.revision,code),'mismatch')
 await mustReject(a.app.confirm(offer.revision,guest.myCode),'changed')
 await mustReject(a.app.invite('different'),'inProgress')
 await mustReject(b.app.preview(offer.invitation),'inProgress')
 assert.equal(calls.length,n)
 const outcome=await a.app.cancel(host.revision)
 assert.equal(outcome.cancelled,true)
 assert.equal(await state(a),null)
 await mustReject(b.app.resume(guest.revision),'http404')
 assert.equal((await b.book.list()).length,0)
 const lost=await state(b)
 assert.equal(lost.pending,'view')
 await b.app.discard(lost.revision)
 assert.equal(await state(b),null)
})

test('no fetch for URL, clipboard debris, same home, unsigned card, or a malformed ALM1',async t=>{
 const {a,b,calls}=await setup(t)
 const offer=await b.app.invite('north')
 for(const line of ['','https://example.org/',offer.invitation+'#',offer.invitation+'\n',offer.invitation+' ',
  offer.invitation.replace('summit','constructor'),'ALM1.summit.'+'a'.repeat(43),'ALC1.link.a','x'.repeat(4000)]){
  await mustReject(a.app.preview(line),'locator')
 }
 await mustReject(b.app.preview(offer.invitation),'network')
 for(const label of ['admin','link','Bad','two words','a'.repeat(25),'a\u202e'])
  await mustReject(a.app.invite(label),'label')
 assert.equal(calls.length,1)
})

test('first accepted guest occupies one place and no contact before both signatures',async t=>{
 const {a,b,agent}=await setup(t)
 const c=await agent(1,identity('summit'))
 const offer=await a.app.invite('east')
 const peeks=await Promise.all([b,c].map(y=>y.app.preview(offer.invitation)))
 const results=await Promise.allSettled(peeks.map(y=>y.join('one')))
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
 const index=results.findIndex(x=>x.status==='fulfilled')
 assert.equal(results[1-index].reason.kind,'http409')
 assert.equal((await a.app.resume(offer.revision)).address,[b,c][index].src)
 const not=[c,b][index]
 const lost=await state(not)
 await mustReject(not.app.cancel(lost.revision),'http403')
 for(const x of [a,b,c])assert.equal((await x.book.list()).length,0)
})

for(const stage of ['offer','join','confirm','view'])test('recover the lost '+stage+' reply with one fresh signed view',async t=>{
 const {a,b,calls,w,api}=await setup(t)
 let offer,guest,host
 if(stage==='offer'){
  a.after(lose)
  await mustReject(a.app.invite('test'),'transport')
  const s=await state(a)
  assert.equal(s.invitation,null)
  w.start()
  offer=await a.open().app.resume(s.revision)
 }else offer=await a.app.invite('test')
 const peek=await b.app.preview(offer.invitation)
 if(stage==='join'){
  b.after(lose)
  await mustReject(peek.join('other'),'transport')
  const lost=await state(b)
  assert.equal(lost.myCode,null)
  w.start()
  guest=await b.open().app.resume(lost.revision)
 }else guest=await peek.join('other')
 host=await a.app.resume(offer.revision)
 const b1=await b.app.confirm(guest.revision,host.myCode)
 if(stage==='confirm'){
  a.after(lose)
  await mustReject(a.app.confirm(host.revision,guest.myCode),'transport')
  assert.equal((await a.book.list()).length,0)
  const s=await state(a)
  assert.equal(s.pending,'confirm')
  await mustReject(a.app.confirm(s.revision,guest.myCode),'refresh')
  w.start()
  host=await a.open().app.resume(s.revision)
 }else host=await a.app.confirm(host.revision,guest.myCode)
 if(stage==='view'){
  b.after(lose)
  await mustReject(b.app.resume(b1.revision),'transport')
  assert.equal((await b.book.list()).length,0)
  w.start()
 }
 const b2=await b.open().app.resume((await state(b)).revision)
 await api.match(host.record,b2.record,{host:host.myCode,guest:guest.myCode})
 const kinds=calls.map(c=>c.q.p.kind)
 assert.equal(kinds.filter(x=>x==='meet.offer').length,1)
 assert.equal(kinds.filter(x=>x==='meet.join').length,1)
 assert.equal(kinds.filter(x=>x==='meet.confirm').length,2)
})
test('no assumption of arrival on loss before transmission, no auto retransmit, local expiry',async t=>{
 const {a,w,calls}=await setup(t)
 a.before(lose)
 await mustReject(a.app.invite('unset'),'transport')
 const last=await state(a)
 assert.equal(last.available,false)
 assert.equal(last.invitation,null)
 await mustReject(a.open().app.resume(last.revision),'http404')
 assert.deepEqual(calls.map(x=>x.q.p.kind),['meet.offer','meet.view'])
 const phase=await state(a)
 w.advance(600)
 await mustReject(a.app.resume(phase.revision),'expired')
 assert.equal((await a.app.status()).expired,true)
 assert.equal(a.db.data.size,0)
 assert.equal(calls.length,2)
})
test('dropped cancellation is never claimed as successful even on remote 404',async t=>{
 const {a,b}=await setup(t)
 const {host,guest}=await pair(a,b)
 b.after(lose)
 await mustReject(b.app.cancel(guest.revision),'transport')
 assert.equal((await state(b)).pending,'cancel')
 await mustReject(a.app.resume(host.revision),'http404')
 await mustReject(b.app.resume((await state(b)).revision),'http404')
 await b.app.discard((await state(b)).revision)
 assert.equal((await b.book.list()).length,0)
 assert.equal(await state(b),null)
})
test('two tabs race on the same confirmation revision, only one reaches a relay',async t=>{
 const {a,b,calls}=await setup(t)
 const {host,guest}=await pair(a,b)
 const tabs=[a.app,a.open().app]
 const out=await Promise.allSettled(tabs.map(x=>x.confirm(host.revision,guest.myCode)))
 assert.equal(out.filter(x=>x.status==='fulfilled').length,1)
 assert.equal(out.find(x=>x.status==='rejected').reason.kind,'changed')
 assert.equal(calls.filter(x=>x.q.p.kind==='meet.confirm').length,1)
})
test('a failed strict transaction writes neither a pin nor a partial proof',async t=>{
 const {a,b}=await setup(t)
 const {host,guest}=await pair(a,b)
 await a.app.confirm(host.revision,guest.myCode)
 const swap=b.db.swapPair
 b.db.swapPair=async()=>false
 await mustReject(b.app.confirm(guest.revision,host.myCode),'changed')
 assert.equal((await b.book.list()).length,0)
 assert.equal(b.db.data.has(b.slot),false)
 const s=await state(b)
 assert.equal(s.pending,'confirm')
 b.db.swapPair=swap
 const ok=await b.open().app.resume(s.revision)
 assert.equal((await b.app.receipt(ok.pin)).record,ok.record)
 assert.equal((await b.book.list()).length,1)
})
test('a separately signed local approval cannot replace this device’s missing decision',async t=>{
 const {a,b,w,calls}=await setup(t)
 const {host,guest}=await pair(a,b)
 const room=ref(calls.find(x=>x.q.p.kind==='meet.offer').q)
 const join=ref(calls.find(x=>x.q.p.kind==='meet.join').q)
 const q=digest(a.me,'confirm',a.src,{room,join})
 const res=await w.nodes.link.fetch(new Request(link+'/v1/meet',{method:'POST',body:json(q),
  headers:{'Content-Type':'application/json','Content-Length':String(json(q).length)}}))
 assert.equal(res.status,200)
 await b.app.confirm(guest.revision,host.myCode)
 await mustReject(a.app.resume(host.revision),'foreign')
 assert.equal((await a.book.list()).length,0)
})
test('reject unpinned preview, closed view, stale preview and expired invitation',async t=>{
 const {a,b,calls,w}=await setup(t)
 const offer=await b.app.invite('other')
 await mustReject(a.open({pins}).app.preview(offer.invitation))
 const peek=await a.app.preview(offer.invitation)
 const current=calls.length
 await mustReject(peek.join('next',()=>false),'closed')
 assert.equal(calls.length,current)
 assert(Object.isFrozen(peek))
 w.advance(120)
 await mustReject(peek.join('next'),'previewAgain')
 w.advance(480)
 await mustReject(peek.join('next'),'expired')
 assert.equal(calls.length,current)
 assert.equal((await a.book.list()).length,0)
})
test('terminal keeps both book and status closed after the identity is locked in flight',async t=>{
 const {a,b}=await setup(t)
 const {host,guest}=await pair(a,b)
 await a.app.confirm(host.revision,guest.myCode)
 b.after(b.close)
 await mustReject(b.app.confirm(guest.revision,host.myCode),'closed')
 assert.equal(b.db.data.has(b.slot),false)
 await mustReject(b.app.status(),'closed')
})
test('wrong local key or ciphertext corruption cannot create a pin',async t=>{
 const {a,b}=await setup(t)
 const {host}=await pair(a,b)
 const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
 await mustReject(a.open({},{key}).app.status(),'storage')
 const first=a.db.data.get(a.journ)
 first.box[4]^=1
 await mustReject(a.app.resume(host.revision),'storage')
 await mustReject(a.app.status(),'storage')
 assert.equal(a.db.data.has(a.slot),false)
})
test('untrusted signed response cannot change prior steps or imply a missing decision',async t=>{
 const {a,b,calls}=await setup(t)
 await pair(a,b)
 const corruptions=[
  r=>{r.sig=r.sig.slice(1);return json(r)},
  (r,q,k)=>restamp(r,k,x=>{x.host=x.join}),
  (r,q,k)=>restamp(r,k,x=>{x.join=null}),
  (r,q,k)=>restamp(r,k,x=>{x.guest=x.offer}),
  (r,q,k)=>restamp(r,k,x=>{x.join.p.src=a.src}),
  (r,q,k)=>restamp(r,k,x=>{x.join.p.extra=1}),
  (r,q,k)=>restamp(r,k,x=>{x.offer.p.until++}),
  (r,q,k)=>json(stamp(k,'proof',{at:now()+61,for:ref(q),body:r.p.body})),
  (r,q,k)=>json(stamp(k,'proof',{at:now()-1,for:ref(q),body:r.p.body})),
  (r,q,k)=>json(stamp(k,'proof',{at:now(),for:ref(calls[0].q),body:r.p.body})),
  (r,q,k)=>restamp(r,k,x=>{x.extra=null}),
  r=>json(r).replace('{"p":','{"p":null,"p":'),
  r=>json(r)+'\n',
  ()=>'{'.repeat(7100)
 ]
 for(const modify of corruptions){
  const s=await state(a)
  a.modify(modify)
  await mustReject(a.app.resume(s.revision))
  assert.equal((await a.book.list()).length,0)
 }
 assert.equal((await a.app.resume((await state(a)).revision)).address,b.src)
})
test('signed status read limit does not take away the option to cancel',async t=>{
 const {a}=await setup(t)
 let x=await a.app.invite('new')
 for(let i=0;i<48;i++)x=await a.app.resume(x.revision)
 await mustReject(a.app.resume(x.revision),'reads')
 assert.equal((await a.app.cancel(x.revision)).cancelled,true)
})

test('browser gateway pins origin, verb, sender, content type and destination before forwarding',async t=>{
 const {gate,a,b,api,w}=await setup(t)
 const one=await api.query('meet.offer',a.src,a.signer),body=json(one)
 const remote=await api.query('meet.offer',b.src,b.signer)
 const foreign=await api.query('meet.join',b.src,b.signer,ref(one))
 const preview=json(await api.query('meet.preview',null,null,ref(remote)))
 for(const h of [{Origin:'null'},{Origin:pins.summit.url},{Origin:'https://example.org'},
  {'Sec-Fetch-Site':'cross-site'},{Cookie:'a=1'},{Authorization:'x'},
  {'Content-Type':'text/plain'},{'Content-Encoding':'gzip'},{'X-Agent-Link-Relay':'other'}]){
  assert.equal((await gate.raw(body,'link',h)).status,403)
 }
 for(const content of [body+' ',body+'\n',body.replace('{"p":','{"p":{},"p":'),'x'.repeat(1101),'{','{}']){
  assert.equal((await gate.raw(content)).status,400)
 }
 assert.equal((await gate.raw(body,'link',{'Content-Length':'1'})).status,400)
 assert.equal((await gate.raw(body,'link',{},endpoint+'?x=1')).status,403)
 assert.equal((await gate.raw(body,'link',{},endpoint.replace('https:','http:'))).status,404)
 assert.equal((await gate.raw(body,'link',{},endpoint,'PUT')).status,403)
 assert.equal((await gate.raw(body,'summit')).status,403)
 assert.equal((await gate.raw(json(remote),'link')).status,403)
 assert.equal((await gate.raw(json(foreign),'summit')).status,403)
 assert.equal((await gate.raw(preview,'link')).status,400)
 for(const kind of ['approve','send','cut','allow','meet.relay','constructor']){
  const q=stamp(a.me.signing,kind,{src:a.src,id:id(),at:now(),room:ref(remote)})
  assert.equal((await gate.raw(json(q),'summit')).status,400)
 }
 const q=await api.query('meet.join',a.src,a.signer,ref(remote))
 q.p.room='0'.repeat(64)
 assert.equal((await gate.raw(json(q),'summit')).status,403)
 const peer=gate.env.PEERS.summit
 for(const replace of [{key:w.pins.summit.key},{url:'https://example.org'},{binding:'CONNECT'}]){
  gate.env.PEERS.summit={...peer,...replace}
  assert.equal((await gate.raw(preview,'summit')).status,503)
 }
 gate.env.PEERS.summit=peer
 assert.equal(gate.sent.length,0)
 const r=await gate.raw(preview,'summit',{Referer:'https://example.org/','X-Extra':'x'})
 assert.equal(r.status,404)
 assert.equal(r.headers.get('Access-Control-Allow-Origin'),null)
 assert.equal(r.headers.get('Cache-Control'),'no-store')
 assert.equal(gate.sent.length,1)
 gate.env.SUMMIT.fetch=async()=>Response.redirect('https://example.org/')
 assert.equal((await gate.raw(preview,'summit')).status,502)
 gate.env.SELF='summit'
 assert.equal((await gate.raw(body)).status,404)
 gate.env.SELF='link'
 gate.limit()
 assert.equal((await gate.raw(body)).status,429)
 assert(!w.nodes.link.one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='introductions'"))
})
test('browser fetch has no credential, manual redirect, query or unbounded reply path',async t=>{
 const input='{"p":{}}'
 let mock
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.equal(url,'/v1/web-meet')
  assert.equal(options.body,input)
  assert.equal(options.headers['X-Agent-Link-Relay'],'summit')
  assert.equal(options.redirect,'error')
  assert.equal(options.credentials,'omit')
  assert.equal(options.referrer,'')
  assert.equal(options.cache,'no-store')
  return mock()
 })
 await mustReject(sendIntroduction('custom',input),'untrusted')
 await mustReject(sendIntroduction('link','x'.repeat(1101)),'untrusted')
 for(const [http,kind] of [[400,'refused'],[403,'refused'],[404,'gone'],[409,'conflict'],[429,'quota'],[500,'transport']]){
  mock=()=>Response.json({},{status:http})
  await mustReject(sendIntroduction('summit',input),kind)
 }
 mock=()=>new Response('ok')
 await mustReject(sendIntroduction('summit',input),'untrusted')
 mock=()=>Response.json({body:'a'.repeat(7001)})
 await mustReject(sendIntroduction('summit',input),'untrusted')
 mock=()=>Response.json({ok:true})
 assert.equal(await sendIntroduction('summit',input),'{"ok":true}')
})
test('expired while a final response is in transit, no late save and no implicit grant',async t=>{
 const {a,b,w}=await setup(t)
 const {host,guest}=await pair(a,b)
 await a.app.confirm(host.revision,guest.myCode)
 b.after(()=>w.advance(600))
 await mustReject(b.app.confirm(guest.revision,host.myCode),'expired')
 assert.equal((await b.book.list()).length,0)
 assert.equal((await b.app.status()).expired,true)
 assert.equal(b.db.data.size,0)
})
test('different contacts in otherwise valid records cannot form a pair',async t=>{
 const {a,b,api,agent}=await setup(t)
 const {host,guest}=await pair(a,b)
 const s=await a.app.confirm(host.revision,guest.myCode)
 await b.app.confirm(guest.revision,host.myCode)
 const z=await a.app.resume(s.revision)
 const c=await agent(0,identity('link')),d=await agent(1,identity('summit'))
 const u=await pair(c,d)
 await c.app.confirm(u.host.revision,u.guest.myCode)
 const y=await d.app.confirm(u.guest.revision,u.host.myCode)
 await mustReject(api.match(z.record,y.record,{host:z.myCode,guest:y.myCode}))
})
test('extractable or unrelated signing handles cannot open a room',async t=>{
 const {a,b,calls}=await setup(t)
 const key=await crypto.subtle.generateKey('Ed25519',true,['sign','verify'])
 await mustReject(a.open({signer:key.privateKey}).app.invite('lab'),'signer')
 await mustReject(a.open({signer:b.signer}).app.invite('lab'),'untrusted')
 assert.equal(calls.length,0)
 assert.equal(a.db.data.size,0)
})

function summitAdapter(w){
 const origin=pins.summit.url
 const sent=[]
 const media={fetch:async()=>new Response('static')}
 const env={SELF:'summit',SUMMIT_WEB:media,PEERS:{link:{...pins.link,binding:'P0'}},
  LIMIT:{limit:async()=>({success:true})},
  MESH:{idFromName:n=>n,get:n=>{assert.equal(n,'mail');return w.nodes.summit}},
  P0:{fetch:async req=>{
   assert.equal(req.url,pins.link.url+'/v1/meet')
   assert.equal(req.method,'POST')
   assert.equal(req.redirect,'manual')
   for(const h of ['Origin','Referer','Cookie','Authorization','CF-Connecting-IP','X-Extra']){
    assert.equal(req.headers.get(h),null)
   }
   sent.push(req.url)
   return w.nodes.link.fetch(req)
  }}}
 const raw=(body,home,extra={},url=origin+'/v1/web-meet')=>{
  const headers={'Origin':origin,'Sec-Fetch-Site':'same-origin','X-Agent-Link-Relay':home,
   'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body)),...extra}
  return gateway.fetch(new Request(url,{method:'POST',body,headers}),env)
 }
 async function transport(h,body){
  const r=await raw(body,h)
  if(r.status!==200)throw fail('http'+r.status)
  return r.text()
 }
 return {raw,env,sent,transport}
}

for(const home of ['link','summit'])test('two origin-bound browsers introduce from '+home+' without a grant',async t=>{
 const ctx=await setup(t),gate=summitAdapter(ctx.w)
 const right={...ctx.b,...ctx.b.open({transport:gate.transport})}
 const [a,b]=home==='link'?[ctx.a,right]:[right,ctx.a]
 const {host,guest}=await pair(a,b)
 assert.equal(guest.address,a.src)
 await mustReject(b.app.confirm(guest.revision,guest.myCode),'mismatch')
 assert.equal((await a.book.list()).length+(await b.book.list()).length,0)
 const c=await a.app.confirm(host.revision,guest.myCode)
 assert.equal(c.pin,undefined)
 const d=await b.app.confirm(guest.revision,host.myCode)
 const e=await a.app.resume(c.revision)
 const checked=await ctx.api.match(d.record,e.record,{host:host.myCode,guest:guest.myCode})
 assert.equal(checked.host.signatures+checked.guest.signatures,11)
 assert.equal((await a.open().book.list())[0].address,b.src)
 assert.equal((await b.open().book.list())[0].address,a.src)
 assert.equal(gate.sent.length,home==='link'?3:0)
 ctx.empty()
})

test('Summit browser refuses other origins, relay roles and unrelated operations',async t=>{
 const {a,b,api,w}=await setup(t)
 const {env,sent,raw}=summitAdapter(w)
 const l=await api.query('meet.offer',a.src,a.signer)
 const h=await api.query('meet.offer',b.src,b.signer)
 const preview=json(await api.query('meet.preview',null,null,ref(l)))
 const join=await api.query('meet.join',b.src,b.signer,ref(l))
 for(const change of [{Origin:pins.link.url},{Origin:'null'},{'Sec-Fetch-Site':'same-site'},
  {'X-Agent-Link-Relay':'P0'},{'Content-Type':'text/plain'},{Cookie:'session=x'},{Authorization:'x'}]){
  assert.equal((await raw(preview,'link',change)).status,403)
 }
 assert.equal((await raw(preview,'link',{},pins.link.url+'/v1/web-meet')).status,404)
 assert.equal((await raw(preview,'link',{},pins.summit.url+'/v1/web-meet?preview=1')).status,403)
 assert.equal((await raw(preview,'summit')).status,400)
 assert.equal((await raw(json(l),'summit')).status,403)
 assert.equal((await raw(json(h),'link')).status,403)
 assert.equal((await raw(json(join),'summit')).status,403)
 const bad=structuredClone(join)
 bad.p.id=id()
 assert.equal((await raw(json(bad),'link')).status,403)
 for(const kind of ['allow','send','cut','agent.reserve','meet.unknown','constructor']){
  const v=stamp(b.me.signing,kind,{src:b.src,at:now(),id:id(),room:ref(l)})
  assert.equal((await raw(json(v),'link')).status,400)
 }
 for(const body of [preview+' ',preview+'\n','{}','['+'0'.repeat(1200)+']']){
  assert.equal((await raw(body,'link')).status,400)
 }
 const peer=env.PEERS.link,ui=env.SUMMIT_WEB
 delete env.SUMMIT_WEB
 assert.equal((await raw(preview,'link')).status,404)
 env.SUMMIT_WEB=ui
 for(const wrong of [{key:w.pins.link.key},{url:'https://example.org'},{binding:'SUMMIT'}]){
  env.PEERS.link={...peer,...wrong}
  assert.equal((await raw(preview,'link')).status,503)
 }
 env.PEERS.link=peer
 assert.equal(sent.length,0)
 const r=await raw(preview,'link',{'X-Extra':'x','CF-Connecting-IP':'192.0.2.1'})
 assert.equal(r.status,404)
 assert.equal(r.headers.get('Access-Control-Allow-Origin'),null)
 assert.equal(sent.length,1)
 env.LIMIT.limit=async()=>({success:false})
 assert.equal((await raw(preview,'link')).status,429)
 assert.equal(sent.length,1)
})

test('a Summit cancellation prevents the guest from confirming an outstanding code',async t=>{
 const {a,b,w}=await setup(t)
 const gate=summitAdapter(w)
 const host={...b,...b.open({transport:gate.transport})}
 const {host:x,guest:y}=await pair(host,a)
 const cancelled=await host.app.cancel(x.revision)
 assert.equal(cancelled.cancelled,true)
 await mustReject(a.app.confirm(y.revision,x.myCode),'http404')
 assert.equal((await host.book.list()).length+(await a.book.list()).length,0)
})
