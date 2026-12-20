import {test} from 'node:test'
import assert from 'node:assert/strict'
import {world} from '../joint/fixture.mjs'
import {client,identity} from '../mesh/agent.mjs'
import {stamp,ref,id,now,check} from '../mesh/wire.mjs'
import exposed from './worker.mjs'
import {authorizeListener,nativeRequest,listenProfile,changedGrant} from './listen.mjs'

async function setup(t,scope=['text']){
 const w=world(t)
 const [me,peer]=w.agents,[inbox,out]=w.mailbox,h=w.nodes.cedar
 const list=[]
 h.ctx.getWebSockets=tag=>list.filter(x=>!x.code&&(!tag||x.native))
 const grant=await inbox.allow(peer.address,scope,1)
 await out.allow(me.address,scope,1)
 function ticket(fields={},owner=me){
  return stamp(owner.signing,'listen.open',{id:id(),src:me.address,dst:peer.address,at:now(),
   rev:grant.rev,mask:grant.mask,until:grant.until,span:300,relay:h.key.key,...fields})
 }
 const request=(q=ticket(),extra={},path='')=>new Request(w.pins.cedar.url+'/v1/listen'+path,{
  headers:{'Upgrade':'websocket','Sec-WebSocket-Protocol':listenProfile.protocol,
   'X-Agent-Link-Listen':typeof q==='string'?q:JSON.stringify(q),...extra}})
 function open(q=ticket()){
  const {attachment,ready}=authorizeListener(h,request(q))
  const ws={frames:[ready],native:true,data:attachment,
   send(s){this.frames.push(s)},close(code){this.code=code},
   serializeAttachment(v){this.data=structuredClone(v)},
   deserializeAttachment(){return structuredClone(this.data)}}
  list.push(ws)
  return ws
 }
 const verify=(s,kind)=>check(JSON.parse(s),h.key.key,kind,'for seq until at')
 return {...w,me,peer,inbox,out,h,grant,ticket,request,open,verify,list}
}

