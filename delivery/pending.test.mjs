import test from 'node:test'
import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
import {pendingKey,ownerSlot,pendingJournal,expires,reconcile,browserStore} from './pending.mjs'

const seed=()=>crypto.getRandomValues(new Uint8Array(16))
const digest=s=>Array.from({length:64},()=>s).join('')
const agent='a'.repeat(32)
const randomKey=()=>crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
async function fixture(){
 let row,at=1800000000,live=true
 const owner=await ownerSlot('sample-vault-'+agent),src='test.sender',dst='test.recipient',key=await randomKey()
 const db={
  async read(){return structuredClone(row)},
  async swap(n,old,next,check){
   assert.equal(n,owner)
   if(!isDeepStrictEqual(row,old))return false
   assert(check())
   row=structuredClone(next)
   return true
  }
 }
 const clock=()=>at,valid=()=>live
 const options={key,owner,src,db,clock,valid}
 const journal=pendingJournal(options)
 const g={rev:7,until:at+8000,mask:1}
 const m={op:'send',at,id:agent,tag:digest('b')}
 const hold=(x={},d=dst,grant=g)=>journal.reserve(d,grant,{...m,...x})
 const inspect=(d=dst,grant=g)=>journal.inspect(d,grant)
 return {db,options,journal,g,m,hold,inspect,src,dst,advance:s=>{at+=s},close:()=>{live=false},
  get:()=>row,set:x=>{row=x},open:()=>pendingJournal(options)}
}

