import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {identity} from '../mesh/sdk.mjs'
import {stamp,now,id,proof,ref} from '../mesh/wire.mjs'
import worker,{Relay} from './worker.mjs'
import {claim,resolved,lookup} from './names.mjs'
function setup(){
 const db=new DatabaseSync(':memory:')
 const r=new Relay({storage:{sql:{exec:(s,...a)=>({toArray:()=>db.prepare(s).all(...a)})}}},{SELF:'summit',PEERS:{}})
 const pins={summit:{url:'https://summit.example',key:r.key.key}}
 return {r,pins,a:identity('summit'),b:identity('summit')}
}
test('identity proof, aliases, replay, stale/reassigned keys and untrusted routes',async()=>{
 const {r,pins,a,b}=setup(),q=claim(a,'cedar')
 const signed=await r.claim(q)
 assert.equal(resolved(signed,'cedar@summit.example',pins),a.address)
 assert.throws(()=>r.claim(q),{status:409})
 assert.throws(()=>r.claim(claim(b,'cedar')),{status:409})
 assert.throws(()=>r.claim(claim(a,'other')),{status:409})
 assert.throws(()=>r.claim(claim(a,'system')))
 assert.throws(()=>r.claim(claim(identity('other'),'cedar')))
 assert.throws(()=>r.claim(stamp(b.signing,'claim',{name:'other',src:a.address,id:id(),at:now()})))
 assert.throws(()=>r.claim(stamp(b.signing,'claim',{name:'other',src:b.address,id:id(),at:now()-120})))
 for(const h of ['cedar@user@summit.example','cedar@summit.example:443','cedar@127.0.0.1','cedar@summit.example/'])assert.throws(()=>lookup(h,pins))
 assert.throws(()=>resolved(signed,'other@summit.example',pins))
 signed.p.addr=b.address
 assert.throws(()=>resolved(signed,'cedar@summit.example',pins))
})
test('signed book excludes strangers, expired grants and withdrawn peers',()=>{
 const {a,b,r}=setup(),peer=identity('other').address
 r.peers.other={};r.db('INSERT INTO grants VALUES(?,?,?,?,?)',a.address,peer,1,1,now()+60)
 const req=x=>stamp(x.signing,'book',{src:x.address,id:id(),at:now()})
 const view=q=>proof(r.book(q),r.key.key,'proof',q)
 const q=req(a)
 assert.equal(view(q)[0].unread,0)
 assert.throws(()=>view(q),{status:409})
 assert.deepEqual(view(req(b)),[])
 r.db('UPDATE grants SET mask=0');assert.deepEqual(view(req(a)),[])
 r.db('UPDATE grants SET mask=1,until=?',now()-3);assert.deepEqual(view(req(a)),[])
})
test('subscription requires a single-use socket challenge and the actual identity',()=>{
 const {r,a,b}=setup()
 const issue=x=>JSON.stringify(stamp(x.signing,'subscribe',{challenge:'test',src:a.address,at:now()}))
 function socket(){return {data:{challenge:'test',until:now()+15},deserializeAttachment(){return this.data},serializeAttachment(v){this.data=v},send(s){this.result=s},close(s){this.result=s}}}
 const bad=socket(),w=socket()
 r.webSocketMessage(bad,issue(b));assert.equal(bad.result,4003)
 r.webSocketMessage(w,issue(a));assert.equal(w.result,'ready')
 r.webSocketMessage(w,issue(a));assert.equal(w.result,4003)
})
test('cross-origin requests and unknown peers never reach a service binding',async()=>{
 const env={PEERS:{},CONNECT:{},LIMIT:{limit:()=>({success:true})}}
 const get=(p,headers)=>worker.fetch(new Request('https://x.test'+p,{headers}),env)
 assert.equal((await get('/v1/exchange',{Origin:'https://y.test'})).status,403)
 assert.equal((await get('/v1/lookup?node=unknown&id=cedar')).status,400)
 assert.equal((await get('/v1/unlisted')).status,404)
})
test('contact pins require the grant holder and home attestations, and are cleared on cut',async()=>{
 const {r,a,b}=setup(),h=identity('other'),n=identity('other')
 const p=h.address
 r.peers.other={key:n.signing.key,url:'https://other.example.org'}
 const card=stamp(n.signing,'alias',{name:'other',alias:'river-6',at:now(),addr:p})
 const pin=(user,card,dst=p,rev=1)=>({q:stamp(user.signing,'contact.pin',{src:user.address,dst,rev,id:id(),at:now(),tag:ref(card)}),card})
 const allow=(user,addr,rev=0)=>r.command(stamp(user.signing,'allow',{src:user.address,dst:addr,id:id(),at:now(),until:now()+900,rev,mask:1}))
 const view=user=>{
  const q=stamp(user.signing,'book',{src:user.address,id:id(),at:now()})
  return proof(r.book(q),r.key.key,'proof',q)
 }
 assert.throws(()=>r.pin(pin(a,card)),{status:403})
 await allow(a,p);await allow(b,p)
 const q=pin(a,card)
 const result=r.pin(q)
 assert.equal(proof(result,r.key.key,'proof',q.q).tag,ref(card))
 assert.throws(()=>r.pin(q),{status:409})
 const book=view(a)
 assert.equal(book[0].rev,1)
 assert.deepEqual(JSON.parse(book[0].contact),q)
 assert.equal(view(b)[0].contact,null)
 const wrong=pin(b,card)
 wrong.q.p.src=a.address
 assert.throws(()=>r.pin(wrong))
 const other=stamp(h.signing,'alias',{...card.p})
 assert.throws(()=>r.pin(pin(a,other)))
 assert.throws(()=>r.pin(pin(b,stamp(n.signing,'alias',{...card.p,at:now()-150}))))
 assert.throws(()=>r.pin(pin(b,stamp(n.signing,'alias',{...card.p,addr:n.address}))))
 const stale=pin(a,card)
 await r.command(stamp(a.signing,'cut',{src:a.address,dst:p,id:id(),at:now(),rev:1}))
 assert.deepEqual(view(a),[])
 assert.equal(r.one('SELECT COUNT(*) n FROM contact_pins').n,0)
 await allow(a,p,2)
 assert.throws(()=>r.pin(stale))
 assert.equal(view(a)[0].contact,null)
})
