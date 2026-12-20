// Explicitly bounded, two-way first contact with an application-controlled service.
import {check,stamp,ref,id,now,must,exact,hash,hex} from '../mesh/wire.mjs'
import {agreement,checkPermit,publicID,parseID,compare} from '../exchange/protocol.mjs'

export const purpose='AgentLink/PublicCheck/1'
export const limits=Object.freeze({version:'4.8',seconds:600,requests:2,results:2,modelCalls:0,startsPerHour:3,slots:6,startsPerDay:16})
export const scope='Two synthetic SHA-256 requests, one per direction. No chat, tools or model. Ten minutes maximum.'
export const policyTag=hash(JSON.stringify([purpose,limits,scope]))
const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
const validTime=t=>Number.isSafeInteger(t)&&t>0
export function pairing(profile,guest,service,deadline){
 must(validTime(deadline))
 const a=parseID(guest),b=parseID(service)
 must(a.name==='link'&&b.name==='summit',403)
 const base=agreement(profile,guest,service)
 must(base.nodes[0]==='link'&&base.nodes[1]==='summit',403)
 const trial=hash(JSON.stringify([purpose,base.trial,limits.seconds,deadline,scope]))
 return Object.freeze({...base,trial,short:true,deadline})
}
export function signedRequest(profile,me,owner,action,ticket=''){
 const guest=publicID(me.address,owner.key)
 must(me.homeKey===profile.link.key&&parseID(guest).name==='link',403)
 const q=stamp(owner,'public.check',{purpose,guest,action,ticket,home:profile.link.key,server:profile.summit.key,id:id(),at:now()})
 const binding=stamp(me.signing,'public.participant',{parent:ref(q)})
 const out={q,binding}
 verifyRequest(profile,out,true)
 return out
}
export function verifyRequest(profile,request,live=false){
 exact(request,'q binding')
 const {q,binding}=request
 const {controller,key,name}=parseID(q.p.guest)
 const p=check(q,controller,'public.check','purpose guest action ticket home server id at')
 must(name==='link'&&p.purpose===purpose&&p.server===profile.summit.key&&p.home===profile.link.key,403)
 must(p.server!==p.home&&hex(p.id)&&validTime(p.at))
 must(['join','recover','step','stop','status'].includes(p.action))
 must(p.action==='join'?p.ticket==='':digest(p.ticket))
 const b=check(binding,key,'public.participant','parent')
 must(b.parent===ref(q),403)
 if(live)must(Math.abs(now()-p.at)<=45,408)
 return p
}
export function offerDetails(profile,enrollment,live=false){
 exact(enrollment,'request receipt')
 // Verify the recorded join against the relay's signed acceptance time.
 // Incoming control packets still require their own fresh timestamp.
 const {request,receipt}=enrollment,p=verifyRequest(profile,request)
 const h=check(receipt,profile.summit.key,'proof','for at body')
 must(p.action==='join'&&h.for===ref(request.q)&&validTime(h.at)&&Math.abs(h.at-p.at)<=45,403)
 must(typeof h.body==='string'&&h.body.length<1600)
 const data=JSON.parse(h.body)
 exact(data,'guest service trial validUntil')
 const pair=pairing(profile,p.guest,data.service,data.validUntil)
 must(data.guest===p.guest&&data.trial===pair.trial&&data.validUntil===Math.min(p.at,h.at)+limits.seconds,403)
 if(live)must(h.at<=now()+45&&p.at<=now()+45&&now()<data.validUntil,410)
 return {pair,ticket:ref(receipt),issued:h.at,validUntil:data.validUntil}
}
export function verifyPublic(bundle,profile){
 exact(bundle,'version enrollment proofs')
 must(bundle.version===purpose)
 const {pair,issued,validUntil}=offerDetails(profile,bundle.enrollment)
 const outcome=compare(pair,bundle.proofs)
 for(const record of bundle.proofs){
  const vote=checkPermit(pair,record.side,record.legs[record.side].permit)
  must(vote.at>=validUntil-limits.seconds&&vote.at<validUntil&&vote.until===validUntil&&vote.until-vote.at<=limits.seconds,403)
 }
 return {...outcome,mode:'official-test-agent',seconds:limits.seconds,modelCalls:0,
  externalParticipantConfirmed:false,operator:'project-hosted relays'}
}