test('PBKDF2 keeps vault and delivery keys separate, stable after unlock and non-exportable',async()=>{
 const material=await crypto.subtle.importKey('raw',seed(),'PBKDF2',false,['deriveKey'])
 const salt=seed()
 const a=await pendingKey(material,salt),b=await pendingKey(material,salt)
 const vault=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['decrypt'])
 const params={name:'AES-GCM',iv:seed().slice(0,12)}
 const cipher=await crypto.subtle.encrypt(params,a,salt)
 assert.deepEqual(new Uint8Array(await crypto.subtle.decrypt(params,b,cipher)),salt)
 await assert.rejects(crypto.subtle.decrypt(params,vault,cipher))
 await assert.rejects(crypto.subtle.exportKey('raw',a))
 await assert.rejects(pendingKey(material,new Uint8Array(2)))
})
test('only an exact allowlist of lookup metadata survives a restart, no body or replayable packet',async()=>{
 const f=await fixture(),marker='NOT FOR STORAGE 旁路消息'
 const result=await f.hold({kind:'talk',body:marker,text:marker,sig:marker,raw:marker})
 assert.equal(result.held,true)
 assert.deepEqual(Object.keys(f.get()).sort(),['box','iv','v'])
 const bytes=Buffer.from(f.get().box)
 for(const value of [marker,f.src,f.dst,f.m.id,f.m.tag])assert(!bytes.includes(value))
 const same=await f.open().inspect(f.dst,f.g)
 assert.deepEqual(Object.keys(same).sort(),['at','id','op','rev','saved','scope','tag','token','until'])
 assert.deepEqual(same,result.item)
 assert.equal(expires(same),f.m.at+3600)
 assert.equal((await f.open().active()).length,1)
 assert.equal(await f.inspect('other.peer'),undefined)
 assert.equal(await f.open().release(same),true)
 assert.equal(f.get(),undefined)
})
test('two tabs race for one slot, only one is allowed to dispatch',async()=>{
 const f=await fixture(),second=f.open()
 const both=await Promise.all([f.hold(),second.reserve(f.dst,f.g,{...f.m,id:'c'.repeat(32)})])
 assert.equal(both.filter(x=>x.held).length,1)
 assert.deepEqual(both[0].item,both[1].item)
 const one=both[0].item
 assert.equal(await second.release(one),true)
 const next=await f.hold({op:'cancel'})
 assert.ok(next.held)
 assert.equal(await f.journal.release(one),false)
 assert.deepEqual(await second.inspect(f.dst,f.g),next.item)
})
test('two peers write simultaneously without lost updates, no sharing between peers',async()=>{
 const f=await fixture()
 const [a,b]=await Promise.all([f.hold(),f.hold({id:'c'.repeat(32)},'second')])
 assert.ok(a.held&&b.held)
 assert.equal((await f.journal.active()).length,2)
 await f.journal.release(a.item)
 assert.deepEqual(await f.inspect('second'),b.item)
})
test('wrong owner, wrong key, account substitution, malformed and damaged data remain inert',async()=>{
 const f=await fixture()
 await f.hold()
 const original=structuredClone(f.get())
 for(const change of [{src:'impersonator'},{owner:digest('d')},{key:await randomKey()}]){
  await assert.rejects(pendingJournal({...f.options,...change}).active())
  assert.deepEqual(f.get(),original)
 }
 f.get().box[2]^=1
 await assert.rejects(f.inspect())
 await assert.rejects(f.hold())
 f.set({...original,iv:seed()})
 await assert.rejects(f.inspect())
 f.set({...original,extra:0})
 await assert.rejects(f.inspect())
})
test('revocation and expiry prevent restoration, a stale tab cannot claim the replacement grant',async()=>{
 const f=await fixture()
 const {item}=await f.hold()
 await assert.rejects(f.inspect(f.dst,{...f.g,mask:0}),{kind:'stale'})
 await assert.rejects(f.inspect(f.dst,{...f.g,until:f.g.until+1}),{kind:'stale'})
 const fresh={...f.g,rev:9}
 assert.equal(await f.inspect(f.dst,fresh),undefined)
 assert.equal(f.get(),undefined)
 const newSlot=await f.hold({},f.dst,fresh)
 assert.ok(newSlot.held)
 await assert.rejects(f.inspect(),{kind:'stale'})
 await assert.rejects(f.hold(),{kind:'stale'})
 assert.equal(await f.journal.release(item),false)
 f.advance(3600)
 assert.equal(await f.inspect(),undefined)
 assert.equal(f.get(),undefined)
})
test('earlier authorization deadline and version take priority over the one hour ceiling',async()=>{
 const f=await fixture()
 f.g.until=f.m.at+3
 const {item}=await f.hold()
 assert.equal(expires(item),f.g.until)
 f.advance(3)
 assert.deepEqual(await f.journal.active(),[])
 await assert.rejects(f.hold())
})
test('capacity never evicts unconfirmed sends, invalid data fails before a write',async()=>{
 const f=await fixture()
 for(const change of [{tag:3},{id:'bad'},{op:'execute'},{at:f.m.at+180}]){
  await assert.rejects(f.hold(change));assert.equal(f.get(),undefined)
 }
 for(let i=0;i<16;i++)assert((await f.hold({},'peer'+i)).held)
 await assert.rejects(f.hold(),{kind:'full'})
 assert.equal((await f.journal.active()).length,16)
})
test('storage disabled, excessive conflicts and a lock during commit fail closed',async()=>{
 const f=await fixture()
 f.db.swap=async()=>false
 await assert.rejects(f.hold(),{kind:'busy'})
 f.db.swap=async()=>{throw Error('write failed')}
 await assert.rejects(f.hold(),/write failed/)
 await assert.rejects(browserStore(null).read(f.options.owner))
 f.close()
 await assert.rejects(f.hold(),{kind:'closed'})
 assert.equal(f.get(),undefined)
})
async function trial(){
 const f=await fixture(),{item}=await f.hold()
 const events=[]
 const request={item,src:f.src,dst:f.dst,valid:f.options.valid,clock:f.options.clock,
  grant:async()=>{events.push('grant');return f.g},
  lookup:async(d,g)=>{events.push('local');return f.open().inspect(d,g)},
  status:async id=>{events.push('status');assert.equal(id,f.m.id);return {q:1,receipt:2}},
  verify:async (snap,expected)=>{
   events.push('verify')
   assert.deepEqual(snap,{q:1,receipt:2})
   assert.deepEqual(expected,{src:f.src,dst:f.dst,id:f.m.id,tag:f.m.tag,now:f.m.at})
   return {id:f.m.id,tag:f.m.tag,state:'delivered',executionConfirmed:false}
  },
  send:()=>assert.fail(),cancel:()=>assert.fail(),read:()=>assert.fail(),infer:()=>assert.fail()}
 return {f,item,events,request}
}
test('recovery is read-only and checks scope before and after a fresh status',async()=>{
 const {request,events,f,item}=await trial()
 const result=await reconcile(request)
 assert.equal(result.value.state,'delivered')
 assert.deepEqual(events,['grant','local','status','verify','grant','local'])
 assert.deepEqual(await f.inspect(),item)
})
test('identity and scope changes never start a status query',async()=>{
 for(const change of ['src','dst','revoked','removed','expired']){
  const {f,item,request,events}=await trial()
  if(change==='revoked')f.g.rev++
  if(change==='removed')await f.journal.release(item)
  if(change==='expired')f.advance(3601)
  if(['src','dst'].includes(change))request[change]='other'
  await assert.rejects(reconcile(request))
  assert.ok(!events.includes('status'))
 }
})
test('late grant change, cancellation by another tab, tamper, lost reply and stale UI never publish a proof',async()=>{
 for(const step of ['revoked','removed','locked','lost','bad-signature','mismatch','inference','expired']){
  const {f,request,item,events}=await trial()
  const orig=request.status,verify=request.verify
  request.status=async id=>{
   const snap=await orig(id)
   if(step==='revoked')f.g.rev++
   if(step==='removed')await f.journal.release(item)
   if(step==='locked')f.close()
   if(step==='lost')throw Error('offline')
   if(step==='expired')f.advance(3601)
   return snap
  }
  request.verify=async(...args)=>{
   const x=await verify(...args)
   if(step==='bad-signature')throw Error('invalid proof')
   if(step==='mismatch')x.tag=digest('1')
   if(step==='inference')x.executionConfirmed=true
   return x
  }
  await assert.rejects(reconcile(request))
  assert.equal(events.filter(e=>e==='status').length,1)
 }
})

test('repair is local to the damaged snapshot that the user confirmed',async()=>{
 const f=await fixture()
 assert.equal(await f.journal.planRepair(),null)
 const {item}=await f.hold()
 const intact=structuredClone(f.get())
 assert.equal(await f.journal.planRepair(),null)
 f.get().box[2]^=1
 const discard=await f.journal.planRepair()
 f.set(intact)
 assert.equal(await discard(),false)
 assert.deepEqual(await f.inspect(),item)
 f.get().box[3]^=1
 const old=await f.journal.planRepair()
 f.get().box[4]^=1
 assert.equal(await old(),false)
 const remove=await f.journal.planRepair()
 await assert.rejects(remove(()=>false),{kind:'closed'})
 assert.ok(f.get())
 assert.equal(await remove(),true)
 assert.equal(f.get(),undefined)
})
test('temporary storage errors and loss of identity cannot authorize a repair',async()=>{
 const f=await fixture()
 await f.hold()
 f.get().box[0]^=1
 const repair=await f.journal.planRepair()
 f.db.read=async()=>{throw Error('offline')}
 await assert.rejects(f.journal.planRepair(),/offline/)
 f.close()
 await assert.rejects(repair(),{kind:'closed'})
 assert.ok(f.get())
})
