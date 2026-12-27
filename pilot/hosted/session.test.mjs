import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {room} from './fixture.mjs'
import {book,session,verifyVisit} from './session.mjs'
import {read} from '../read.mjs'
import {readInfo} from './remote.mjs'

function setup(t){
 const w=room(t)
 w.enable()
 const base=mkdtempSync(join(tmpdir(),'al-project-'))
 t.after(()=>rmSync(base,{recursive:true,force:true,maxRetries:4}))
 const folder=join(base,'client','round1')
 const hooks=[]
 const modes=[]
 t.mock.method(globalThis,'fetch',async(path,init={})=>{
  let mode
  if(path.endsWith('/hop')){mode=JSON.parse(init.body).p.mode;modes.push(mode)}
  const real=()=>w.fetch(path,init)
  const hook=hooks.at(-1)
  return hook?hook({path,init,mode,real}):real()
 })
 const command=(op,code)=>session(folder,w.pin,op,code)
 const file=f=>join(folder,f)
 return {...w,hooks,modes,base,folder,command,file,
  start:()=>book(folder,w.pin),exists:f=>existsSync(file(f)),data:f=>read(file(f),true)}
}

test('issue no work on booking, then exchange exactly two checksums and verify both statements offline',async t=>{
 const w=setup(t)
 assert((await readInfo(w.pin)).open)
 const plan=await w.start()
 assert.equal(plan.approvalSigned,false)
 assert(!w.exists('approval.json'))
 assert.deepEqual(await w.start(),plan)
 assert.equal(w.logs.filter(l=>l.path.endsWith('/slot')).length,1)
 assert.equal((await w.command('status')).phase,'unstarted')
 await assert.rejects(w.command('approve','0'.repeat(64)),{status:403})
 await assert.rejects(w.command('resume'),{status:403})
 await assert.rejects(w.command('collect'),{status:409})
 assert.deepEqual(w.modes,[])
 w.tick(12);w.boot()
 const result=await w.command('approve',plan.code)
 assert.equal(result.phase,'complete')
 assert.equal(result.signatures,17)
 assert(!result.independentOperatorConfirmed&&!result.workAuthorized)
 assert.equal(result.waitingSeconds,12)
 assert.deepEqual(w.modes,['ready','ask','ack','pull','return','closed'])
 const prior=w.logs.length
 assert.deepEqual(verifyVisit(w.data('receipt.json'),plan.code,w.pin),result)
 assert.deepEqual(await w.command('status'),result)
 assert.deepEqual(await w.command('collect'),result)
 await assert.rejects(w.command('approve',plan.code),{status:409})
 assert.equal(w.logs.length,prior)
})
for(const mode of ['ready','ask','ack','pull','return','closed']){
 test('recover only the missing stage on a lost '+mode+' reply, including a server restart',async t=>{
  const w=setup(t)
  const plan=await w.start()
  w.hooks.push(async ({mode:step,real})=>{
   const ans=await real()
   assert.equal(ans.status,200)
   if(mode===step)throw Error('Connection interrupted')
   return ans
  })
  await assert.rejects(w.command('approve',plan.code),/Connection interrupted/)
  const own=w.data('approval.json')
  w.hooks.pop();w.tick(4);w.boot()
  const hostBefore=w.service().node.load(plan.code,true)
  const saved=(await w.command('status'))
  assert.equal(saved.bothClosuresVerified,false)
  assert(!w.exists('receipt.json'))
  const before=w.modes.slice()
  const done=await w.command(mode==='closed'?'collect':'resume')
  const all=['ready','ask','ack','pull','return','closed']
  assert.deepEqual(w.modes,[...before,...all.slice(all.indexOf(mode))])
  assert.equal(done.signatures,17)
  assert.deepEqual(w.data('approval.json'),own)
  const final=w.data('receipt.json')
  for(let i=0;i<2;i++)for(const [k,v] of Object.entries(hostBefore.legs[i]??{})){
   assert.deepEqual(final.bundle.legs[i][k],v)
  }
 })
}
test('stop is written locally even when the host response is lost, rechecking it signs no work',async t=>{
 const w=setup(t)
 const p=await w.start()
 w.hooks.push(async ({real})=>{await real();throw Error('Disconnected')})
 await assert.rejects(w.command('stop'),/Disconnected/)
 assert(w.exists('closing.json')&&w.exists('closure.json'))
 assert(!w.exists('host-closure.json')&&!w.exists('approval.json'))
 const count=w.logs.length
 await assert.rejects(w.command('approve',p.code))
 await assert.rejects(w.start())
 await assert.rejects(w.command('resume'))
 await assert.rejects(w.command('collect'))
 assert.equal(w.logs.length,count)
 w.hooks.pop();w.boot()
 const stopped=await w.command('stop')
 assert.equal(stopped.hostStopVerified,true)
 assert.equal(stopped.phase,'closed')
 assert.equal(w.data('host-closure.json').closed.p.state,'closed')
 assert.deepEqual(w.modes,[])
})
test('reservation or encrypted pickup response loss does not grant work or consume a second booking',async t=>{
 const w=setup(t)
 let count=0
 w.hooks.push(async ({path,real})=>{
  const r=await real()
  if((count===0&&path.endsWith('/visit'))||(count===1&&path.endsWith('/slot'))){
   count++
   throw Error('Loss')
  }
  return r
 })
 await assert.rejects(w.start(),/Loss/)
 assert(!w.exists('peer.json'))
 w.tick(901);w.boot()
 await assert.rejects(w.start(),/Loss/)
 assert(w.exists('peer.json')&&!w.exists('received-slot.json'))
 const r=await w.start()
 assert.equal(w.db.prepare('SELECT count(*) n FROM bookings').get().n,1)
 assert.equal(w.service().node.load(r.code).pickups,2)
 assert(!w.exists('approval.json'))
 assert.equal(w.modes.length,0)
 assert.equal((await w.command('stop')).hostStopVerified,true)
})
test('no work before approval and none after a disabled, replaced, withdrawn or expired host',async t=>{
 const w=setup(t)
 const p=await w.start()
 w.env.BOOKINGS='closed'
 await assert.rejects(w.command('approve',p.code),{status:503})
 assert(!w.exists('approval.json'))
 const other={...w.pin,key:w.pin.owner,owner:w.pin.key}
 const calls=w.logs.length
 await assert.rejects(session(w.folder,other,'approve',p.code),{status:403})
 assert.equal(w.logs.length,calls)
 w.enable()
 w.tick(3600)
 await assert.rejects(w.command('approve',p.code),{status:410})
 assert.equal((await w.command('status')).hostPhase,'expired')
 assert(!w.exists('approval.json')&&!w.exists('receipt.json'))
 assert.deepEqual(w.modes,[])
})
test('the same owner may return under a new temporary agent but never spend the prior approval',async t=>{
 const w=setup(t)
 const p=await w.start()
 await w.command('approve',p.code)
 const old=w.data('receipt.json')
 const second=join(w.base,'client','round2')
 const fresh=await book(second,w.pin)
 assert.notEqual(fresh.code,p.code)
 await assert.rejects(session(second,w.pin,'approve',p.code),{status:403})
 const plan=read(join(second,'offer.json'),true)
 assert.equal(plan.card.p.operator,old.bundle.offers[1].card.p.operator)
 assert.equal(plan.card.p.key,old.bundle.offers[1].card.p.key)
 assert.notEqual(plan.binding.p.agent,old.bundle.offers[1].binding.p.agent)
 assert.equal((await session(second,w.pin,'approve',fresh.code)).signatures,17)
 assert.deepEqual(w.data('receipt.json'),old)
})
test('a bad or oversized service response cannot commit a proposal or trigger a visit',async t=>{
 const w=setup(t)
 for(const body of [' '.repeat(8501),'{}','{"info":{},"info":{}}','\ufeff{}',new Uint8Array([255])]){
  w.hooks.push(async()=>new Response(body,{headers:{'content-type':'application/json'}}))
  await assert.rejects(w.start())
  w.hooks.pop()
  assert(!w.exists('peer.json')&&!w.exists('approval.json'))
 }
 assert.equal(w.modes.length,0)
 assert.equal(w.db.prepare('SELECT COUNT(*) n FROM cases').get().n,0)
})
test('unavailable or mismatched service, mixed signed project cards and unsigned redirects fail closed',async t=>{
 const w=setup(t)
 const m=w.service().info()
 for(const change of [a=>a.info.p.open=0,a=>a.policy.modelCalls=1,a=>a.pin.key=a.pin.owner,
   a=>a.controller.sig=a.info.sig,a=>a.info.p.url=urlForTest(),a=>a.name='public']){
  const d=structuredClone(m)
  change(d)
  w.hooks.push(async({init})=>{
   assert.equal(init.redirect,'error')
   assert.equal(init.credentials,'omit')
   return Response.json(d)
  })
  await assert.rejects(w.start())
  w.hooks.pop()
 }
 function urlForTest(){return m.pin.url+'/other'}
 w.hooks.push(async()=>new Response(null,{status:302,headers:{location:urlForTest()}}))
 await assert.rejects(w.start())
 assert(!w.exists('peer.json')&&!w.exists('approval.json'))
 assert.equal(w.logs.length,0)
})
test('lost final proof after both sides closed is collect-only even when new bookings have paused',async t=>{
 const w=setup(t)
 const {code}=await w.start()
 w.hooks.push(async ({mode,real})=>{
  const r=await real()
  if(mode==='closed')throw Error('last response lost')
  return r
 })
 await assert.rejects(w.command('approve',code),/last response lost/)
 w.hooks.pop()
 w.env.BOOKINGS='closed'
 w.tick(1000)
 const trace=w.modes.slice()
 const view=await w.command('status')
 assert.equal(view.hostPhase,'complete')
 await assert.rejects(w.command('resume'))
 assert((await w.command('collect')).bothClosuresVerified)
 assert.deepEqual(w.modes,[...trace,'closed'])
})
