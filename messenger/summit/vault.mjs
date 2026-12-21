// A single local identity per Summit origin. No passphrase recovery service.
// Browser storage receives only independent authenticated ciphertexts.
import {generate,b64,channel,unpack} from '../../station/web/protocol.js'
import {contactSlot,contactKey,localContacts} from '../card-store.mjs'
import {sendIntroduction} from '../intro-transport.mjs'
import {readJournal,readSlot,readKey} from '../../delivery/read-journal.mjs'
import {browserStore,ownerSlot,pendingKey,pendingJournal} from '../../delivery/pending.mjs'
import {requireThat as need,scopedTransport} from './policy.mjs'
import {exchange,pairKey} from '../../delivery/pair/client.mjs'
import {watch} from './signal.mjs'

const domain='AgentLink/Summit/1'
const enc=text=>new TextEncoder().encode(text)
const decode=value=>new TextDecoder('utf-8',{fatal:true}).decode(value)
const random=n=>crypto.getRandomValues(new Uint8Array(n))
const slot=domain+'/identity'
const bytes=(v,n)=>v instanceof Uint8Array&&v.length===n
const parse=(s,n)=>{
 need(typeof s==='string'&&s.length<=86,'identity')
 const a=Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
 need(a.length===n&&b64(a)===s,'identity')
 return a
}
async function signerFor(me,pins){
 const {k,b,h}=unpack(me.addr,pins)
 need(h==='summit'&&Object.keys(me).sort().join(' ')==='addr box sign','identity')
 const sk=parse(me.sign,64),bk=parse(me.box,32)
 const kp=globalThis.nacl.sign.keyPair.fromSeed(sk.slice(0,32))
 const bp=globalThis.nacl.box.keyPair.fromSecretKey(bk)
 const header=[48,46,2,1,0,48,5,6,3,43,101,112,4,34,4,32]
 const der=new Uint8Array([...header,...sk.subarray(0,32)])
 try{
  need(k===b64(kp.publicKey)&&b===b64(bp.publicKey)&&me.sign===b64(kp.secretKey),'identity')
  return await crypto.subtle.importKey('pkcs8',der,'Ed25519',false,['sign'])
 }finally{
  for(const v of [sk,bk,kp.secretKey,bp.secretKey,der])v.fill(0)
 }
}
async function derive(material,salt,area){
 return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',iterations:600000,
  salt:new Uint8Array([...enc(domain+'/'+area+'\n'),...salt])},material,
  {name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
function validPassword(value){
 need(typeof value==='string'&&value.trim().length>=12&&value.length<=256&&
  !/[\u0000\r\n]/.test(value)&&decode(enc(value))===value,'pass')
}
export function vault({pins,db=browserStore(globalThis.indexedDB),request=fetch,transport=sendIntroduction}){
 async function open({create,password,confirm},ready){
  validPassword(password)
  need(typeof create==='boolean'&&(!create||password===confirm),'confirm')
  const stored=await db.read(slot)
  need(ready(),'closed')
  need(create?stored===undefined:stored!==undefined,'raced')
  if(!create)need(stored?.v===1&&Object.keys(stored).sort().join(' ')==='box iv salt v'&&
   bytes(stored.iv,12)&&bytes(stored.salt,16)&&stored.box instanceof Uint8Array&&
   stored.box.length>=32&&stored.box.length<=480,'identity')
  const salt=create?random(16):stored.salt
  const value=enc(password)
  const material=await crypto.subtle.importKey('raw',value,'PBKDF2',false,['deriveKey'])
  value.fill(0)
  const key=await derive(material,salt,'wallet')
  const iv=create?random(12):stored.iv
  const spec={name:'AES-GCM',iv,additionalData:enc(slot)}
  let me
  if(create)me=generate('summit')
  else{
   try{
    const raw=new Uint8Array(await crypto.subtle.decrypt(spec,key,stored.box))
    try{me=JSON.parse(decode(raw))}finally{raw.fill(0)}
   }catch{need(false,'password')}
  }
  const signer=await signerFor(me,pins)
  need(ready(),'closed')
  const [contacts,reads,pending,history,pair]=await Promise.all([
   contactKey(material,salt),readKey(material,salt),pendingKey(material,salt),derive(material,salt,'history'),pairKey(material,salt)])
  const src=me.addr,owner=await ownerSlot(src)
  let alive=true
  const valid=()=>alive&&ready()
  const book=localContacts({db,src,slot:await contactSlot(owner),key:contacts,valid})
  const meet=book.introductions({pins,signer,transport})
  const journal=pendingJournal({db,src,key:pending,owner,valid})
  const read=readJournal({db,src,slot:await readSlot(owner),key:reads,valid})
  need(valid(),'closed')
  if(create){
   const plaintext=enc(JSON.stringify(me))
   const box=new Uint8Array(await crypto.subtle.encrypt(spec,key,plaintext))
   plaintext.fill(0)
   need(valid()&&await db.swap(slot,undefined,{v:1,salt,iv,box},valid),'raced')
  }
  need(valid(),'closed')
  const stops=new Set()
  return Object.freeze({src,book,meet,pins,journal,read,valid,history,db,
   pair(pin,active,signal){
    const dst=pin.address
    const ok=()=>valid()&&active()&&!signal.aborted
    need(ok()&&unpack(dst,pins).h==='link','closed')
    const c=channel(me,dst,pins,scopedTransport(src,dst,ok,request))
    const known=async()=>{
     const p=await book.get(pin.label)
     need(ok()&&p.address===dst&&p.tag===pin.tag&&p.fingerprint===pin.fingerprint,'changed')
    }
    return exchange({me,signer,pins,dst,key:pair,owner,db,signal,request,valid:ok,
     grant:async()=>{await known();const g=await c.grant();await known();return g}})
   },
   connect(dst,active){
    need(valid()&&active(),'closed')
    need(unpack(dst,pins).h==='link','network')
    return channel(me,dst,pins,scopedTransport(src,dst,()=>valid()&&active(),request))
   },
   listen(hooks){
    need(valid()&&stops.size===0,'closed')
    const end=watch({...hooks,src,signer,pins,valid})
    const stop=()=>{end();stops.delete(stop)}
    stops.add(stop)
    return stop
   },
   close(){
    alive=false
    for(const stop of stops)stop()
    me=null
   }
  })
 }
 return Object.freeze({open,exists:async()=>await db.read(slot)!==undefined})
}
