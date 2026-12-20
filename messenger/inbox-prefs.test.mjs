import test from 'node:test'
import assert from 'node:assert/strict'
import {isDeepStrictEqual as equal} from 'node:util'
import {inboxKey,inboxSlot,inboxPreferences,inboxIndicators,orderInbox} from './inbox-prefs.mjs'
import {contactKey} from './card-store.mjs'

const direct='d.'+'1'.repeat(32)
const group='g.'+'2'.repeat(32)+'.18'
const remote='f.2.al38:summit:'+'x'.repeat(43)+':'+'z'.repeat(43)
const slot=await inboxSlot('a'.repeat(64)),alt=await inboxSlot('b'.repeat(64))
const make=()=>crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
async function fixture(){
 let blob,t=500,open=true
 const key=await make()
 const db={
  read:async()=>structuredClone(blob),
  swap:async(_,prev,next,valid)=>{
   if(!equal(prev,blob)||!valid())return false
   blob=structuredClone(next)
   return true
  }
 }
 const options={db,key,slot,clock:()=>t,valid:()=>open}
 return {s:inboxPreferences(options),options,clock:value=>t=value,end:()=>open=false,
  swap:v=>{blob=v},value:()=>structuredClone(blob)}
}
test('local preferences survive an unlock, with no cleartext identifier in IndexedDB',async()=>{
 const v=await fixture()
 assert.equal((await v.s.list()).size,0)
 await v.s.change(remote,610,{pinned:true})
 const blob=v.value()
 assert.deepEqual(Object.keys(blob).sort(),['box','iv','v'])
 assert(!new TextDecoder().decode(blob.box).includes('summit'))
 assert.equal((await inboxPreferences(v.options).list()).get(remote).pinned,true)
 await v.s.change(remote,610,{muted:true})
 assert.notDeepEqual(v.value().iv,blob.iv)
 await v.s.change(remote,610,{pinned:false})
 assert.deepEqual((await v.s.list()).get(remote),{pinned:false,muted:true,later:false,seen:0,until:610})
 await v.s.change(remote,610,{muted:false})
 assert.equal(v.value(),undefined)
})
test('domain-separated, non-exportable key and authenticated slot',async()=>{
 const v=await fixture()
 const salt=crypto.getRandomValues(new Uint8Array(16))
 const material=await crypto.subtle.importKey('raw',crypto.getRandomValues(new Uint8Array(32)),'PBKDF2',false,['deriveKey'])
 const key=await inboxKey(material,salt),wrong=await contactKey(material,salt)
 assert.equal(key.extractable,false)
 await inboxPreferences({...v.options,key}).change(direct,605,{later:true})
 assert((await inboxPreferences({...v.options,key:await inboxKey(material,salt)}).list()).get(direct).later)
 await assert.rejects(inboxPreferences({...v.options,key:wrong}).list())
 await assert.rejects(inboxPreferences({...v.options,key,slot:alt}).list())
 await assert.rejects(inboxSlot('not-an-owner'))
})
test('wrong vault and damaged data cannot silently reset pinned or muted rooms',async()=>{
 const v=await fixture()
 await v.s.change(remote,610,{muted:true})
 await assert.rejects(inboxPreferences({...v.options,key:await make()}).list())
 const bad=v.value()
 bad.box[0]^=1;v.swap(bad)
 await assert.rejects(v.s.list())
 await assert.rejects(v.s.change(remote,610,{muted:false}))
 assert.deepEqual(v.value(),bad)
})
test('same-tab and cross-tab updates merge without clearing unrelated flags or rolling back the group cursor',async()=>{
 const v=await fixture(),tab=inboxPreferences(v.options)
 await Promise.all([v.s.change(group,650,{pinned:true}),tab.change(group,650,{muted:true}),
  v.s.change(direct,615,{later:true}),tab.change(group,650,{seen:14})])
 await v.s.change(group,650,{seen:10})
 const all=await tab.list()
 assert.equal(all.size,2)
 assert.deepEqual(all.get(group),{pinned:true,muted:true,later:false,seen:14,until:650})
 assert(all.get(direct).later)
})
test('expiry, replaced authorization, changed membership and a concurrent lock',async()=>{
 const v=await fixture()
 await v.s.change(remote,515,{pinned:true})
 await v.s.change(group,550,{seen:16})
 const a=await v.s.list()
 assert(!a.has(remote.replace('f.2','f.3')))
 assert(!a.has(group.replace('.18','.19')))
 v.clock(515)
 assert.equal((await v.s.list()).size,1)
 await assert.rejects(v.s.change(remote,515,{pinned:true}),{kind:'closed'})
 const before=v.value(),swap=v.options.db.swap
 v.options.db.swap=(...args)=>{v.end();return swap(...args)}
 await assert.rejects(v.s.change(group,550,{seen:17}),{kind:'closed'})
 assert.deepEqual(v.value(),before)
 await assert.rejects(v.s.list(),{kind:'closed'})
})
test('invalid fields cannot set a read, issue permission or change notification delivery',async()=>{
 const {s,value}=await fixture()
 for(const patch of [{},{grant:true},{read:true},{seen:1},{muted:'yes'},{push:true},{pinned:true,muted:false}]){
  await assert.rejects(s.change(remote,660,patch))
 }
 for(const wrong of ['__proto__','constructor','',group+'.1','f.0.'+remote,remote+' ']){
  await assert.rejects(s.change(wrong,665,{pinned:true}))
 }
 await assert.rejects(s.change(direct,660,{later:true},()=>false),{kind:'closed'})
 assert.equal(value(),undefined)
})
test('compare-and-swap exhaustion is bounded',async()=>{
 const {s,options}=await fixture()
 let spins=0
 options.db.swap=async()=>{spins++;return false}
 await assert.rejects(s.change(group,610,{seen:3}),{kind:'busy'})
 assert.equal(spins,6)
})
test('only a direct chat can claim an exact count, independent of local reminders',()=>{
 const view=(type,n,p)=>inboxIndicators({type,unread:n,latest:n},p)
 assert.deepEqual(view('direct',4),{unread:true,count:4})
 assert.deepEqual(view('direct',0,{later:true}),{unread:false,count:null})
 assert.deepEqual(view('remote',true,{muted:true}),{unread:true,count:null})
 assert.deepEqual(view('remote',3),{unread:false,count:null})
 assert.deepEqual(view('group',9,{seen:8}),{unread:true,count:null})
 assert.deepEqual(view('group',9,{seen:9}),{unread:false,count:null})
 assert.deepEqual(view('group',0),{unread:false,count:null})
})
test('a new member never receives a phantom update for messages before joining',()=>{
 const state={type:'group',latest:27,since:27}
 assert.deepEqual(inboxIndicators(state),{unread:false,count:null})
 assert.equal(inboxIndicators(state,{seen:2}).unread,false)
 assert.equal(inboxIndicators({...state,latest:28}).unread,true)
 assert.equal(inboxIndicators({...state,latest:28},{seen:28}).unread,false)
})
test('filtering reorders a copy without inspecting text or transferring a grant',()=>{
 const rows=[['Ana','direct'],['Orbit','remote'],['Blue','group'],['Beacon','test']]
  .map(([name,type],i)=>({name,type,unread:i===2,pinned:i===1,later:i===0,observed:i}))
 const text=(...args)=>orderInbox(rows,...args).map(v=>v.name)
 assert.deepEqual(text(),['Orbit','Blue','Ana','Beacon'])
 assert.deepEqual(text('all',' @OR '),['Orbit'])
 assert.deepEqual(text('unread'),['Blue'])
 assert.deepEqual(text('later'),['Ana'])
 assert.deepEqual(text('remote','@Ana'),[])
 assert.deepEqual(text('group','#blue'),['Blue'])
 assert.deepEqual(rows.map(v=>v.name),['Ana','Orbit','Blue','Beacon'])
})
