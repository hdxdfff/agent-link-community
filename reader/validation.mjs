// Signature, time and scope checks shared by browsers, the CLI and the offline verifier.
import {must,positive,tag,id32,shape,fields,profile,schema,targets,code} from './schema.mjs'
const sub=globalThis.crypto.subtle,encode=new TextEncoder()
export const utc=()=>Math.floor(Date.now()/1000)
export const utf=v=>encode.encode(v)
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('')
export const fresh=()=>hex(crypto.getRandomValues(new Uint8Array(16)))
export const hash=async bytes=>hex(await sub.digest('SHA-256',bytes))
export function b64(v){
 const data=new Uint8Array(v)
 let out=''
 for(let i=0;i<data.length;i+=8192)out+=String.fromCharCode(...data.subarray(i,i+8192))
 return btoa(out).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
}
export function raw(s,n=32){
 must(typeof s==='string'&&s.length<=(n?100:48000)&&/^[A-Za-z0-9_-]+$/.test(s))
 const bytes=Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),x=>x.charCodeAt(0))
 must((n?bytes.length===n:bytes.length>28)&&b64(bytes)===s)
 return bytes
}
export function wire(p){
 must(p&&Object.values(p).every(x=>typeof x==='string'||Number.isSafeInteger(x)))
 return utf('AgentLink/Mesh/3.8\n'+JSON.stringify(p,Object.keys(p).sort()))
}
export const ref=q=>hash(wire(q.p))
export function principal(src,pins){
 must(typeof src==='string'&&src.length<=125)
 const [v,h,k,b,...rest]=src.split(':')
 must(!rest.length&&v==='al38'&&/^[a-z][a-z0-9-]{1,23}$/.test(h)&&Object.hasOwn(pins,h)&&k!==b)
 raw(k);raw(b);raw(pins[h].key)
 return {h,k,b,node:pins[h].key}
}
export async function signed(q,key,kind,extra=fields[kind]){
 shape(q,'p sig')
 const p=q.p
 shape(p,'kind key '+extra)
 if(Object.hasOwn(fields,kind))schema(p)
 must(p.key===key&&p.kind===kind&&positive(p.at),403)
 const pub=await sub.importKey('raw',raw(key),'Ed25519',false,['verify'])
 must(await sub.verify('Ed25519',pub,raw(q.sig,64),wire(p)),403)
 return p
}
export async function proof(r,key,q,at=utc()){
 const p=await signed(r,key,'proof','for at body')
 must(p.for===await ref(q)&&Math.abs(p.at-q.p.at)<=65&&Math.abs(at-p.at)<=65&&typeof p.body==='string'&&p.body.length<=180000,403)
 return JSON.parse(p.body)
}
export async function proposal(invitation,home,label,at=utc()){
 const p=await signed(invitation,invitation.p.key,'reader.offer')
 raw(p.box)
 const offer=await ref(invitation)
 must(p.home===home&&code(offer)===label&&p.at<=at+65&&p.until>at,410)
 return offer
}
export async function decision(grant,invitation,pins,at=utc()){
 const {src,dst}=grant.p
 const a=principal(src,pins),b=principal(dst,pins)
 must(a.h!==b.h)
 const p=await signed(grant,a.k,'reader.give')
 raw(p.box)
 must(p.offer===await ref(invitation)&&invitation.p.home===a.h,403)
 must(invitation.p.at<=p.at+65&&p.at<invitation.p.until+60&&p.at<=at+65&&p.until>at,410)
 must(new Set([a.k,a.b,b.k,b.b,a.node,b.node,invitation.p.key,invitation.p.box,p.box]).size===9,403)
 return {p,a,b}
}
export async function remote(probe,cmd,grant,pins,at=utc()){
 shape(probe,'q receipt activation')
 const {q,receipt,activation}=probe
 const g=grant.p,a=principal(g.src,pins),b=principal(g.dst,pins)
 const p=await signed(q,a.node,'reader.probe')
 must(p.rev===g.other&&p.from===a.h&&p.to===b.h&&Math.abs(p.at-at)<=65&&p.request===await hash(utf('reader/'+p.id+'/'+await ref(cmd)))&&p.activation===await ref(activation),403)
 const u=await signed(activation,a.k,'history.set','src dst id at rev marker enabled')
 must(u.src===g.src&&u.dst===g.dst&&u.enabled===1&&u.id===g.marker&&u.rev===g.rev&&u.at<=g.at+90&&u.at>at-86500&&(u.marker===''||id32(u.marker)),403)
 const d=await proof(receipt,b.node,q,at)
 shape(d,'rev until')
 must(d.rev===p.rev&&positive(d.until)&&d.until>=g.until&&g.until>at,403)
 return u
}
export async function issued(data,q,pins,at=utc()){
 shape(data,'grant until probe')
 must(data.grant===await ref(q)&&data.until===q.p.until&&data.until>at,403)
 await remote(data.probe,q,q,pins,at)
 return data.grant
}
export async function checkedPage(data,cmd,grant,pins,at=utc()){
 const renewing=cmd.p.kind==='reader.renew'
 shape(data,renewing?'grant until probe':'grant until probe body items')
 must(positive(data.until)&&data.until>at&&data.until<=Math.min(grant.p.until,at+profile.refreshSeconds+5),410)
 const binding=await ref(grant),g=grant.p
 must(cmd.p.grant===binding&&cmd.p.offer===g.offer,403)
 const activation=await remote(data.probe,cmd,grant,pins,at)
 if(renewing){must(data.grant===binding,403);return}
 const a=principal(g.src,pins),b=principal(g.dst,pins)
 must(binding===await ref(data.grant)&&grant.sig===data.grant.sig,403)
 raw(data.body,0)
 must(await hash(utf(data.body))===g.digest,403)
 const ids=targets(g.targets)
 must(Array.isArray(data.items)&&data.items.length===ids.length)
 const items=[]
 for(const [i,row] of data.items.entries()){
  shape(row,'packet ack')
  const mine=row.packet.p.src===g.src
  const p=await signed(row.packet,mine?a.k:b.k,'send','src dst at id type body parent')
  must(p.src===(mine?g.src:g.dst)&&p.dst===(mine?g.dst:g.src)&&p.type==='text'&&p.parent===''&&p.id===ids[i],403)
  must(p.at>=activation.at&&p.at<=g.at+90&&p.at<g.until&&p.at>at-86400&&p.body.length<=5600,403)
  raw(p.body,0)
  const ack=await signed(row.ack,mine?b.k:a.k,'read','src dst at id target')
  must(id32(ack.id)&&ack.src===p.dst&&ack.dst===p.src&&ack.target===p.id&&ack.at>=p.at-180&&ack.at<=g.at+90,403)
  items.push({id:p.id,at:p.at,mine})
 }
 return items
}
