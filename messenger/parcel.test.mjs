import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {world} from '../joint/fixture.mjs'
import {identity} from '../mesh/agent.mjs'
import {stamp,now,id,hash,ref,proof} from '../mesh/wire.mjs'
import gateway from './worker.mjs'
import pins from './pins.json' with {type:'json'}
import {inspect,room,sealCode,lifetime,transferLimit} from './parcel-wire.mjs'
import {prune} from './parcel-worker.mjs'

function setup(t){
 const w=world(t,{cardHomes:true}),url=pins.link.url+'/v1/parcel'
 const relay=()=>w.nodes.link
 let allowed=true
 const env={SELF:'link',LIMIT:{limit:async()=>({success:allowed})},
  MESH:{idFromName:n=>n,get:()=>relay()}}
 const raw=(body,headers={},base=url)=>gateway.fetch(new Request(base,{method:'POST',body,
  headers:{'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body)),...headers}}),env)
 async function act(command,status=200){
  const response=await raw(JSON.stringify(command))
  assert.equal(response.status,status,command.q.p.action)
  assert.equal(response.headers.get('Cache-Control'),'no-store')
  const data=await response.json()
  if(status===200){
   assert.ok(Buffer.byteLength(JSON.stringify(data))<=transferLimit)
   const result=proof(data,w.pins.link.key,'proof',command.q)
   if(result.state)inspect(result.state,command.offer)
   return result
  }
  assert.deepEqual(data,{error:'refused'})
 }
 const agents=w.agents
 function pair(){
  const slot=room(hash(id())),code=hash(id())
  const packet=()=>JSON.stringify({format:'agentlink.proof-share.1',ephemeral:randomBytes(32).toString('base64url'),
   nonce:randomBytes(24).toString('base64url'),body:randomBytes(90128).toString('base64url')})
  const files=[packet(),packet()]
  const make=(i,kind,body)=>stamp(agents[i].signing,'parcel.'+kind,{src:agents[i].address,at:now(),id:id(),slot,...body})
  const cuts=agents.map((me,i)=>{
   const query=stamp(me.signing,'cut',{src:me.address,dst:agents[1-i].address,id:id(),rev:1,at:now()})
   const receipt=w.nodes[i?'summit':'link'].reply(query,{rev:2,mask:0,until:0})
   return {format:'agentlink.revoke.1',query,receipt}
  })
  const intent=(i,changes={})=>make(i,'intent',{dst:agents[1-i].address,role:i?'owner':'requester',revision:1,
   file:hash(files[i]),binding:hash(id()),cut:ref(cuts[i].receipt),until:now()+lifetime,...changes})
  const offers=[intent(0),intent(1)]
  const fields=i=>({offer:ref(offers[i]),other:ref(offers[1-i])})
  const ack=(i,changes={})=>make(i,'accepted',{...fields(i),code,...changes})
  const cmd=(i,action,opts={})=>{
   const offer=opts.offer||offers[i]
   const match=opts.match||(action==='confirm'?ack(i):null)
   const boot=['join','stop'].includes(action)
   const q=make(i,'exchange',{action,offer:ref(offer),other:boot?'':ref(offers[1-i]),
    receipt:match?ref(match):'',...opts.q})
   return {q,offer,parcel:action==='put'?files[i]:null,match,cut:boot?cuts[i]:null}
  }
  const step=(i,s,status=200,opts)=>act(cmd(i,s,opts),status)
  const join=async()=>{await step(0,'join');await step(1,'join')}
  const both=async()=>{await join();await step(0,'put');await step(1,'put')}
  return {cmd,step,join,both,ack,intent,files,offers,slot}
 }
 function grant(mask=0,rev=2){
  relay().db('INSERT OR REPLACE INTO grants VALUES (?,?,?,?,?)',...w.addresses,rev,mask,mask?now()+120:0)
 }
 const noMail=()=>{
  assert.equal(w.sent.length+w.providers.length,0)
  for(const n of Object.values(w.nodes))for(const table of ['mail','cmds','aliases','contact_pins']){
   assert.equal(n.one('SELECT count(*) n FROM '+table).n,0)
  }
 }
 const stored=()=>relay().one('SELECT state,lfile,sfile FROM proof_relay')
 return {w,relay,grant,pair,stored,noMail,act,raw,url,deny:()=>{allowed=false}}
}

for(const i of [0,1])test('staggered bilateral delivery, lost replies and restarts, first at '+i,async t=>{
 const {grant,w,pair,stored,noMail,relay}=setup(t)
 grant()
 const {step,files,offers}=pair(),j=1-i
 w.advance(122)
 assert.equal(inspect((await step(i,'join')).state,offers[i]).phase,'waiting')
 for(const verb of ['put','get','confirm'])await step(i,verb,409)
 assert.equal(stored().lfile,null)
 w.start()
 w.advance(35)
 await step(j,'join')
 await step(i,'put')
 await step(i,'put')
 await step(j,'get',409)
 await step(j,'put')
 w.start()
 await step(j,'confirm',409)
 assert.equal((await step(j,'get')).body,files[i])
 await step(i,'confirm',409)
 await step(j,'confirm')
 await step(j,'get',409)
 w.advance(300)
 w.start()
 const {state,body}=await step(i,'get')
 assert.equal(body,files[j])
 assert.equal(inspect(state,offers[i]).phase,'available')
 assert.equal(state.linkMatch,null)
 assert.equal(state.summitMatch,null)
 assert.equal(inspect((await step(j,'join')).state,offers[j]).phase,'accepted')
 const result=await step(i,'confirm')
 assert.equal(result.body,null)
 assert.equal(inspect(result.state,offers[i]).phase,'complete')
 for(const v of ['get','confirm','put','stop'])await step(i,v,409)
 w.start()
 assert.equal(sealCode((await step(j,'join')).state),sealCode(result.state))
 assert.equal(stored().lfile,null)
 assert.equal(stored().sfile,null)
 assert.deepEqual({...relay().one('SELECT mask,rev,until FROM grants')},{mask:0,rev:2,until:0})
 noMail()
})
test('both closures must be authentic, current Link revision is enforced for both',async t=>{
 const {grant,pair,act,noMail}=setup(t),{step,cmd,intent}=pair()
 await step(0,'join',403)
 grant(1,1)
 await step(1,'join',403)
 grant(0,4)
 await step(0,'join',403)
 grant()
 const fake=cmd(1,'join')
 fake.cut.receipt={...fake.cut.receipt,sig:fake.cut.query.sig}
 await act(fake,403)
 const fresh=pair()
 await fresh.join()
 grant(1,3)
 for(const i of [0,1])await fresh.step(i,'put',403)
 grant(0,4)
 await fresh.step(1,'put',403)
 await fresh.step(0,'stop')
 noMail()
})
test('refuse packet substitution, duplicate or stale requests and role changes',async t=>{
 const {grant,pair,act,w,noMail}=setup(t)
 grant()
 const {step,cmd,intent,files,offers}=pair()
 const first=cmd(0,'join')
 const intruder=identity('link')
 await act({...first,q:stamp(intruder.signing,'parcel.exchange',{...first.q.p})},403)
 await act({...first,trigger:'model'},400)
 await act({...first,parcel:files[0]},400)
 await act(first)
 await act(first,409)
 await step(0,'join',409,{offer:intent(0)})
 await step(1,'join',400,{offer:intent(1,{role:'requester'})})
 await step(1,'join',400,{offer:intent(1,{file:offers[0].p.file})})
 const stale=cmd(1,'join')
 w.advance(61)
 await act(stale,410)
 await step(1,'join')
 await step(0,'put',409,{q:{other:hash(id())}})
 await act({...cmd(1,'put'),parcel:files[0]},400)
 await step(0,'put')
 await step(1,'put')
 await step(0,'get')
 await step(1,'get')
 await step(1,'confirm')
 await step(0,'confirm',400,{match:pair().ack(0)})
 const mismatch=cmd(0,'confirm').match
 const ack=stamp(w.agents[0].signing,'parcel.accepted',{...mismatch.p,code:hash(id())})
 await step(0,'confirm',409,{match:ack})
 await step(0,'confirm')
 noMail()
})

test('stop before first join and after delivery, stale requests cannot restore either',async t=>{
 const {grant,w,pair,stored,noMail}=setup(t)
 grant()
 const p=pair()
 await p.both()
 await p.step(0,'get')
 await p.step(0,'confirm')
 assert.equal((await p.step(1,'stop')).stopped,true)
 assert.deepEqual({...stored()},{state:null,lfile:null,sfile:null})
 w.start()
 await p.step(1,'get',410)
 const second=pair()
 const [a,b]=await Promise.all([second.step(0,'stop'),second.step(1,'join',410)])
 assert.equal(a.stopped,true)
 assert.equal(b,undefined)
 await second.step(0,'join',410)
 noMail()
})
test('deadline is enforced between alarms, then files and bounded tombstone are cleared',async t=>{
 const {grant,w,pair,stored,relay}=setup(t)
 grant()
 const {both,step}=pair()
 await both()
 w.advance(lifetime-1)
 await step(1,'get')
 w.advance(1)
 await step(0,'get',410)
 await relay().alarm()
 assert.deepEqual({...stored()},{state:null,lfile:null,sfile:null})
 w.advance(86400)
 prune(relay())
 assert.equal(stored(),undefined)
 await step(0,'join',410)
})
test('command cap reserves stop and new room cap survives restart',async t=>{
 const {grant,w,pair}=setup(t)
 grant()
 const p=pair()
 for(let n=0;n<48;n++)await p.step(1,'join')
 await p.step(1,'join',429)
 await p.step(1,'stop')
 for(let n=0;n<5;n++)await pair().step(1,'join')
 w.start()
 await pair().step(1,'join',429)
 w.advance(86401)
 await pair().step(1,'join')
})
test('bounded native POST only on the selected home',async t=>{
 const {grant,pair,raw,url,deny,noMail}=setup(t)
 grant()
 const valid=JSON.stringify(pair().cmd(0,'join'))
 for(const h of [{Origin:'https://example.org'},{'Content-Type':'text/plain'},
  {'Content-Encoding':'gzip'},{'Content-Length':'128001'},{'Content-Length':'5'}]){
  assert.equal((await raw(valid,h)).status,400)
 }
 for(const v of [valid+' ',valid.replace('{"q":','{"q":null,"q":'),'\ufeff'+valid]){
  assert.equal((await raw(v)).status,400)
 }
 assert.equal((await raw(valid,{},url+'?file=a')).status,400)
 assert.equal((await raw(valid,{},pins.summit.url+'/v1/parcel')).status,404)
 deny()
 assert.equal((await raw(valid)).status,429)
 noMail()
})
