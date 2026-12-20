import test from 'node:test'
import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
import {identity} from '../mesh/agent.mjs'
import {issueCard,cardFingerprint} from './card-node.mjs'
import {contactKey,contactSlot,localContacts} from './card-store.mjs'

async function setup(){
 const owner=identity('link'),peer=identity('summit')
 const text=await issueCard(peer),pin=await cardFingerprint(peer.address)
 const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
 const slot=await contactSlot('a'.repeat(64)),data=new Map()
 const db={
  read:async k=>structuredClone(data.get(k)),
  async swap(k,old,next,ready){
   if(!ready()||!isDeepStrictEqual(old,data.get(k)))return false
   data.set(k,structuredClone(next))
   return true
  }
 }
 const options={src:owner.address,key,slot,db,valid:()=>true}
 const book=localContacts(options)
 return {text,peer,pin,key,db,data,slot,book,options}
}
const closed=async()=>({mask:0,rev:0,until:0})
test('local-only card pins survive reopen without exposing available names, keys or address',async()=>{
 const {book,options,data,slot,pin,text,peer}=await setup()
 const label='远程工作台'
 const record=await book.add(label,text,pin)
 const stored=Buffer.from(data.get(slot).box)
 for(const value of [label,pin,text,peer.address,text.split('.')[5]])assert.equal(stored.includes(value),false)
 const reopened=localContacts(options)
 assert.deepEqual(await reopened.get(label),record)
 assert.deepEqual(await reopened.list(),[record])
 assert.ok(Object.isFrozen(record))
 assert.equal(record.address,peer.address)
 assert.equal(record.fingerprint,pin)
})
test('wrong vault, wrong owner, malformed storage and closed identity fail closed',async()=>{
 const {book,options,data,slot,pin,text}=await setup()
 await book.add('lab',text,pin)
 const other=await setup()
 for(const extra of [{src:other.options.src},{key:other.key},{valid:()=>false}]){
  await assert.rejects(localContacts({...options,...extra}).get('lab'))
 }
 const blob=data.get(slot)
 data.set(other.slot+'x',blob)
 await assert.rejects(localContacts({...options,slot:'b'.repeat(64),db:{read:async()=>blob}}).get('lab'))
 blob.box[3]^=2
 await assert.rejects(book.list())
 assert.equal(data.get(slot),blob)
})
test('a separate derivation protects contact data from other device storage',async()=>{
 const raw=crypto.getRandomValues(new Uint8Array(32)),salt=crypto.getRandomValues(new Uint8Array(16))
 const master=await crypto.subtle.importKey('raw',raw,'PBKDF2',false,['deriveKey'])
 const {pendingKey,ownerSlot}=await import('../delivery/pending.mjs')
 const other=await pendingKey(master,salt),k=await contactKey(master,salt)
 assert.notEqual(await ownerSlot('vault'),await contactSlot('vault'))
 assert.equal(k.extractable,false)
 const iv=crypto.getRandomValues(new Uint8Array(12)),m={name:'AES-GCM',iv}
 const v=await crypto.subtle.encrypt(m,k,raw)
 await assert.rejects(crypto.subtle.decrypt(m,other,v))
})
test('labels are local and stable after removal, used cards cannot reappear',async()=>{
 const {book,pin,text,peer}=await setup()
 for(const name of ['官方','admin','🌁','x@foo','orbit\n','link','someone\u202e','<button>','a'.repeat(25)]){
  await assert.rejects(book.add(name,text,pin),{kind:'label'})
 }
 await assert.rejects(book.add('voice',text,'1'.repeat(64)),{kind:'fingerprint'})
 await book.add('voice',text,pin)
 const other=await setup()
 await assert.rejects(book.add('voice',other.text,other.pin),{kind:'bound'})
 await assert.rejects(book.add('voice-2',await issueCard(peer),pin),{kind:'bound'})
 await book.forget('voice',pin,closed)
 assert.deepEqual(await book.list(),[])
 await assert.rejects(book.add('voice',other.text,other.pin),{kind:'bound'})
 await assert.rejects(book.add('voice',text,pin),{kind:'used'})
 await book.add('voice',await issueCard(peer),pin)
 assert.equal((await book.get('voice')).address,peer.address)
})
test('concurrent writers cannot import one card twice or commit from a closed modal',async()=>{
 const {book,pin,text,options}=await setup()
 await assert.rejects(book.add('edge',text,pin,()=>false),{kind:'closed'})
 const values=await Promise.allSettled([book.add('x',text,pin),localContacts(options).add('y',text,pin)])
 assert.equal(values.filter(x=>x.status==='fulfilled').length,1)
 assert.equal((await book.list()).length,1)
 const c=await setup()
 const locked=localContacts({...c.options,db:{read:c.db.read,swap:async()=>false}})
 await assert.rejects(locked.add('z',c.text,c.pin),{kind:'busy'})
 assert.deepEqual(await c.book.list(),[])
})
test('removal checks current permission and never erases a concurrently replaced record',async()=>{
 const {book,pin,text,peer}=await setup()
 await book.add('r',text,pin)
 await assert.rejects(book.forget('r','a'.repeat(64),closed),{kind:'fingerprint'})
 await assert.rejects(book.forget('r',pin,async()=>({rev:1,mask:1,until:Date.now()})),{kind:'active'})
 await assert.rejects(book.forget('r',pin,async()=>({})),{kind:'active'})
 await assert.rejects(book.forget('r',pin,async()=>{throw Error('offline')}))
 await assert.rejects(book.forget('r',pin,async()=>{
  await book.forget('r',pin,closed)
  await book.add('r',await issueCard(peer),pin)
  return closed()
 }),{kind:'changed'})
 assert.equal((await book.list()).length,1)
})