test('listen upgrade is native, narrow, subject to limits and has no browser fallback',async t=>{
 const {h,request,ticket}=await setup(t)
 let calls=0
 const env={...h.env,LIMIT:{async limit(){calls++;return {success:false}}}}
 for(const req of [request(ticket(),{Origin:'https://cedar.trial.workers.dev'}),
       request(ticket(),{'Sec-WebSocket-Protocol':'other'}),
       request(ticket(),{'Sec-Fetch-Site':'same-origin'}),request(ticket(),{},'?name=123'),
       request(ticket(),{'Content-Length':'123'}),request('x'.repeat(1300))]){
  assert.ok(!nativeRequest(req))
  assert.equal((await exposed.fetch(req,env)).status,403)
 }
 assert.equal(calls,0)
 assert.equal((await exposed.fetch(request(),env)).status,429)
 assert.equal(calls,1)
})
test('bound to issuer, relay, contact, exact permission and thirty-second nonce window',async t=>{
 const {ticket,request,h,open,grant,peer,me}=await setup(t)
 for(const bad of [{src:peer.address},{dst:me.address},{rev:grant.rev+1},{mask:12},
   {relay:peer.homeKey},{until:grant.until-1},{span:901},{span:9},{extra:1},
   {at:now()-30},{at:now()+31},{dst:identity('pine').address}]){
  assert.throws(()=>open(ticket(bad)))
 }
 const forged=ticket()
 forged.p.span=500
 assert.throws(()=>open(forged))
 assert.throws(()=>open(ticket({},peer)))
 const q=ticket()
 const noncanonical='{"sig":"A",'+JSON.stringify(q).slice(1)
 assert.throws(()=>authorizeListener(h,request(noncanonical)))
 open(q)
 assert.throws(()=>open(q),{status:409})
})
test('new contact message only, no automatic read, no duplicates or message fields',async t=>{
 const w=await setup(t),{open,me,peer,verify,ticket,out,h,transport,pins,inbox}=w
 const q=ticket(),ws=open(q)
 const start=verify(ws.frames[0],'listen.ready')
 assert.equal(start.for,ref(q))
 assert.equal(start.seq,0)
 h.signal(me.address)
 const second=client(identity('pine'),transport,pins)
 await second.allow(me.address)
 await inbox.allow(second.address)
 await second.submit(second.prepare(me.address,'text','not for this listener'))
 assert.equal(ws.frames.length,1)
 const packet=out.prepare(me.address,'text','incoming notice')
 const {data}=await out.submit(packet)
 assert.equal(data.state,'delivered')
 const put=w.sent.find(x=>x.q?.p.op==='put'&&x.msg.p.id===data.id)
 h.hop(put)
 assert.equal(ws.frames.length,2)
 const hint=verify(ws.frames[1],'listen.hint')
 assert.equal(hint.seq,1)
 assert.equal(hint.for,ref(q))
 for(const sensitive of [packet.p.id,me.address,peer.address,'incoming notice',packet.p.body]){
  assert.ok(!ws.frames.join().includes(sensitive))
 }
 assert.equal((await inbox.inbox(peer.address)).length,1)
 assert.equal((await out.status(me.address,data.id)).data.state,'delivered')
 await inbox.read(peer.address,data.id)
 await inbox.submit(inbox.prepare(peer.address,'text','outgoing'))
 assert.equal(ws.frames.length,2)
 assert.equal(w.providers.length,0)
})
test('revocation closes only the relevant listener, regrant does not reactivate it',async t=>{
 const {open,h,me,peer,ticket,inbox,out,verify}=await setup(t)
 const a=open()
 await inbox.cut(peer.address)
 assert.equal(a.code,4103)
 assert.throws(()=>open())
 const fresh=await inbox.allow(peer.address,['text'],1)
 const b=open(ticket(fresh))
 changedGrant(h,me.address,peer.address,2)  // previous reply was delayed
 assert.equal(b.code,undefined)
 await out.submit(out.prepare(me.address,'text','next interval'))
 assert.equal(a.frames.length,2)
 assert.equal(verify(a.frames[1],'listen.end').seq,1)
 assert.equal(verify(b.frames.at(-1),'listen.hint').seq,1)
})
test('one identity cannot exhaust the service, normal browser sockets remain usable',async t=>{
 const {open,h,me,list,advance}=await setup(t)
 const browser={native:false,frames:[],deserializeAttachment:()=>({src:me.address,until:now()+50}),
  send(x){this.frames.push(x)}}
 list.push(browser)
 for(let i=0;i<4;i++)open()
 assert.throws(()=>open(),{status:429})
 h.signal(me.address)
 assert.deepEqual(browser.frames,['sync'])
 advance(301)
 await h.alarm()
 assert.deepEqual(list.slice(1).map(x=>x.code),[4101,4101,4101,4101])
 open()
})
test('no sends allowed on native socket, no new consent from a peer or broader mask',async t=>{
 const {open,h,me,peer,inbox,out}=await setup(t)
 const ws=open()
 h.webSocketMessage(ws,'{"action":"run"}')
 assert.equal(ws.code,4003)
 await inbox.allow(peer.address,['text','request','result'],1)
 assert.throws(()=>open())
 await out.cut(me.address)
 assert.equal(h.one('SELECT count(*) n FROM mail').n,0)
})
test('grant expiration and per-connection signal cap are enforced at notification time',async t=>{
 const {open,ticket,out,me,advance}=await setup(t)
 const a=open(ticket({span:10}))
 const b=open()
 b.data.seq=32
 advance(10)
 await out.submit(out.prepare(me.address,'text','last'))
 assert.equal(a.code,4101)
 assert.equal(b.code,4101)
 assert.equal(a.frames.length,1)
 assert.equal(b.frames.length,1)
})
test('bad hint delivery never drops the accepted envelope',async t=>{
 const {open,out,me,inbox,peer}=await setup(t)
 const a=open()
 a.send=()=>{throw Error('gone')}
 const q=await out.submit(out.prepare(me.address,'text','still accepted'))
 assert.equal(q.data.state,'delivered')
 assert.equal(a.code,4100)
 assert.equal((await inbox.inbox(peer.address))[0].id,q.data.id)
})
