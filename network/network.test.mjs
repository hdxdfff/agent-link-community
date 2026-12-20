import {Registry} from './registry.mjs'
import {PilotNode,Study} from './study.mjs'
import {issue,identity,now,nonce,command,expected,fingerprint,model} from './wire.mjs'
import {verifyRecord} from './client.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
function mem(){
 const db=new DatabaseSync(':memory:'),map=new Map()
 return {sql:{exec:(s,...p)=>({toArray:()=>db.prepare(s).all(...p)})},
  get:k=>structuredClone(map.get(k)),put:(k,v)=>map.set(k,structuredClone(v)),list:({prefix})=>new Map([...map].filter(([k])=>k.startsWith(prefix))),
  setAlarm:()=>{},getAlarm:()=>1,deleteAlarm:()=>{},transactionSync:f=>f()}
}
function desk(){
 const storage=mem(),hub=new Registry({storage}),site=hub.k.pub
 const make=()=>{
  const k=identity(),u=identity()
  const build=(op,data={})=>command(k,u,site,op,data)
  const run=(...args)=>JSON.parse(hub.transact(build(...args)).p.data)
  const join=()=>run('join',{owner:u.pub,expires:now()+7200,listed:0})
  const allow=(peer,service='checksum',quota=2,revision=0)=>run('allow',{peer,service,expires:now()+3600,quota,revision})
  return {k,u,pub:k.pub,build,run,join,allow}
 }
 const a=make(),b=make(),c=make()
 a.join();b.join();c.join()
 const send=()=>a.run('send',{peer:b.pub,input:nonce(),service:'checksum'})
 return {a,b,c,send,hub,storage}
}
test('operator signature, peer consent and default deny',()=>{
 const {a,b,c,send,hub}=desk()
 assert.throws(send,{status:403});a.allow(b.pub)
 assert.throws(send,{status:403})
 const fake=b.build('allow',{peer:a.pub,expires:now()+60,quota:1,revision:0,service:'checksum'})
 fake.approval=issue(c.u,fake.p).sig;assert.throws(()=>hub.transact(fake),{status:403})
 b.allow(a.pub);send();assert.equal(c.run('inbox').length,0)
 assert.throws(()=>a.run('send',{peer:b.pub,service:'incident',input:'replay'}),{status:403})
})
test('revoke invalidates pending and reapproval cannot resurrect',()=>{
 const {a,b,send}=desk();a.allow(b.pub);b.allow(a.pub)
 const {id}=send()
 b.run('permit',{id})
 b.run('cut',{peer:a.pub,revision:1})
 assert.throws(()=>b.run('permit',{id}))
 assert.throws(()=>b.allow(a.pub),{status:409})
 b.allow(a.pub,'checksum',2,2)
 assert.equal(b.run('inbox').length,0)
})
test('tampering, stale and replay reads rejected, replay write idempotent after restart',()=>{
 const {a,b,hub,storage}=desk();a.allow(b.pub);b.allow(a.pub)
 const m=a.build('send',{peer:b.pub,input:nonce(),service:'checksum'}),r=hub.transact(m)
 const reboot=new Registry({storage})
 assert.deepEqual(reboot.transact(m),r)
 assert.throws(()=>reboot.transact(a.build('send',{...m.p,input:nonce()})),{status:409})
 m.p.input=nonce();assert.throws(()=>hub.transact(m))
 const read=b.build('inbox')
 hub.transact(read);assert.throws(()=>hub.transact(read),{status:409})
 assert.throws(()=>hub.transact(b.build('inbox',{time:now()-100})),{status:408})
})
test('cancel, disabled node, scope, unknown input, finite quota',()=>{
 const {a,b,c,send}=desk();a.allow(b.pub,'incident',1);b.allow(a.pub,'incident',2)
 assert.throws(()=>a.run('send',{peer:b.pub,service:'incident',input:'run shell'}))
 const {id}=send()
 assert.throws(()=>c.run('cancel',{id}))
 a.run('cancel',{id});assert.throws(send,{status:429})
 assert.equal(b.run('inbox').length,0)
 b.run('leave');assert.throws(()=>b.run('inbox'))
})
test('results require correct author, parent and deterministic verdict',()=>{
 const {a,b,c,send}=desk();a.allow(b.pub);b.allow(a.pub)
 const {id}=send(),[{request:r}]=b.run('inbox')
 const data={peer:a.pub,id,parent:fingerprint(r),value:expected('checksum',r.p.input),model:'none'}
 assert.throws(()=>c.run('return',data))
 assert.throws(()=>b.run('return',{...data,value:'wrong'}))
 b.run('return',data)
 assert.throws(()=>b.run('return',data))
 assert.throws(()=>a.run('ack',{id,parent:'forged'}))
 assert.equal(a.run('results').length,1)
 b.run('cut',{peer:a.pub,revision:1})
 assert.equal(a.run('results').length,0)
})
test('three-node study provisions two-sided edges once and verifies independent responses',async()=>{
 const reg=new Registry({storage:mem()}),nodes=new Map()
 const env={PIN:reg.k.pub,AI:{run:async(_,v)=>({response:v.messages[1].content.startsWith('4')?'REPLAY_SUPPRESSED':'RECEIPT_REUSED'})}}
 const router=fn=>({idFromName:k=>k,get:k=>({fetch:(url,ops)=>fn(k).fetch(new Request(url,ops))})})
 env.REG=router(()=>reg)
 env.NODE=router(k=>{
   if(!nodes.has(k))nodes.set(k,new PilotNode({storage:mem()},env))
   return nodes.get(k)
 })
 const storage=mem(),s=new Study({storage},env)
 await s.fetch();await s.alarm();await s.alarm()
 const data=JSON.parse((await (await s.fetch()).json()).p.data)
 assert.equal(data.passed,1);assert.equal(data.latest.length,3)
 assert.equal(new Set(data.latest.map(t=>verifyRecord(t,reg.k.pub))).size,3)
 const meta=storage.get('meta')
 storage.put('meta',{...meta,start:now()-3601})
 const resumed=new Study({storage},env)
 await resumed.alarm()
 const next=JSON.parse((await (await resumed.fetch()).json()).p.data)
 assert.equal(next.passed,2)
 assert.deepEqual(next.nodes,data.nodes)
 assert.deepEqual(next.lastModel,data.latest)
 for(const t of next.latest){
  verifyRecord(t,reg.k.pub)
  assert.ok(data.latest.some(w=>w.request.p.peer===t.request.p.node&&t.request.p.peer===w.request.p.node))
 }
})
test('a wrong incident label is declined and cannot block a subsequent signed request',async()=>{
 const {a,b,hub}=desk()
 const {processInbox,endpoint}=await import('./client.mjs')
 a.allow(b.pub,'incident');b.allow(a.pub,'incident')
 const bad=a.run('send',{peer:b.pub,input:'retry',service:'incident'})
 const good=a.run('send',{peer:b.pub,input:nonce(),service:'checksum'})
 const call=endpoint(b.k,null,(_,opts)=>Promise.resolve(Response.json(hub.transact(JSON.parse(opts.body)))),hub.k.pub)
 const result=await processInbox(b.k,call,new Map([[a.pub,'incident']]),async()=> 'DUPLICATE_WRITE',(_,run)=>run(),hub.k.pub)
 assert.ok(result.some(v=>v.declined===bad.id));assert.ok(result.includes(good.id))
 assert.equal(b.run('inbox').length,0)
 assert.equal(a.run('results').length,1)
})
test('lost local receipt can be recovered by its sender without reopening service access',()=>{
 const {a,b,c,send,hub,storage}=desk()
 a.allow(b.pub);b.allow(a.pub)
 const {id}=send()
 const [{request}]=b.run('inbox')
 assert.throws(()=>a.run('restore',{id}))
 b.run('return',{peer:a.pub,id,parent:fingerprint(request),value:expected('checksum',request.p.input),model:'none'})
 const [{response}]=a.run('results')
 const ack=a.build('ack',{id,parent:fingerprint(response)})
 const receipt=hub.transact(ack)
 const restarted=new Registry({storage})
 a.run('cut',{peer:b.pub,revision:1})
 const proof=JSON.parse(restarted.transact(a.build('restore',{id})).p.data)
 assert.deepEqual(proof,{request,response,ack,receipt})
 assert.equal(verifyRecord(proof,hub.k.pub),id)
 assert.throws(()=>b.run('restore',{id}),{status:403})
 assert.throws(()=>c.run('restore',{id}),{status:403})
 assert.equal(b.run('inbox').length,0)
 assert.throws(send,{status:403})
})
import {prepare,verifyPair} from './proof.mjs'
test('two-way proof is bound to issue, author, directions and local key',()=>{
 const {a,b,c,hub}=desk()
 a.allow(b.pub);b.allow(a.pub)
 function exchange(src,dst){
  const {id}=src.run('send',{peer:dst.pub,service:'checksum',input:nonce()})
  const [{request}]=dst.run('inbox')
  dst.run('return',{peer:src.pub,id,parent:fingerprint(request),value:expected('checksum',request.p.input),model:'none'})
  const [{response}]=src.run('results')
  const ack=src.build('ack',{id,parent:fingerprint(response)})
  return {request,response,ack,receipt:hub.transact(ack)}
 }
 const x=exchange(a,b),y=exchange(b,a),pin=hub.k.pub
 const p=prepare(a.k,'operator',1,x,y,pin)
 const check=(payload,user='operator',id=1)=>verifyPair(payload,user,id,now()-10,pin)
 assert.equal(check(p),a.pub)
 for(const bad of [()=>check(p,'other'),()=>check(p,'operator',2),()=>check({...p,inbound:x}),
  ()=>prepare(c.k,'operator',1,x,y,pin),()=>check({...p,extra:true}),()=>check({...p,outbound:{...x,extra:'x'}})])assert.throws(bad)
})

