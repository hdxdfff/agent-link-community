import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {identity} from '../mesh/sdk.mjs'
import {stamp,now,id,proof} from '../mesh/wire.mjs'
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
