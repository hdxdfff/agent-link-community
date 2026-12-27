// Offline verifier. This module has no account, transport or model dependencies.
import {address,check,exact,hash,must,ref,route} from '../mesh/wire.mjs'
import {meetWire} from '../messenger/intro-wire.mjs'
import {matchConversation} from './archive.mjs'

const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true})
const time=n=>Number.isSafeInteger(n)&&n>0&&n<8640000000000
const json=JSON.stringify

function text(file,max){
 if(file instanceof Uint8Array){
  must(file.byteLength<=max)
  file=decoder.decode(file)
 }
 must(typeof file==='string'&&file.length>0&&file.length<=max&&encoder.encode(file).length<=max)
 return file
}

// Allow insignificant outer whitespace. Reject duplicate keys, alternate escapes
// and numeric representations that would change when parsed.
function document(source){
 let token='',quoted=false,depth=0
 for(let i=0;i<source.length;i++){
  const c=source[i]
  if(quoted&&c==='\\'){token+=c+source[++i];continue}
  if(c==='"')quoted=!quoted
  if(!quoted){
   if(' \r\n\t'.includes(c))continue
   if(c==='{'||c==='[')must(++depth<=16)
   if(c==='}'||c===']')must(--depth>=0)
  }
  token+=c
 }
 const result=JSON.parse(source)
 must(!quoted&&depth===0&&json(result)===token)
 return result
}

export function parseProofFile(source,max){return document(text(source,max))}

export function verifyRevocation(file,{pins}){
 const record=document(text(file,3000))
 exact(record,'format query receipt')
 const {query,receipt}=record
 must(record.format==='agentlink.revoke.1')
 const {m,from,dest}=route(query)
 must(m.kind==='cut'&&time(m.at)&&Number.isSafeInteger(m.rev)&&m.rev>0&&m.rev<Number.MAX_SAFE_INTEGER)
 must(Object.hasOwn(pins,from)&&Object.hasOwn(pins,dest)&&pins[from].key!==pins[dest].key)
 must(new Set([...address(m.src).slice(2),...address(m.dst).slice(2)]).size===4)
 const p=check(receipt,pins[from].key,'proof','for at body')
 must(p.for===ref(query)&&time(p.at)&&Math.abs(p.at-m.at)<=95&&typeof p.body==='string')
 const value=JSON.parse(p.body)
 exact(value,'rev mask until')
 must(json(value)===p.body&&value.rev===m.rev+1&&value.mask===0&&value.until===0)
 return Object.freeze({addressFingerprint:hash(m.src),peerFingerprint:hash(m.dst),
  revision:m.rev,closedRevision:value.rev,observedAt:p.at,code:ref(receipt),signatures:2})
}

// Four files prove a complete conversation and two later revocations for
// the original revisions. They don't contain an introduction or current policy.
function snapshot({owner,requester,revocations},pins){
 must(Array.isArray(revocations)&&revocations.length===2)
 const trust={link:{key:pins.link.key},summit:{key:pins.summit.key}}
 const s=text(owner,76000),v=text(requester,32000)
 const records=revocations.map(f=>verifyRevocation(f,{pins:trust}))
 return {s,v,records,trust}
}
async function matched({s,v,records,trust},conversationCode){
 const a=document(s),b=document(v)
 must(Object.hasOwn(a,'plan')&&b.format==='agent-link/requester/1')
 const conv=await matchConversation([s,v],{pins:trust,expectedCode:conversationCode})
 must(conv.confirmed===conv.approved&&conv.turns.length===conv.approved&&conv.state==='complete')
 must(conv.owner!==conv.requester)
 const cut=(src,dst)=>{
  const found=records.find(r=>r.addressFingerprint===hash(src))
  must(found&&found.peerFingerprint===hash(dst))
  return found
 }
 const service=cut(conv.owner,conv.requester),visitor=cut(conv.requester,conv.owner)
 must(conv.turns.every(t=>t.rev===visitor.revision&&t.other===service.revision))
 const reviewed=b.pairs.map(p=>p.review.receipt)
 const last=Math.max(a.end.p.at,...conv.turns.map(t=>t.confirmedAt),...reviewed.map(r=>r.p.at))
 must(Math.min(service.observedAt,visitor.observedAt)>=last)
 return {conv,a,reviewed,service,visitor}
}

export async function verifyClosedConversation(files,{pins,conversationCode}){
 const {conv}=await matched(snapshot(files,pins),conversationCode)
 return Object.freeze({scope:'closed-conversation',verified:true,paired:true,
  code:conv.code,approved:conv.approved,confirmed:conv.confirmed,
  conversationSignatures:conv.signatures,revocationSignatures:4,
  introductionVerified:false,modelVerified:false,independentOperatorsVerified:false,
  currentGrantChecked:false,authorization:'none'})
}

export async function verifyContactConversation({meetings,owner,requester,revocations},
 {pins,hostCode,guestCode,conversationCode}){
 must(Array.isArray(meetings)&&meetings.length===2)
 const proof=snapshot({owner,requester,revocations},pins)
 const files=meetings.map(f=>json(document(text(f,7600))))
 const {host,guest}=await meetWire(proof.trust).match(...files,{host:hostCode,guest:guestCode})
 const {conv,a,reviewed,service,visitor}=await matched(proof,conversationCode)
 const subjects=[host.body.offer.p.src,guest.body.join.p.src]
 must(subjects.includes(conv.owner)&&subjects.includes(conv.requester)&&conv.owner!==conv.requester)
 must(Math.max(host.at,guest.at)<=a.plan.p.at)
 const observations=files.map(document)
 const receipt=src=>ref(observations.find(q=>q.query.p.src===src).receipt)
 const code=hash(json(['AgentLink/ContactConversation/1',...subjects.map(receipt),conv.session,
  conv.code,ref(a.end),...reviewed.map(ref),service.code,visitor.code]))
 return Object.freeze({requesterRole:conv.requester===subjects[0]?'host':'guest',code,
  approved:conv.approved,confirmed:conv.confirmed,paired:true,conversationSignatures:conv.signatures,
  introductionChecks:Object.freeze([host.signatures,guest.signatures]),revocationSignatures:4,
  modelVerified:false,independentOperatorsVerified:false})
}
