import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {sign} from 'node:crypto'
import {raw,keypair,id,stamp,ref,now} from '../federation/wire.mjs'
import {Names,origin as aud} from './worker.mjs'
import {sign as offer} from '../open48/protocol.mjs'
function init(){
 const db=new DatabaseSync(':memory:')
 const names=new Names({storage:{sql:{exec:(q,...a)=>({toArray:()=>db.prepare(q).all(...a)})}}})
 const run=(op,body)=>{db.exec('BEGIN');try{const v=names.apply(op,body,now(),'test');db.exec('COMMIT');return v}catch(e){db.exec('ROLLBACK');throw e}}
 run.db=names;return run
}
function user(name,root=keypair()){
 const k=keypair()
 const msg=(op,data)=>stamp(k,op+'50',{at:now(),aud,nonce:id(),name,...data})
 const a='al49.'+k.key+'.'+keypair().key
 const card=a+'.'+sign(null,Buffer.from(a),{key:Buffer.from(k.secret,'base64url'),type:'pkcs8',format:'der'}).toString('base64url')
 return {k,root,name,act:(op,target,fields={})=>({msg:msg(op,{...(target?{target:target.k.key}:{}),...fields})}),
  bind(prior=''){const m=msg('enroll',{card,prior,root:root.key});return {msg:m,recovery:stamp(root,'bind50',{digest:ref(m),aud})}}}
}
test('invitation counters belong only to the verified owner and count a new direction once',()=>{
 const run=init(),a=user('alice'),b=user('bobby')
 for(const x of [a,b])run('enroll',x.bind())
 const mine=x=>run('list',x.act('list')).invitationWindow
 const start=mine(a)
 assert.deepEqual(start,{limit:20,remaining:20,resetAt:0,observedAt:start.observedAt})
 const before=now()
 const incoming=run('invite',a.act('invite',b))
 assert.equal(incoming.invitationWindow,undefined)
 const first=mine(a)
 assert.equal(first.remaining,19)
 assert.ok(first.resetAt>=before+86401&&first.resetAt<=now()+86401)
 assert.equal(mine(b).remaining,20)
 run('invite',a.act('invite',b))
 run('drop',a.act('drop',b))
 const again=mine(a)
 assert.equal(again.remaining,19)
 assert.equal(again.resetAt,first.resetAt)
 assert.equal(run('find',b.act('find',undefined,{name:a.name})).invitationWindow,undefined)
 assert.throws(()=>run('list',b.act('list',undefined,{name:a.name})),{status:403})
 assert.throws(()=>run('list',a.act('list',b)))
 const replay=a.act('list')
 run('list',replay)
 assert.throws(()=>run('list',replay),{status:409})
 const rotated=user(a.name,a.root)
 run('enroll',rotated.bind(a.k.key))
 assert.throws(()=>run('list',a.act('list')),{status:403})
})
test('full invitation window has a precise boundary, no extension and no effect on existing links',()=>{
 const run=init(),a=user('alice'),b=user('bobby'),c=user('carol')
 for(const x of [a,b,c])run('enroll',x.bind())
 for(let i=0;i<20;i++){
  run('invite',a.act('invite',b))
  if(i!==19)run('drop',a.act('drop',b))
 }
 const check=()=>run('list',a.act('list')).invitationWindow
 const last=check()
 assert.equal(last.remaining,0)
 assert.equal(run('invite',a.act('invite',b)).sent,true)
 assert.throws(()=>run('invite',a.act('invite',c)),e=>e.status===429&&e.retryAfter===last.resetAt-e.observedAt)
 assert.equal(check().resetAt,last.resetAt)
 assert.equal(run('list',c.act('list')).people.length,0)
 assert.ok(run('invite',b.act('invite',a)).epoch)
 const t=now()
 run.db.sql('UPDATE rates SET expiry=? WHERE bucket=?',t,'invite/'+a.k.key)
 // Match the strict expiry < t comparison of all existing rate buckets.
 assert.equal(run.db.apply('list',a.act('list'),t,'test').invitationWindow.resetAt,t+1)
 const fresh=run.db.apply('list',a.act('list'),t+1,'test').invitationWindow
 assert.deepEqual(fresh,{limit:20,remaining:20,resetAt:0,observedAt:t+1})
 assert.equal(run.db.apply('invite',a.act('invite',c),t+1,'test').sent,true)
})
test('only owner window exhaustion carries a private retry delay over HTTP',async()=>{
 const run=init(),a=user('alice'),b=user('bobby')
 for(const x of [a,b])run('enroll',x.bind())
 const names=run.db
 names.db.getAlarm=async()=>1
 names.db.transactionSync=f=>{
  names.sql('BEGIN')
  try{const v=f();names.sql('COMMIT');return v}
  catch(e){names.sql('ROLLBACK');throw e}
 }
 const post=(op,body)=>names.fetch(new Request(aud+'/v1/'+op,{method:'POST',body:JSON.stringify(body)}))
 const call=()=>post('invite',a.act('invite',b))
 const unsigned=await post('list',{})
 assert.equal(unsigned.status,400)
 assert.equal((await unsigned.json()).invitationWindow,undefined)
 const other=await post('list',b.act('list',undefined,{name:a.name}))
 assert.equal(other.status,403)
 assert.equal((await other.json()).invitationWindow,undefined)
 for(let i=0;i<48;i++)names.sql('INSERT INTO edges VALUES(?,?,?,NULL)','external'+i,b.k.key,id())
 const full=await call()
 assert.equal(full.status,429)
 assert.equal(full.headers.get('Retry-After'),null)
 assert.equal(full.headers.get('AgentLink-Limit'),null)
 assert.equal(run('list',a.act('list')).invitationWindow.remaining,20)
 names.sql('DELETE FROM edges')
 const expiry=now()+900
 names.sql('INSERT INTO rates VALUES(?,?,?)','invite/'+a.k.key,expiry,20)
 const before=now()
 const blocked=await call(),seconds=Number(blocked.headers.get('Retry-After'))
 assert.equal(blocked.status,429)
 assert.deepEqual(await blocked.json(),{error:'rejected'})
 assert.equal(blocked.headers.get('AgentLink-Limit'),'invitation')
 assert.equal(blocked.headers.get('Cache-Control'),'no-store')
 assert.ok(seconds>=expiry+1-now()&&seconds<=expiry+1-before)
 const status=await post('list',a.act('list'))
 assert.equal(status.status,200)
 assert.equal(status.headers.get('Cache-Control'),'no-store')
 const page=await status.json()
 assert.deepEqual(page.people,[])
 assert.equal(page.invitationWindow.resetAt,expiry+1)
 assert.equal(page.invitationWindow.remaining,0)
})
test('rotating the device retains the name but invalidates old sessions and inbound grants',()=>{
 const run=init(),a=user('alice'),b=user('bobby')
 const body=a.bind()
 run('enroll',body);run('enroll',b.bind())
 assert.throws(()=>run('enroll',body))
 assert.throws(()=>run('enroll',user('alice').bind(a.k.key)))
 assert.throws(()=>run('list',user('alice').act('list')))
 assert.equal(run('invite',a.act('invite',b)).epoch,'')
 const service=offer(a.k,'publish',{label:'sealed50-bytes',peer:b.k.key,until:now()+900,limit:3,listed:0})
 const share=()=>({...a.act('share',b,{offer:ref(service)}),service})
 assert.throws(()=>run('share',share()))
 const {epoch}=run('invite',b.act('invite',a));assert.ok(epoch)
 run('share',share())
 assert.equal(run('list',b.act('list')).people[0].service.sig,service.sig)
 run('drop',a.act('drop',b))
 assert.equal(run('list',b.act('list')).people.length,0)
 run('invite',a.act('invite',b))
 assert.notEqual(run('invite',b.act('invite',a)).epoch,epoch)
 const next=user('alice',a.root)
 run('enroll',next.bind(a.k.key))
 assert.throws(()=>run('pair',a.act('pair',b)))
 assert.throws(()=>run('enroll',a.bind()))
 assert.equal(run('list',next.act('list')).people.length,0)
 assert.equal(run('list',b.act('list')).people.length,0)
})
test('unshare is pinned to owner, peer, signed offer and exact friendship lifetime',()=>{
 const run=init(),a=user('alice'),b=user('bobby'),c=user('clemy')
 for(const x of [a,b,c])run('enroll',x.bind())
 const pair=()=>{run('invite',a.act('invite',b));return run('invite',b.act('invite',a)).epoch}
 const epoch=pair()
 const grant=()=>offer(a.k,'publish',{label:'sealed50-bytes',peer:b.k.key,until:now()+900,limit:3,listed:0})
 const original=grant(),next=grant()
 const share=s=>({...a.act('share',b,{offer:ref(s)}),service:s})
 const visible=()=>run('list',b.act('list')).people[0].service
 const retract=(s,args={})=>a.act('unshare',b,{epoch,offer:ref(s),...args})
 const runRetire=m=>run('unshare',m)
 const before=share(original)
 run('share',share(original))
 const other=c.act('unshare',b,{epoch,offer:ref(original)})
 assert.equal(runRetire(other).changed,false)
 assert.equal(visible().sig,original.sig)
 run('share',share(original)) // a different signer cannot poison this offer
 for(const args of [{epoch:''},{offer:ref(original).toUpperCase()+'!'},{name:'bobby'}])
  assert.throws(()=>runRetire(retract(original,args)))
 const bad=retract(original);bad.msg.p.offer=ref(next)
 assert.throws(()=>runRetire(bad))
 const m=retract(original)
 assert.deepEqual(runRetire(m),{request:ref(m.msg),retired:ref(original),changed:true})
 assert.throws(()=>runRetire(m))
 assert.equal(visible(),null)
 assert.equal(runRetire(retract(original)).changed,false)
 assert.throws(()=>run('share',before)) // delayed pre-withdrawal share
 run('share',share(next))
 assert.equal(runRetire(retract(original)).changed,false)
 assert.equal(visible().sig,next.sig)
 const stale=retract(next)
 run('drop',a.act('drop',b))
 const fresh=pair()
 assert.notEqual(fresh,epoch)
 run('share',share(next))
 assert.equal(runRetire(stale).changed,false)
 assert.equal(visible().sig,next.sig)
 assert.equal(runRetire(retract(next,{epoch:fresh})).changed,true)
 assert.equal(visible(),null)
 assert.equal(run('pair',a.act('pair',b)).epoch,fresh)
})
test('registered names bind exact keys, audiences and signatures',()=>{
 const run=init(),alice=user('alice'),b=user('bobby')
 run('enroll',alice.bind())
 assert.throws(()=>run('enroll',user('admin').bind()))
 const forged=b.act('find',null,{name:'alice'});forged.msg.p.aud='wrong'
 assert.throws(()=>run('find',forged))
 const fake=b.bind();fake.recovery=alice.bind().recovery
 assert.throws(()=>run('enroll',fake))
 assert.equal(run('find',b.act('find',null,{name:'alice'})).entry.msg.p.key,alice.k.key)
})
test('linked device needs a primary signature, carries no grant power, and is revoked at read and send',()=>{
 const run=init(),a=user('alpha'),b=user('bravo'),g=user('alpha')
 run('enroll',a.bind());run('enroll',b.bind());run('invite',a.act('invite',b))
 const {epoch}=run('invite',b.act('invite',a))
 const code=id().slice(0,12),card=g.bind().msg.p.card
 const ask=()=>g.act('history',b,{epoch,after:0})
 assert.throws(()=>run('history',ask()))
 run('join',g.act('join',null,{code,card}))
 assert.throws(()=>run('preview',b.act('preview',null,{code})))
 assert.equal(run('preview',a.act('preview',null,{code})).card,card)
 assert.throws(()=>run('attach',g.act('attach',null,{code,card,until:now()+600})))
 run('attach',a.act('attach',null,{code,card,until:now()+600}))
 assert.throws(()=>run('drop',g.act('drop',b)))
 const {roster}=run('history',ask())
 const boxes=JSON.stringify([a.k.key,b.k.key,g.k.key].sort().map(s=>[s,'a'.repeat(80)]))
 const send=()=>g.act('line',b,{sender:a.k.key,epoch,boxes,roster})
 const draft=send(),ack=run('line',draft)
 assert.equal(run('line',draft).id,ack.id)
 assert.equal(run('history',ask()).lines.length,1)
 assert.equal(run('history',b.act('history',a,{epoch,after:0})).lines.length,1)
 assert.throws(()=>run('history',g.act('history',b,{epoch:'changed',after:0})))
 run('unpair',a.act('unpair',g))
 assert.throws(()=>run('history',ask()))
 assert.throws(()=>run('line',send()))
 assert.throws(()=>run('line',a.act('line',b,{sender:a.k.key,epoch,boxes,roster})))
 run('drop',b.act('drop',a))
 assert.throws(()=>run('history',a.act('history',b,{epoch,after:0})))
})
test('recovery invalidates pending device codes',()=>{
 const run=init(),a=user('alpha'),g=user('alpha'),next=user('alpha',a.root)
 run('enroll',a.bind())
 const code=id().slice(0,12),card=g.bind().msg.p.card
 run('join',g.act('join',null,{code,card}))
 run('enroll',next.bind(a.k.key))
 assert.throws(()=>run('preview',next.act('preview',null,{code})))
})
import {wake,accept,watchAuth,notify} from './live.mjs'
function fixture(){
 const run=init(),a=user('alice'),b=user('bobby'),g=user('bobby'),c=user('carol')
 for(const x of [a,b,c])run('enroll',x.bind())
 run('invite',a.act('invite',b))
 const {epoch}=run('invite',b.act('invite',a))
 function link(){
  const code=id().slice(0,12),card=g.bind().msg.p.card
  run('join',g.act('join',null,{card,code}))
  run('attach',b.act('attach',null,{card,code,until:now()+1200}))
 }
 const sync=(x,y=a)=>run('sync',x.act('sync',y,{epoch,after:0}))
 const line=(state=sync(a,b))=>{
  const {roster,devices}=state
  const keys=[a.k.key,b.k.key,...devices.map(x=>x.p.card.split('.')[1])].sort()
  const boxes=JSON.stringify(keys.map(k=>[k,'a'.repeat(88)]))
  return a.act('line',b,{sender:a.k.key,epoch,roster,boxes})
 }
 const send=()=>run('line',line()).id
 const ack=(x,items,stage='opened',y=a)=>run('confirm',x.act('confirm',y,{epoch,items,stage}))
 const inbox=x=>run('inbox',x.act('inbox')).inbox
 return {run,a,b,g,c,epoch,link,line,send,ack,sync,inbox}
}
test('invalidations require a single-use signed upgrade from a current device and never disclose message data',()=>{
 const {run,a,b,g,c,link,line,epoch,send}=fixture()
 const pre=send()
 const live=x=>run('live',x.act('live'))
 assert.throws(()=>live(g))
 const event=a.act('live'),auth='AgentLink '+Buffer.from(JSON.stringify(event.msg)).toString('base64url')
 const req=new Request('https://example.test/v1/live',{headers:{authorization:auth,upgrade:'websocket'}})
 assert.throws(()=>watchAuth(new Request(req.url)))
 assert.deepEqual(watchAuth(req),event)
 const alice=run('live',event)
 assert.throws(()=>run('live',event))
 const bogus=b.act('live',null,{name:a.name});assert.throws(()=>run('live',bogus))
 const sockets=[]
 const ctx={getWebSockets:tag=>sockets.filter(s=>!s.closed&&s.tags.includes(tag)),acceptWebSocket:(ws,tags)=>{sockets.push(ws);ws.tags=tags}}
 const db={ctx,one:(q,...args)=>run.db.one(q,...args)}
 function socket(who){
  const ws={sent:[],close(code){this.closed=code},send(x){this.sent.push(x)},serializeAttachment(v){this.v=v},deserializeAttachment(){return this.v}}
  accept(db,who,ws)
  return ws
 }
 const old=socket(alice),A=socket(live(a)),B=socket(live(b)),C=socket(live(c))
 assert.equal(old.closed,4001)
 link()
 const G=socket(live(g)),m=line()
 const accepted=run('line',m)
 notify(db,'line',m.msg.p,accepted)
 notify(db,'line',m.msg.p,run('line',m))
 for(const s of [A,B,G])assert.deepEqual(s.sent,['ready','chat'])
 assert.deepEqual(C.sent,['ready'])
 const receipt=(from,stage)=>{
  const attempt=from.act('confirm',a,{epoch,items:accepted.id,stage})
  notify(db,'confirm',attempt.msg.p,run('confirm',attempt))
 }
 receipt(g,'opened')
 assert.deepEqual(B.sent,['ready','chat'])
 receipt(g,'shown')
 receipt(g,'shown')
 assert.deepEqual(A.sent,['ready','chat','receipt','receipt'])
 assert.deepEqual(B.sent,['ready','chat','receipt'])
 assert.deepEqual(G.sent,['ready','chat'])
 assert.deepEqual(C.sent,['ready'])
 const shown=items=>{
  const att=b.act('confirm',a,{epoch,items,stage:'shown'})
  const result=run('confirm',att)
  assert.deepEqual(JSON.parse(JSON.stringify(result)),{changed:true})
  notify(db,'confirm',att.msg.p,result)
 }
 shown(pre)
 assert.deepEqual(G.sent,['ready','chat'])
 shown(send())
 assert.deepEqual(G.sent,['ready','chat','receipt'])
 assert.deepEqual(B.sent,['ready','chat','receipt'])
 assert.deepEqual(C.sent,['ready'])
 run('unpair',b.act('unpair',g));wake(db,b.k.key,'devices')
 assert.equal(G.closed,4003);assert.throws(()=>live(g))
 run('enroll',user(a.name,a.root).bind(a.k.key));wake(db,a.k.key,'contacts')
 assert.equal(A.closed,4003)
})
test('receipts bind direction and exact message IDs, are atomic, idempotent, and monotonic',()=>{
 const {a,b,c,send,ack,sync}=fixture()
 const x=send(),y=send()
 for(const bad of [()=>ack(a,x,'shown',b),()=>ack(b,x,'running'),()=>ack(c,x),()=>ack(b,x+','+x),()=>ack(b,x+','+'a'.repeat(64))])assert.throws(bad)
 assert.equal(sync(a,b).proofs.length,0)
 assert.ok(ack(b,x+','+y).changed);assert.equal(ack(b,y).changed,false)
 assert.ok(ack(b,x,'shown').changed);assert.equal(ack(b,x).changed,false)
 assert.deepEqual(sync(a,b).proofs.map(p=>[p.id,p.msg.p.stage]),[[x,'shown'],[y,'opened']])
})
test('linked-device cutoffs also protect metadata on re-link and restrict which messages may be acknowledged',()=>{
 const {run,a,b,g,link,send,ack,sync,inbox}=fixture()
 const before=send()
 link()
 assert.equal(sync(g).lines.length,0);assert.throws(()=>ack(g,before))
 const after=send()
 assert.ok(ack(g,after).changed)
 assert.equal(sync(a,b).proofs[0].cert.p.key,b.k.key)
 assert.equal(inbox(a).length,0);assert.equal(inbox(b).length,2);assert.equal(inbox(g).length,1)
 run('unpair',b.act('unpair',g))
 assert.throws(()=>inbox(g));assert.throws(()=>ack(g,after,'shown'))
 link()
 assert.equal(inbox(g).length,0);assert.equal(sync(g).proofs.length,0)
 assert.throws(()=>ack(g,after))
 send();assert.equal(inbox(g).length,1);assert.equal(sync(g).lines.length,1)
 run('drop',a.act('drop',b))
 assert.equal(inbox(g).length,0);assert.equal(inbox(b).length,0)
 assert.equal(run.db.one('SELECT count(*) n FROM proofs52').n,0)
})
test('a full thread prunes corresponding unread hints and receipts together',()=>{
 const {a,b,send,inbox,ack,run,sync,line}=fixture()
 ack(b,send())
 // Keep the roster fixed while testing pruning, without issuing one read per write.
 const state=sync(a,b)
 for(let i=0;i<100;i++)run('line',line(state))
 assert.equal(inbox(b).length,100)
 assert.equal(run.db.one('SELECT count(*) n FROM proofs52').n,0)
})

