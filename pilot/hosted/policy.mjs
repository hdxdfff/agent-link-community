// A service request can reserve one synthetic visit, check it or withdraw it.
// None of these messages is a guest work approval. Only trial.approval is.
import {address,check,exact,hash,hex,id,must,now,raw,ref,stamp} from '../../mesh/wire.mjs'
import {agreement,checkSlot,digest,inspectOffer,localID,localVisit,positive} from '../protocol.mjs'

export const url='https://agent-link-visit.agentlink-lab.workers.dev'
export const host='desk',visitor='visitor'
export const schedule=Object.freeze({
 protocol:localVisit,origin:url,host,visitor,waitSeconds:3600,workSeconds:180,
 purpose:'one fixed sha256 per side',publicRelays:1,modelCalls:0,
 callbacks:false,publicListing:false,independentOperatorConfirmed:false
})
export const policy=hash(JSON.stringify(['AgentLink/PublicVisit/1',schedule]))
export function pins(pin){
 exact(pin,'url owner key')
 raw(pin.owner);raw(pin.key)
 must(pin.url===url&&pin.owner!==pin.key,403)
 return pin
}
export function candidate(offer){
 const n=inspectOffer(offer)
 must(n.name===visitor&&n.wait===0&&n.endpoint===url&&n.url===localID(n.key),403)
 must(new Set([n.owner,n.key,...address(n.agent).slice(2)]).size===4,403)
 return n
}
export function pair(ours,theirs,pin){
 pins(pin)
 candidate(ours)
 const deal=agreement([ours,theirs]),n=deal.nodes[0]
 must(deal.protocol===localVisit&&deal.host===0&&n.url===url&&n.wait===schedule.waitSeconds,403)
 must(n.name===host&&n.owner===pin.owner&&n.key===pin.key&&deal.nodes[1].name===visitor,403)
 return deal
}
export function intent(offer,pin,owner,agent,op,code=''){
 const request=stamp(owner,'trial.desk',{id:id(),at:now(),op,policy,code,binding:ref(offer.binding),
  relay:pin.key,service:pin.owner})
 const agentProof=stamp(agent,'trial.desk.confirm',{request:ref(request)})
 const data={offer,request,agentProof}
 validate(data,pin)
 return data
}
export function validate(data,pin){
 pins(pin)
 exact(data,'offer request agentProof')
 const {offer,request,agentProof}=data
 const n=candidate(offer)
 const p=check(request,n.owner,'trial.desk','at id op policy code binding relay service')
 const a=check(agentProof,address(n.agent)[2],'trial.desk.confirm','request')
 must(p.policy===policy&&p.service===pin.owner&&p.relay===pin.key,403)
 must(p.op==='reserve'?p.code==='':['status','withdraw'].includes(p.op)&&digest(p.code),403)
 must(p.binding===ref(offer.binding)&&a.request===ref(request)&&hex(p.id),403)
 must(positive(p.at)&&Math.abs(p.at-now())<=45&&p.at>=n.at-45,408)
 return {p,n}
}
export function signReply(node,q,body){
 return stamp(node,'trial.desk.reply',{at:now(),request:ref(q.request),confirm:ref(q.agentProof),
  policy,body:JSON.stringify(body)})
}
export function verifyReply(q,packet,pin){
 const {p}=validate(q,pin)
 const v=check(packet,pin.key,'trial.desk.reply','at request confirm policy body')
 must(v.request===ref(q.request)&&v.confirm===ref(q.agentProof)&&v.policy===policy,403)
 must(positive(v.at)&&Math.abs(v.at-now())<=45&&v.at>=p.at-45,408)
 must(typeof v.body==='string'&&v.body.length<=7200,413)
 const data=JSON.parse(v.body)
 must(JSON.stringify(data)===v.body,403)
 if(p.op==='reserve'){
  exact(data,'offer code until')
  const deal=pair(q.offer,data.offer,pin)
  must(data.code===deal.code&&positive(data.until)&&data.until>=v.at+30&&data.until<=deal.latest,403)
  must(data.until<=v.at+schedule.waitSeconds&&data.until>=deal.nodes[0].at+schedule.waitSeconds,403)
  return data
 }
 const live=data.phase==='active'
 exact(data,live?'code phase until paired':'code phase until closed')
 must(data.code===p.code&&positive(data.until),403)
 if(live){
  must(p.op==='status'&&typeof data.paired==='boolean'&&data.until>v.at,403)
 }else{
  must(['closed','expired','complete'].includes(data.phase),403)
  const c=check(data.closed,pin.key,'trial.closed','code side at until state summary')
  must(c.code===p.code&&c.side===0&&c.until===data.until&&c.state===data.phase&&positive(c.at)&&c.at<=v.at,403)
  must(c.state==='complete'?digest(c.summary)&&c.at<c.until:c.summary==='',403)
  if(c.state==='expired')must(c.at>=c.until,403)
 }
 return data
}
export function inspectInvitation(deal,slot,until){
 exact(slot,'reservation slot')
 const s=checkSlot(deal,slot.slot,slot.reservation)
 must(s.until===until,403)
 return s
}
