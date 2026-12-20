// An owner signs a single contact, service origin and synthetic handoff.
// Network availability is separate from either party's explicit consent.
import {address,check,exact,hash,home,id,must,now,ref,route,stamp,types} from '../mesh/wire.mjs'
import {checkEvidence,evidence,inspectProof,origin,version} from './accord.mjs'

export const masks=['request','result'].reduce((m,k)=>m|(1<<types.indexOf(k)),0)
export const homes=['link','summit']
const seconds=900
export function offer(owner,agent,side,handoff,pins){
 const receipt=stamp(owner,'handoff.offer',{agent:agent.address,side,handoff,relay:pins[homes[side]].key,origin,at:now(),id:id()})
 inspect(receipt,side,handoff,pins)
 return receipt
}
function inspect(input,i,handoff,pins){
 const p=check(input,input.p.key,'handoff.offer','agent side handoff relay origin at id')
 must(p.side===i&&p.handoff===handoff&&p.origin===origin&&home(p.agent)===homes[i]&&p.relay===pins[homes[i]].key,403)
 must(Number.isSafeInteger(p.at)&&p.at>0&&typeof p.id==='string'&&/^[0-9a-f]{32}$/.test(p.id))
 return p
}
export function pair(offers,pins){
 must(Array.isArray(offers)&&offers.length===2)
 const data=evidence(offers[0].p.handoff)
 const parties=offers.map((o,i)=>inspect(o,i,data.handoff_id,pins))
 const keys=parties.flatMap(p=>[p.key,p.relay,...address(p.agent).slice(2)])
 must(new Set(keys).size===8,403)
 const code=hash(JSON.stringify([version,origin,seconds,masks,checkEvidence(data),...offers.map(ref)]))
 return {parties,code,data}
}
export function approve(owner,deal,side){
 const grant=stamp(owner,'handoff.approve',{code:deal.code,side,at:now(),duration:seconds,
  action:side===0?'rest.create.once':'a2a.verify.once',id:id()})
 checkGrant(grant,deal,side)
 return grant
}
export function checkGrant(grant,deal,side,at=now()){
 const p=check(grant,deal.parties[side].key,'handoff.approve','code side at duration action id')
 must(p.side===side&&p.code===deal.code&&p.duration===seconds&&p.action===(side===0?'rest.create.once':'a2a.verify.once'),403)
 must(Number.isSafeInteger(p.at)&&Number.isSafeInteger(at)&&typeof p.id==='string'&&/^[0-9a-f]{32}$/.test(p.id))
 const first=Math.min(...deal.parties.map(a=>a.at)),last=Math.max(...deal.parties.map(a=>a.at))
 must(p.at>=last&&p.at<=first+3600&&at>=p.at&&at<p.at+p.duration,410)
 return p.at+p.duration
}
export function checkReport(result,proof,deal){
 const what=inspectProof(deal.data,proof)
 exact(result,'valid hashMatch mode serviceSignatureValid proofId hash call')
 must(result.valid===true&&result.hashMatch===true&&result.hash===what.hash&&result.mode===what.mode&&
  result.proofId===proof.proof_id&&result.serviceSignatureValid===(what.signed?true:null),403)
 must(typeof result.call==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(result.call))
}
// Pair each encrypted packet with its participants' signed observations.
// Even both signatures together do not prove the independence of operators.
export function mark(key,packet,deal,side,role,summary){
 const m=route(packet).m
 const r=stamp(key,'handoff.mark',{code:deal.code,role,tag:ref(packet),id:m.id,at:now(),summary})
 checkMark(r,packet,deal,side,role,summary)
 return r
}
export function checkMark(mark,packet,deal,side,role,summary){
 must(['sent','read'].includes(role)&&[0,1].includes(side))
 const {m}=route(packet),peer=1-side
 must(m.kind==='send'&&m.src===deal.parties[side].agent&&m.dst===deal.parties[peer].agent&&m.type===(side===0?'request':'result'),403)
 const key=address(role==='sent'?m.src:m.dst)[2]
 const p=check(mark,key,'handoff.mark','code role tag id at summary')
 must(typeof summary==='string'&&/^[0-9a-f]{64}$/.test(summary)&&p.code===deal.code&&p.summary===summary&&p.role===role&&p.id===m.id&&p.tag===ref(packet),403)
 must(Number.isSafeInteger(p.at)&&p.at>=m.at-5&&p.at<m.at+seconds,410)
 return p
}
export function reference(proof,result){
 const value=[version,proof.proof_id,proof.hash,proof.created_at,proof.integrity_mode]
 if(result)value.push(result.call,result.valid,result.hashMatch,result.serviceSignatureValid)
 return hash(JSON.stringify(value))
}
