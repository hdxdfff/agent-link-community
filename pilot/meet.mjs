// One exchange of pre-approval offers. No work, reservation, arbitrary payload or redirect.
import {Buffer} from 'node:buffer'
import nacl from '../mesh/vendor/nacl-fast.cjs'
import {address,check,exact,hash,hex,id,must,now,raw,ref,stamp,H} from '../mesh/wire.mjs'
import {cardIdentity,digest,inspectOffer,positive,validName,validOrigin} from './protocol.mjs'

export const lifetime=12*H,copies=4
export const endpoint='/v1/pilot/meet'
const wire=JSON.stringify
const b64=a=>Buffer.from(a).toString('base64url')
const tag=(label,...xs)=>b64(Buffer.from(hash(wire(['AgentLink/Meet/1',label,...xs])),'hex'))
const prefix='al1'
const agentOf=n=>address(n.agent)[2]
const commit=(role,url,binding,owner,agent)=>tag('offer',role,url,binding,owner,agent)
function location(url){
 validOrigin(url)
 const host=url.slice(8)
 const script=host.split('.')[0]
 const name=/^al-pilot-([a-z][a-z0-9-]{1,23})-[0-9a-f]{12}$/.exec(script)?.[1]
 validName(name)
 return {url,host,name,account:host.split('.')[1]}
}
function identity(role,url,lock,owner,key){
 return tag('relay',role,url,lock,owner,key)
}
export function parseLink(line){
 must(typeof line==='string'&&line.length<236,400)
 const fields=line.split(':')
 const [type,host,lock,pin,checksum]=fields
 must(fields.length===5&&[prefix+'h',prefix+'v'].includes(type),400)
 raw(lock);raw(pin)
 // An accidental paste error must not consume the local choice of partner.
 // Authentication still requires the signed card and matching offer.
 must(checksum===tag('paste',type,host,lock,pin).slice(0,10),400)
 return {...location('https://'+host),role:type.slice(-1),lock,pin}
}
export function pairLinks(from,to){
 const a=parseLink(from),b=parseLink(to)
 must(a.role!==b.role&&a.name!==b.name&&a.url!==b.url&&a.lock!==b.lock,403)
 return {a,b,common:a.account===b.account}
}
export function ownLink(offer){
 const n=inspectOffer(offer)
 must(n.wait!==undefined&&!Object.hasOwn(n,'endpoint'),403)
 const {host,name}=location(n.url)
 must(n.name===name&&new Set([n.owner,n.key,...address(n.agent).slice(2)]).size===4,403)
 const role=n.wait?'h':'v'
 const lock=commit(role,n.url,ref(offer.binding),n.owner,agentOf(n))
 const fields=[prefix+role,host,lock,identity(role,n.url,lock,n.owner,n.key)]
 const line=[...fields,tag('paste',...fields).slice(0,10)].join(':')
 parseLink(line)
 return {line,n,until:n.at+lifetime}
}
export function confirmRelay(line,card){
 const c=cardIdentity(card)
 const a=parseLink(line)
 must(c.kind==='trial.card'&&c.origin===a.url&&c.name===a.name,403)
 must(identity(a.role,a.url,a.lock,c.operator,c.key)===a.pin,403)
 must(Math.abs(c.at-now())<=45,408)
 return c
}
export function authorize(mine,owner,agent,to,op,reply=''){
 const {line:from,n}=ownLink(mine)
 must(n.owner===owner.key&&agentOf(n)===agent.key,403)
 const ask=stamp(owner,'trial.meet',{op,id:id(),at:now(),from,to,agent:agent.key,relay:n.key,binding:ref(mine.binding),reply})
 const consent=stamp(agent,'trial.meet.confirm',{request:ref(ask)})
 const doc=op==='receive'?{ask,consent}:{ask,consent,offer:mine}
 validate(doc)
 return doc
}
export function validate(q){
 const reading=q?.ask?.p?.op==='receive'
 exact(q,reading?'ask consent':'ask consent offer')
 const p=check(q.ask,q.ask.p.key,'trial.meet','op id at from to agent relay binding reply')
 must(hex(p.id)&&digest(p.binding)&&positive(p.at)&&Math.abs(p.at-now())<=45,408)
 must(check(q.consent,p.agent,'trial.meet.confirm','request').request===ref(q.ask),403)
 raw(p.relay)
 must(new Set([p.relay,p.key,p.agent]).size===3,403)
 const {a,b,common}=pairLinks(p.from,p.to)
 must(a.lock===commit(a.role,a.url,p.binding,p.key,p.agent)&&a.pin===identity(a.role,a.url,a.lock,p.key,p.relay),403)
 if(reading){
  raw(p.reply)
  return {p,a,b,common}
 }
 must(['share','state','stop'].includes(p.op)&&p.reply==='',403)
 const {line,n,until}=ownLink(q.offer)
 must(p.from===line&&p.at>=n.at-45,403)
 return {p,n,until,a,b,common}
}
export function response(node,q,data){
 return stamp(node,'trial.meet.result',{at:now(),request:ref(q.ask),confirm:ref(q.consent),body:wire(data)})
}
export function checkResponse(key,q,packet){
 const p=check(packet,key,'trial.meet.result','at request confirm body')
 must(p.request===ref(q.ask)&&p.confirm===ref(q.consent),403)
 must(positive(p.at)&&Math.abs(now()-p.at)<=45&&Math.abs(p.at-q.ask.p.at)<=45,408)
 must(typeof p.body==='string'&&p.body.length<=4600,413)
 const d=JSON.parse(p.body)
 must(wire(d)===p.body,403)
 return d
}
export function sealOffer(q,offer){
 const one=nacl.box.keyPair()
 try{
  const nonce=nacl.randomBytes(nacl.box.nonceLength)
  const payload=Buffer.from(wire({request:ref(q.ask),offer}))
  must(payload.length<=2560,413)
  const ciphertext=nacl.box(payload,nonce,raw(q.ask.p.reply),one.secretKey)
  return {sender:b64(one.publicKey),nonce:b64(nonce),ciphertext:b64(ciphertext)}
 }finally{one.secretKey.fill(0)}
}
export function requester(mine,owner,agent,target){
 const reply=nacl.box.keyPair()
 try{
  const q=authorize(mine,owner,agent,target,'receive',b64(reply.publicKey))
  return {q,reply}
 }catch(e){reply.secretKey.fill(0);throw e}
}
export function unsealOffer(request,packet,peer){
 const {q,reply}=request
 const {p}=validate(q)
 must(p.op==='receive'&&b64(reply.publicKey)===p.reply,403)
 const d=checkResponse(peer.key,q,packet)
 exact(d,'sender nonce ciphertext')
 must(typeof d.ciphertext==='string'&&d.ciphertext.length<=3500,413)
 const box=Buffer.from(d.ciphertext,'base64url')
 must(b64(box)===d.ciphertext,403)
 const bytes=nacl.box.open(box,raw(d.nonce,nacl.box.nonceLength),raw(d.sender),reply.secretKey)
 must(bytes,403)
 const text=new TextDecoder('utf8',{fatal:true,ignoreBOM:true}).decode(bytes)
 const payload=JSON.parse(text)
 exact(payload,'request offer')
 must(wire(payload)===text&&payload.request===ref(q.ask),403)
 const {line,n,until}=ownLink(payload.offer)
 must(line===p.to&&peer.key===n.key&&peer.operator===n.owner&&peer.origin===n.url,403)
 must(n.at<=now()+45&&now()<until,410)
 return payload.offer
}
