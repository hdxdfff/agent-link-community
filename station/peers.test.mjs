import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {id,keypair,now,stamp,check} from '../mesh/wire.mjs'
import {access,active,commandAllowed,proofInput} from './access.mjs'
import {reviewPair,features} from './pair-wire.mjs'
import {select} from './peers.mjs'
import {config} from './operator.mjs'
import service,{Relay} from './worker.mjs'
function setup(t){
 const pins={},nodes={}
 for(const name of ['lake','port']){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const sql={exec:(s,...args)=>({toArray:()=>db.prepare(s).all(...args)})}
  const r=nodes[name]=new Relay({storage:{sql,setAlarm:async()=>{},getAlarm:async()=>null}},
   {PEERS:{},SELF:name,PRIVATE_STATION:'1',ACCESS:{}})
  pins[name]={url:'https://al-'+name+'-5decc44cc5ae.'+name+'-testing.workers.dev',key:r.key.key}
 }
 nodes.lake.peers.port=pins.port
 nodes.port.peers.lake=pins.lake
 const view=reviewPair(pins)
 const card=(name,offset=0)=>{
  const subject=keypair(),box=keypair().key,at=now()+offset,uid=id()
  const src=['al38',name,subject.key,box].join(':')
  const q=stamp(subject,'contact.pair',{v:2,network:view.code,src,at,id:uid,until:at+1800})
  return ['ALC2',view.code,name,subject.key,box,at,uid,q.sig].join('.')
 }
 const req={cards:[card('lake'),card('port')],scope:'text',until:now()+600}
 return {nodes,pins,view,req,card}
}
test('operator review ignores local order and rejects unrelated pins or unexpected fields',t=>{
 const {pins,view}=setup(t)
 assert.equal(select(pins,['port','lake']).view.code,view.code)
 assert.equal(view.shared_namespace,false)
 assert.throws(()=>select(pins,['lake','lake']))
 for(const patch of [{key:pins.port.key},{url:pins.port.url},{url:pins.lake.url+'/'},{same:1},
    {url:'http://127.0.0.1'},{url:pins.lake.url+'@example.invalid'}]){
  assert.throws(()=>reviewPair({...pins,lake:{...pins.lake,...patch}}))
 }
})
test('both signs of a station check bind the complete pin set and the fresh challenge',async t=>{
 const {nodes,pins,view}=setup(t)
 const nonce=id(),url=pins.lake.url+'/v1/station?pair='+view.code+'&nonce='+nonce
 const r=nodes.lake
 const target={...r.env,MESH:{get:()=>r,idFromName:n=>n},LIMIT:{limit:async()=>({success:true})}}
 const res=await service.fetch(new Request(url),target)
 assert.equal(res.status,200)
 const p=check(await res.json(),pins.lake.key,'station.pair','v name at network nonce features')
 assert.deepEqual([p.name,p.features,p.v,p.nonce,p.network],['lake',features,1,nonce,view.code])
 for(const bad of [url+'&next=abc',url.replace('nonce','other'),url.replace(nonce,'1')]){
  assert.equal((await service.fetch(new Request(bad),target)).status,400)
 }
 assert.equal((await service.fetch(new Request(url,{headers:{Origin:pins.lake.url}}),target)).status,400)
 assert.equal((await service.fetch(new Request(pins.lake.url+'/v1/book'),target)).status,404)
 target.PEERS.port={...pins.port,key:keypair().key}
 assert.equal((await service.fetch(new Request(url),target)).status,404)
 assert.equal((await service.fetch(new Request(url),{...target,LIMIT:{limit:async()=>({success:false})}})).status,429)
})
test('private deployment starts closed. An admission never installs a grant',t=>{
 const {nodes,pins,req}=setup(t)
 const opts={private:true,name:'lake',names:true,worker:'local',...pins.lake,peers:{}}
 const c=config(opts)
 assert.equal(c.vars.PRIVATE_STATION,'1')
 assert.deepEqual(c.vars.ACCESS,{})
 const acl=access(pins,req)
 assert.equal(acl.code,access(pins,{...req,cards:[...req.cards].reverse()}).code)
 const [src,dst]=acl.addresses
 const packet={p:{kind:'allow',src,dst,mask:1,until:acl.until}}
 const r=nodes.lake
 assert.throws(()=>r.command(packet))
 r.env.ACCESS=acl
 assert.throws(()=>r.permit(src,dst,'text'))
 assert.throws(()=>r.hop({q:{p:{kind:'hop',op:'probe'}},msg:{p:{src,dst:'another'}}}))
 commandAllowed(acl,packet)
 for(const edit of [{src:dst},{dst:'other'},{mask:12},{mask:2},{mask:0},{mask:15},{kind:'agent.book'},{until:acl.until+1}]){
  assert.throws(()=>commandAllowed(acl,{p:{...packet.p,...edit}}))
 }
 for(const stopped of [{...acl,until:now()},{...acl,blocked:true}]){
  assert.throws(()=>active(stopped,src,dst))
  assert.throws(()=>commandAllowed(stopped,packet))
  commandAllowed(stopped,{p:{src,dst,kind:'cut'}})
 }
})
test('operator admission binds both signed cards, lifetime and exact scope',t=>{
 const {pins,req,card}=setup(t),[a,b]=req.cards
 for(const extra of [{cards:[a,a]},{cards:[a,card('port',-1801)]},{cards:[a,card('port',70)]},
    {cards:[a,b.replace('.port.','.lake.')]},{cards:[a,b+'x']},{cards:[b,a.replace('ALC2','ALC1')]},
    {until:now()-1},{scope:'admin'},{until:now()+90000},{other:true}]){
  assert.throws(()=>access(pins,{...req,...extra}))
 }
 const a1=access(pins,req),a2=access(pins,{...req,scope:'checksum'})
 assert.notEqual(a1.code,a2.code)
 assert.notEqual(a1.code,access(pins,{...req,until:req.until-1}).code)
 assert.throws(()=>active(a2,...a2.addresses,1))
 active(a2,...a2.addresses,12)
})