test('display hints follow the exact signed order, roster and cutoff, with no proof or message contents in the inbox',()=>{
 const {run,a,b,g,c,link,send,ack,inbox,sync}=fixture()
 const pre=send()
 link()
 const head=send(),tail=send()
 const flags=x=>inbox(x).map(o=>o.shown??false)
 assert.throws(()=>ack(g,pre,'shown'))
 assert.throws(()=>ack(c,head,'shown'))
 ack(b,pre,'shown')
 ack(g,head,'opened')
 assert.deepEqual(flags(g),[false,false])
 ack(g,tail,'shown')
 assert.deepEqual(flags(b),[true,false,true])
 assert.deepEqual(flags(g),[false,true])
 assert.deepEqual(flags(a),[]);assert.deepEqual(flags(c),[])
 assert.deepEqual(Object.keys(inbox(b)[1]).sort(),['epoch','seq'])
 assert.deepEqual(Object.keys(inbox(b)[2]).sort(),['epoch','seq','shown'])
 assert.equal(sync(b).lines.length,3)
 ack(b,head,'shown')
 assert.deepEqual(flags(g),[true,true])
 run('unpair',b.act('unpair',g))
 assert.throws(()=>inbox(g))
 link()
 assert.deepEqual(inbox(g),[])
 assert.deepEqual(flags(b),[true,true,true])
 send()
 assert.deepEqual(flags(g),[false])
 run('drop',b.act('drop',a))
 assert.deepEqual(inbox(b),[]);assert.deepEqual(inbox(g),[])
})