// Exercise the public signatures, including the binding from each poll
// receipt to its exact command. The test hub is isolated in memory.
import {answerRows,acknowledgeRows,endpoint} from './client.mjs'
import {pollLink} from './resident.mjs'
function calls(hub,actor,trace=[]){
 return endpoint(actor.k,actor.u,async(url,init)=>{
  const m=JSON.parse(init.body)
  trace.push(m.p.op)
  return hub.fetch(new Request(url,init))
 },hub.k.pub)
}
test('a minute at idle writes one read audit with a one-use signed nonce',async()=>{
 const {a,b,hub,storage}=desk()
 a.allow(b.pub)
 const packet=a.build('poll',{peer:b.pub})
 const old=hub.q('SELECT COUNT(*) n FROM audit')[0].n
 const g=JSON.parse(hub.transact(packet).p.data)
 assert.equal(g.revision,1);assert.equal(g.scope,'checksum')
 assert.equal(g.peer,b.pub);assert.deepEqual(g.inbox,[]);assert.deepEqual(g.results,[])
 assert.equal(hub.q('SELECT COUNT(*) n FROM audit')[0].n-old,1)
 assert.equal(hub.q("SELECT receipt FROM audit WHERE op='poll'")[0].receipt,null)
 const after=new Registry({storage})
 assert.throws(()=>after.transact(packet),{status:409})
 assert.throws(()=>after.transact(a.build('poll',{peer:b.pub,time:now()-110})),{status:408})
 assert.throws(()=>a.run('poll',{peer:a.pub}))
 assert.throws(()=>a.run('poll',{peer:b.pub,scope:'incident'}))
 const other=a.build('poll',{peer:b.pub});other.p.peer=a.pub
 assert.throws(()=>after.transact(other),{status:403})
 a.run('leave')
 assert.throws(()=>a.run('poll',{peer:b.pub}),{status:403})
})
test('a new resident grants once, resumes its previous lease and cannot automatically undo a cut',async()=>{
 const {a,b,hub}=desk(),trace=[],call=calls(hub,a,trace),state={}
 // The ordinary fixture uses two-hour leases. A seven-day grant must
 // fail before both node registrations cover it.
 await assert.rejects(pollLink(call,state,b.pub,'checksum'))
 assert.deepEqual(state,{})
 assert.equal(hub.q('SELECT COUNT(*) n FROM grants')[0].n,0)
 hub.q('UPDATE nodes SET expires=?',now()+8*86400)
 trace.length=0
 await pollLink(call,state,b.pub,'checksum')
 assert.equal(state.revision,1)
 const since=state.expires
 await pollLink(call,state,b.pub,'checksum')
 assert.equal(state.expires,since)
 assert.deepEqual(trace,['poll','allow','poll'])
 const legacy={scope:'checksum',peer:b.pub,expires:since}
 await pollLink(call,legacy,b.pub,'checksum')
 assert.equal(legacy.revision,1)
 a.run('cut',{peer:b.pub,revision:1})
 await assert.rejects(pollLink(call,state,b.pub,'checksum'),{status:403})
 a.allow(b.pub,'checksum',1,2)
 await assert.rejects(pollLink(call,state,b.pub,'checksum'),{status:403})
 hub.q("DELETE FROM grants WHERE node=?",a.pub)
 await assert.rejects(pollLink(call,state,b.pub,'checksum'),{status:403})
 assert.equal(trace.filter(x=>x==='allow').length,1)
})
test('one poll returns only that peer in both directions and no synthetic delivery',async()=>{
 const {a,b,c,send,hub}=desk()
 a.allow(b.pub);b.allow(a.pub);b.allow(c.pub);c.allow(b.pub)
 const ab=send(),cb=c.run('send',{peer:b.pub,input:nonce(),service:'checksum'})
 for(const peer of [a,c]){
  const id=b.run('send',{peer:peer.pub,input:nonce(),service:'checksum'}).id
  const {request}=peer.run('inbox').find(r=>r.request.p.nonce===id)
  peer.run('return',{peer:b.pub,id,parent:fingerprint(request),value:expected('checksum',request.p.input),model:'none'})
 }
 const trace=[],call=calls(hub,b,trace)
 const page=await pollLink(call,{},a.pub,'checksum')
 assert.equal(page.inbox.length,1)
 assert.equal(page.inbox[0].request.p.nonce,ab.id)
 assert.equal(page.results.length,1)
 assert(!JSON.stringify(page).includes(c.pub))
 assert.equal(b.run('results').length,2)
 const out=await answerRows(b.k,page.inbox,call,new Map([[a.pub,'checksum']]),null,null,hub.k.pub)
 assert.deepEqual(out,[ab.id])
 const records=await acknowledgeRows(b.k,page.results,call,hub.k.pub)
 assert.equal(records.length,1)
 assert.equal(verifyRecord(records[0],hub.k.pub),page.results[0].request.p.nonce)
 assert.deepEqual(trace,['poll','permit','return','ack'])
 assert.equal(b.run('inbox')[0].request.p.nonce,cb.id)
 assert.equal(b.run('results')[0].request.p.peer,c.pub)
})
test('cut between poll and execution prevents inference even with a signed response',async()=>{
 const {a,b,hub}=desk()
 a.allow(b.pub,'incident');b.allow(a.pub,'incident')
 a.run('send',{peer:b.pub,service:'incident',input:'retry'})
 const trace=[],call=calls(hub,b,trace)
 const page=await pollLink(call,{},a.pub,'incident')
 let inference=0
 a.run('cut',{peer:b.pub,revision:1})
 await assert.rejects(answerRows(b.k,page.inbox,call,new Map([[a.pub,'incident']]),
   async()=>{inference++},async(_,fn)=>fn(),hub.k.pub))
 assert.equal(inference,0)
 assert.deepEqual(trace,['poll','permit'])
 assert.deepEqual(b.run('poll',{peer:a.pub}).inbox,[])
})
test('a poll response signed for another nonce or another link is refused',async()=>{
 const {a,b,c,hub}=desk()
 a.allow(b.pub)
 const signed=hub.transact(a.build('poll',{peer:b.pub}))
 const transport=async()=>Response.json(signed)
 const call=endpoint(a.k,a.u,transport,hub.k.pub)
 await assert.rejects(pollLink(call,{},b.pub,'checksum'))
 await assert.rejects(pollLink(call,{},c.pub,'checksum'))
 await assert.rejects(pollLink(calls(hub,a),{peer:b.pub,scope:'checksum',expires:42},b.pub,'checksum'),{status:403})
})