test('damaged profile, changed pins or an open-mode downgrade cannot reuse an approval',t=>{
 const {pins,req}=setup(t)
 const acl=access(pins,req)
 const s={private:true,names:true,name:'lake',worker:'local',...pins.lake,peers:{port:pins.port},access:acl}
 assert.deepEqual(config(s).vars.ACCESS,acl)
 for(const fields of [{private:false},{private:undefined},{names:false},{peers:{}},
  {peers:{port:{...pins.port,key:keypair().key}}},{access:{...acl,scope:'both'}},
  {access:{...acl,until:acl.until+1}},{access:{...acl,blocked:0}},{tests:['a']}]){
  assert.throws(()=>config({...s,...fields}))
 }
})
test('private policy check only reports the exact code to a fresh challenge',async t=>{
 const {nodes,pins,req,view}=setup(t)
 const n=nodes.lake
 const acl=access(pins,req)
 const nonce=id(),url=pins.lake.url+'/v1/station?pair='+view.code+'&nonce='+nonce
 const verify=async code=>{
  const proof=proofInput(view.code,nonce,code)
  const r=await n.fetch(new Request(url+'&proof='+proof))
  const text=await r.text()
  for(const privateField of [acl.code,...acl.addresses,...req.cards])assert(!text.includes(privateField))
  const p=check(JSON.parse(text),pins.lake.key,'station.policy','v name network at nonce proof state')
  assert.equal(p.proof,proof)
  assert.equal(p.nonce,nonce)
  return p.state
 }
 assert.equal(await verify(acl.code),'unconfirmed')
 n.env.ACCESS=acl
 assert.equal(await verify(acl.code),'eligible')
 assert.equal(await verify('0'.repeat(64)),'unconfirmed')
 n.env.ACCESS.blocked=true
 assert.equal(await verify(acl.code),'blocked')
 n.env.ACCESS={...acl,blocked:false,until:now()}
 assert.equal(await verify(acl.code),'expired')
})

test('post-closure checks require the caller, original pair and retention window and are read only', t=>{
 const {nodes,view}=setup(t),r=nodes.lake
 const a=keypair(),b=keypair()
 const addr=(n,k)=>['al38',n,k.key,keypair().key].join(':')
 const src=addr('lake',a),dst=addr('port',b)
 r.env.ACCESS={addresses:[src,dst],network:view.code,until:now()+960,scope:'text',code:'d'.repeat(64),blocked:true}
 const original={src,dst,id:id(),at:now(),target:id(),sent:now()-240,tag:'f'.repeat(64),network:view.code,side:'out'}
 const get=(edit={},key=a)=>r.command(stamp(key,'station.lookup',{...original,...edit}))
 assert.throws(()=>get())
 r.db('INSERT INTO grants VALUES(?,?,?,?,?)',src,dst,6,0,0)
 const record=get()
 const p=check(record,r.key.key,'station.storage','v network at query revision result')
 assert.equal(p.result,'absent')
 assert.equal(p.revision,6)
 assert.throws(()=>get({},b))
 for(const patch of [{target:original.id},{side:'queue'},{network:'0'.repeat(64)},{tag:'x'},
  {sent:now()-90},{sent:now()-86400},{src:dst,dst:src},{src:addr('lake',keypair())},
  {id:'a'},{at:now()-120},{target:'y'},{other:true}]){
  assert.throws(()=>get(patch))
 }
 assert.equal(r.one('SELECT count(*) n FROM mail').n,0)
 assert.equal(r.one('SELECT count(*) n FROM cmds').n,0)
 assert.equal(r.one('SELECT count(*) n FROM station_refusals').n,0)
})
test('expired window can sign one refusal but never accept a replay after policy replacement',async t=>{
 const {nodes,view}=setup(t),r=nodes.lake
 const a=keypair(),b=keypair(),src=['al38','lake',a.key,keypair().key].join(':'),dst=['al38','port',b.key,keypair().key].join(':')
 r.env.ACCESS={addresses:[src,dst],network:view.code,until:now()-1,scope:'text',code:'e'.repeat(64),blocked:false}
 const values={src,dst,at:now(),id:id(),type:'text',parent:'',body:'a'.repeat(64)}
 const q=stamp(a,'send',values)
 const first=await r.command(q)
 assert.equal(first.p.reason,'expired')
 assert.equal(first.p.issuer,'home')
 assert.throws(()=>r.command(stamp(b,'send',values)))
 assert.throws(()=>r.command(stamp(a,'send',{...values,body:'b'.repeat(64)})))
 r.env.ACCESS={...r.env.ACCESS,until:now()+600}
 assert.deepEqual(await r.command(q),first)
 assert.equal(r.one('SELECT count(*) n FROM station_refusals').n,1)
 assert.equal(r.one('SELECT count(*) n FROM mail').n,0)
})