test('repeated sync reads one encrypted page, reauthorizes, expires and observes every receipt',()=>{
 const {a,b,c,run,epoch,send,ack,sync}=fixture()
 const id=send()
 const db=run.db
 const original=db.sql
 let scans=0
 db.sql=(q,...args)=>{
  if(q.includes('FROM messages m')&&q.includes('LEFT JOIN proofs52'))scans++
  return original(q,...args)
 }
 const first=sync(a,b)
 assert.equal(first.lines.length,1)
 first.lines[0].seq=-1
 for(let i=0;i<10;i++)assert.ok(sync(b,a).lines[0].seq>0)
 assert.equal(scans,1)
 assert.throws(()=>run('sync',c.act('sync',a,{epoch,after:0})))
 const req=a.act('sync',b,{epoch,after:0})
 run('sync',req)
 assert.throws(()=>run('sync',req),{status:409})
 ack(b,id)
 assert.equal(sync(a,b).proofs[0].id,id)
 assert.equal(scans,2)
 const {seq}=sync(b,a).lines[0]
 assert.equal(run('sync',a.act('sync',b,{epoch,after:seq})).lines.length,0)
 db.history28.get(epoch).until=now()
 assert.equal(sync(a,b).proofs.length,1)
 assert.equal(scans,3)
 run('drop',b.act('drop',a))
 assert.throws(()=>sync(a,b))
})
test('validity does not rely on an expiry sweep or a successful prior transaction',()=>{
 const run=init(),a=user('alice')
 run('enroll',a.bind())
 const db=run.db,t=now()
 db.nextSweep=t+600
 db.rate('short',t,1,1)
 assert.throws(()=>db.rate('short',t+1,1,1),{status:429})
 db.rate('short',t+2,1,1)
 assert.equal(db.one('SELECT n FROM rates WHERE bucket=?','short').n,1)
})
test('storage exhaustion returns a retryable error with no account details',async()=>{
 const worker=(await import('./worker.mjs')).default
 const env={LIMIT:{limit:async()=>({success:true})},NAMES:{idFromName:()=>1,get:()=>({fetch:async()=>{throw Error('Exceeded rows read private diagnostic')}})}}
 const response=await worker.fetch(new Request(aud+'/v1/list',{method:'POST',body:'{}',headers:{'Content-Type':'application/json','Content-Length':'2'}}),env)
 assert.equal(response.status,503)
 assert.equal(response.headers.get('Retry-After'),'300')
 assert.deepEqual(await response.json(),{error:'service_unavailable'})
})
test('conditional sync keeps fresh authority, updates proofs and survives cache loss',()=>{
 const {run,a,b,g,c,epoch,link,send,ack,sync}=fixture()
 const pull=(x,y,tag='')=>run('sync',{...x.act('sync',y,{epoch,after:0}),syncTag:tag})
 const id=send()
 for(let n=0;n<11;n++)send()
 const full=pull(a,b),tag=full.syncTag
 assert.match(tag,/^[0-9a-f]{64}$/)
 assert.equal(full.lines.length,12)
 assert.equal(sync(a,b).syncTag,undefined)
 assert.equal(pull(a,b,'nonsense').lines.length,12)
 run.db.history28.clear()
 const small=pull(a,b,tag)
 assert.deepEqual(small.lines,[])
 assert.equal(small.unchanged,true)
 assert.deepEqual(small.remote,full.remote)
 console.log('sync29 bytes',Buffer.byteLength(JSON.stringify(full)),Buffer.byteLength(JSON.stringify(small)))
 assert.ok(JSON.stringify(small).length<JSON.stringify(full).length/2)
 assert.throws(()=>pull(c,b,tag))
 const replay={...a.act('sync',b,{epoch,after:0}),syncTag:tag}
 run('sync',replay)
 assert.throws(()=>run('sync',replay),{status:409})
 ack(b,id)
 const receipt=pull(a,b,tag)
 assert.notEqual(receipt.syncTag,tag)
 assert.equal(receipt.proofs[0].id,id)
 link()
 assert.equal(pull(a,b,receipt.syncTag).devices.length,1)
 assert.equal(pull(g,a,receipt.syncTag).lines.length,0)
 send()
 assert.equal(pull(a,b,receipt.syncTag).lines.length,13)
 run('drop',b.act('drop',a))
 assert.throws(()=>pull(a,b,tag))
})
test('all routine expiry deletes use indexed ranges even with no expired records',()=>{
 const {db}=init()
 for(const [table,column] of [['seen','expiry'],['rates','expiry'],['linked','expires'],['pairings','expires'],['messages','expires']]){
  const plan=db.sql('EXPLAIN QUERY PLAN DELETE FROM '+table+' WHERE '+column+'<?',now())
  assert.ok(plan.some(r=>r.detail.startsWith('SEARCH '+table+' USING')),JSON.stringify(plan))
 }
})
