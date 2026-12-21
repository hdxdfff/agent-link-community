// Signed, purpose-specific consent and receipt. No routes, callbacks or text payloads.
import {Buffer} from 'node:buffer'
import {address,check,exact,hash,hex,must,ref} from '../mesh/wire.mjs'

export const lifetime=1800
export const packetBytes=120318
export const transferLimit=128000
export const profile=Object.freeze({version:1,lifetime,packetBytes,bilateral:true,mask:0})
export const peer=h=>h==='link'?'summit':'link'
export const bit=h=>h==='link'?1:2
export const signedAt=n=>Number.isSafeInteger(n)&&n>0&&n<8640000000000
export const digest=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s)
export const room=pair=>hash(JSON.stringify(['AgentLink/ProofRelay/1/slot',pair]))
export const commitment=(slot,code)=>hash(JSON.stringify(['AgentLink/ProofRelay/1/match',slot,code]))
export const consent=(approval,key,slot)=>hash(JSON.stringify(['AgentLink/ProofRelay/1/consent',approval,key,slot,lifetime]))
export const binding=(approve,file)=>hash(JSON.stringify(['AgentLink/ProofRelay/1/bind',approve,file]))
export const sealCode=state=>hash(JSON.stringify(['AgentLink/ProofRelay/1/receipt',ref(state.linkMatch),ref(state.summitMatch)]))
export const verbs=Object.freeze(['join','put','get','confirm','stop'])
const refs='at id src slot offer other'
export function checkIntent(packet){
 const {src,dst}=packet.p
 const [,home,key,box]=address(src)
 const [,there,pub,lock]=address(dst)
 must(['link','summit'].includes(home)&&there===peer(home)&&new Set([key,box,pub,lock]).size===4)
 const m=check(packet,key,'parcel.intent','at id src dst slot role revision file until binding cut')
 must(hex(m.id)&&digest(m.slot)&&digest(m.file)&&digest(m.binding)&&digest(m.cut)&&signedAt(m.at)&&m.until===m.at+lifetime)
 must(Number.isSafeInteger(m.revision)&&m.revision>0&&m.revision<Number.MAX_SAFE_INTEGER)
 must(m.role==='owner'||m.role==='requester')
 return home
}
export function paired(a,b){
 const p=a.p,q=b.p
 must(p.src===q.dst&&p.dst===q.src&&p.role!==q.role&&p.slot===q.slot&&p.file!==q.file)
 must(p.id!==q.id&&Math.max(p.at,q.at)<Math.min(p.until,q.until))
}
export function checkAck(ack,own,other){
 const p=check(ack,own.p.key,'parcel.accepted',refs+' code')
 must(hex(p.id)&&p.id!==own.p.id&&p.id!==other.p.id&&digest(p.code)&&p.src===own.p.src&&p.offer===ref(own)&&p.other===ref(other))
 must(p.slot===own.p.slot&&signedAt(p.at)&&p.at>=Math.max(own.p.at,other.p.at)-60&&p.at<Math.min(own.p.until,other.p.until))
 return p
}
export function checkQuery(q,offer){
 const m=check(q,offer.p.key,'parcel.exchange',refs+' action receipt')
 must(hex(m.id)&&m.id!==offer.p.id&&m.src===offer.p.src&&m.slot===offer.p.slot&&m.offer===ref(offer)&&verbs.includes(m.action))
 must(signedAt(m.at)&&m.at>=offer.p.at-60&&m.at<offer.p.until,410)
 must(['join','stop'].includes(m.action)?m.other==='':digest(m.other))
 must(m.action==='confirm'?digest(m.receipt):m.receipt==='')
 return m
}
export function checkParcel(text,expected){
 must(typeof text==='string'&&text.length===packetBytes&&hash(text)===expected)
 const file=JSON.parse(text)
 exact(file,'format ephemeral nonce body')
 must(JSON.stringify(file)===text&&file.format==='agentlink.proof-share.1')
 for(const [s,length] of [[file.ephemeral,32],[file.nonce,24],[file.body,90128]]){
  must(typeof s==='string'&&s.length===Math.ceil(length*4/3))
  const bytes=Buffer.from(s,'base64url')
  must(bytes.length===length&&bytes.toString('base64url')===s)
 }
}
export function inspect(state,own){
 exact(state,'slot until link summit uploaded linkMatch summitMatch')
 const home=checkIntent(own),other=peer(home),mine=state[home],theirs=state[other]
 must(state.slot===own.p.slot&&checkIntent(mine)===home&&ref(mine)===ref(own))
 const first=state[home+'Match'],second=state[other+'Match']
 must(Number.isSafeInteger(state.uploaded)&&state.uploaded>=0&&state.uploaded<=3)
 if(theirs===null){
  must(state.uploaded===0&&state.until===own.p.until&&first===null&&second===null)
  return {home,other,phase:'waiting'}
 }
 must(checkIntent(theirs)===other)
 paired(mine,theirs)
 must(state.until===Math.min(mine.p.until,theirs.p.until))
 if(first!==null||second!==null)must(state.uploaded===3)
 if(first!==null)checkAck(first,mine,theirs)
 if(second!==null)checkAck(second,theirs,mine)
 if(first!==null&&second!==null){
  must(first.p.code===second.p.code&&first.p.id!==second.p.id)
  return {home,other,phase:'complete'}
 }
 const phase=first?'accepted':!(state.uploaded&bit(home))?'ready':state.uploaded===3?'available':'uploaded'
 return {home,other,phase}
}
