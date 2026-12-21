import test from 'node:test'
import assert from 'node:assert/strict'
import {world} from '../joint/fixture.mjs'
import {identity} from '../mesh/agent.mjs'
import {stamp,now,id,ref,proof} from '../mesh/wire.mjs'
import gateway from './worker.mjs'
import pins from './pins.json' with {type:'json'}

function fixture(t,i=0){
 const w=world(t,{cardHomes:true})
 const host=w.agents[i],guest=w.agents[1-i]
 const name=i?'summit':'link', other=i?'link':'summit'
 const base=pins[name].url+'/v1/meet'
 const relay=()=>w.nodes[name]
 let allowed=true
 const env={SELF:name,LIMIT:{limit:async()=>({success:allowed})},
  MESH:{idFromName:n=>n,get:()=>relay()}}
 function raw(body,headers={},url=base){
  return gateway.fetch(new Request(url,{method:'POST',body,
   headers:{'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body)),...headers}}),env)
 }
 async function act(q,status=200){
  const response=await raw(JSON.stringify(q))
  assert.equal(response.status,status)
  assert.equal(response.headers.get('Cache-Control'),'no-store')
  const data=await response.json()
  if(status!==200){assert.deepEqual(data,{error:'refused'});return}
  return proof(data,w.pins[name].key,'proof',q)
 }
 function cmd(me,verb,fields={}){
  return stamp(me.signing,'meet.'+verb,{src:me.address,at:now(),id:id(),...fields})
 }
 const offer=cmd(host,'offer',{until:now()+600})
 const room=ref(offer)
 const preview=()=>({p:{id:id(),kind:'meet.preview',at:now(),room}})
 const join=cmd(guest,'join',{room})
 const yes=me=>cmd(me,'confirm',{room,join:ref(join)})
 const stop=me=>cmd(me,'cancel',{room})
 const read=me=>cmd(me,'view',{room})
 const empty=()=>{
  assert.equal(w.sent.length+w.providers.length,0)
  for(const node of Object.values(w.nodes)){
   for(const table of ['grants','mail','contact_pins','aliases','cmds']){
    assert.equal(node.one('SELECT count(*) n FROM '+table).n,0)
   }
  }
 }
 return {w,cmd,act,raw,host,guest,other,offer,room,preview,join,yes,read,stop,relay,empty,base,deny:()=>{allowed=false}}
}

for(const i of [0,1])test('two independent approvals, no grants on '+['Link','Summit'][i],async t=>{
 const {w,act,host,guest,offer,preview,join,yes,stop,read,empty}=fixture(t,i)
 let state={offer,join:null,host:null,guest:null}
 assert.deepEqual(await act(offer),state)
 assert.deepEqual(await act(preview()),{offer})
 await act(read(guest),403)
 w.start()
 state.join=join
 assert.deepEqual(await act(join),state)
 await act(preview(),404)
 await act(join,409)
 state.guest=yes(guest)
 assert.deepEqual(await act(state.guest),state)
 await act(state.guest,409)
 await act(yes(guest),409)
 w.advance(11)
 w.start()
 assert.deepEqual(await act(read(host)),state)
 state.host=yes(host)
 assert.deepEqual(await act(state.host),state)
 assert.deepEqual(await act(read(guest)),state)
 await act(stop(host),409)
 empty()
})
test('role binding, altered signature, field smuggling, impersonation, wrong identity',async t=>{
 const {act,host,guest,other,offer,room,cmd,preview,join,yes,read,stop,empty}=fixture(t)
 const third=identity(other)
 await act(cmd(guest,'offer',{until:now()+600}),403)
 await act(cmd(host,'offer',{until:now()+601}),400)
 await act({...offer,p:{...offer.p,id:id()}},403)
 await act(cmd(host,'offer',{until:now()+600,mask:15}),400)
 await act(offer)
 await act(cmd(host,'join',{room}),403)
 await act(cmd(third,'join',{room,src:guest.address}),403)
 await act(cmd(guest,'join',{room,body:'call a tool'}),400)
 await act({...preview(),sig:offer.sig},400)
 await act(yes(host),409)
 await act(join)
 for(const q of [read(third),yes(third),stop(third)])await act(q,403)
 await act(cmd(guest,'confirm',{room,join:ref(offer)}),409)
 await act(cmd(guest,'confirm',{room,join:ref(join),id:offer.p.id}),409)
 await act(cmd(host,'confirm',{room,join:ref(join),label:'trusted'}),400)
 await act(yes(host))
 empty()
})
test('competing joins and conflicting terminal changes serialize',async t=>{
 const {raw,act,cmd,offer,join,room,other,stop,host,guest,yes,empty}=fixture(t)
 await act(offer)
 const competitor=cmd(identity(other),'join',{room})
 const sends=async(...qs)=>(await Promise.all(qs.map(q=>raw(JSON.stringify(q))))).map(x=>x.status)
 assert.deepEqual(await sends(join,competitor),[200,409])
 await act(yes(host))
 assert.deepEqual(await sends(stop(host),yes(guest)),[200,404])
 empty()
})
test('either side can cancel before completion and erase data, no replay',async t=>{
 const {act,offer,join,room,host,guest,yes,read,stop,preview,relay,empty}=fixture(t)
 await act(offer)
 await act(join)
 await act(yes(host))
 assert.deepEqual(await act(stop(guest)),{cancelled:true,room})
 assert.equal(relay().one('SELECT data FROM introductions').data,null)
 for(const q of [read(guest),preview(),yes(guest),stop(host)])await act(q,404)
 await act(offer,409)
 empty()
})
test('expired invitation unavailable even before alarm and purged on wake',async t=>{
 const {act,offer,w,host,read,preview,relay,empty}=fixture(t)
 await act(offer)
 w.advance(600)
 await act(preview(),404)
 await act(read(host),404)
 await relay().alarm()
 assert.equal(relay().one('SELECT data FROM introductions').data,null)
 w.advance(86400)
 await relay().alarm()
 assert.equal(relay().one('SELECT count(*) n FROM introductions').n,0)
 await act(offer,400)
 empty()
})
test('bounded participant reads, replay fence and cancellation independent of polling',async t=>{
 const {act,offer,host,guest,join,read,stop,cmd,empty}=fixture(t)
 await act(offer)
 await act(cmd(host,'offer',{until:now()+600}),409)
 const q=read(host)
 await act(q)
 await act(q,409)
 for(let i=0;i<47;i++)await act(read(host))
 await act(read(host),429)
 await act(join)
 await act(read(guest))
 await act(stop(host))
 empty()
})
test('daily issuance quotas survive cancellation without recording IP or address in clear',async t=>{
 const {act,host,cmd,relay,w,empty}=fixture(t)
 async function use(me,status){
  const q=cmd(me,'offer',{until:now()+600})
  await act(q,status)
  if(!status)await act(cmd(me,'cancel',{room:ref(q)}))
 }
 for(let j=0;j<6;j++)await use(host)
 await use(host,429)
 for(let j=0;j<10;j++)await use(identity('link'))
 await use(identity('link'),429)
 const rows=JSON.stringify(relay().db('SELECT * FROM introductions'))
 assert.ok(!rows.includes('local')&&!rows.includes(host.address))
 w.advance(86402)
 await use(host)
 empty()
})
test('gateway requires a pinned origin, strict native JSON and a bounded body',async t=>{
 const {raw,base,offer,relay,deny,empty}=fixture(t)
 const body=JSON.stringify(offer)
 for(const extra of [{Origin:pins.link.url},{'Content-Encoding':'gzip'},{'Content-Length':'0'},
  {'Content-Length':'1101'},{'Content-Type':'text/plain'}]){
  assert.equal((await raw(body,extra)).status,400)
 }
 assert.equal((await raw(body,{},base+'?log=0')).status,400)
 assert.equal((await raw(body,{},base.replace('https://','http://'))).status,404)
 for(const x of ['{}','null','bad',' '+body,body.replace('{"p":','{"p":{},"p":')])
  assert.equal((await raw(x)).status,400)
 deny()
 assert.equal((await raw(body)).status,429)
 assert.equal(relay().one("SELECT 1 FROM sqlite_master WHERE name='introductions'"),undefined)
 empty()
})

test('advertise only on the pinned authority',async ()=>{
 for(const name of ['link','summit']){
  const path='/.well-known/agent-link.json',env={SELF:name,PEERS:{}}
  const profile=async u=>(await(await gateway.fetch(new Request(u+path),env)).json()).meet
  assert.deepEqual(await profile(pins[name].url),{version:1,lifetime:600,bilateral:true,mask:0})
  assert.equal(await profile('https://unrelated.invalid'),null)
 }
})
