// Narrow operator trial. No user-selected payload, grant type, URL path or model.
// All public checks work offline with the comparison code agreed out of band.
import {address,check,exact,hash,hex,home,id,must,now,raw,ref,stamp,D} from '../mesh/wire.mjs'
import {pairing} from '../joint/evidence.mjs'
export const version='AgentLink/OperatorTrial/1'
export const maxWindow=600
export const appointment='AgentLink/OperatorAppointment/1'
export const maxWait=12*3600
const validWait=s=>must(Number.isSafeInteger(s)&&s>=0&&s<=maxWait&&s%3600===0,403)
export const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
export const positive=t=>Number.isSafeInteger(t)&&t>0
const two=a=>must(Array.isArray(a)&&a.length===2)
const time=(at,left,right)=>must(positive(at)&&at>=left&&at<=right,410)
export function validOrigin(s){
 must(typeof s==='string'&&/^https:\/\/[a-z0-9][a-z0-9-]{0,61}[a-z0-9]\.[a-z0-9][a-z0-9-]{0,61}[a-z0-9]\.workers\.dev$/.test(s),403)
 return s
}
export function validName(s){
 must(typeof s==='string'&&/^[a-z][a-z0-9-]{1,23}$/.test(s)&&!['constructor','prototype'].includes(s))
 return s
}
export function cardIdentity(card){
 const p=check(card,card.p.key,'trial.card','at origin name operator')
 validOrigin(p.origin);validName(p.name);raw(p.operator)
 must(positive(p.at)&&p.key!==p.operator,403)
 return p
}
export function issueOffer(card,operator,agent,wait){
 if(wait!==undefined)validWait(wait)
 const c=cardIdentity(card)
 must(c.operator===operator.key&&Math.abs(c.at-now())<=75&&home(agent)===c.name,403)
 const offer={card,binding:stamp(operator,'trial.offer',{card:ref(card),agent,at:now(),id:id(),...(wait===undefined?{}:{wait})})}
 inspectOffer(offer)
 return offer
}
export function inspectOffer(offer){
 exact(offer,'card binding')
 const c=cardIdentity(offer.card)
 const later=Object.hasOwn(offer.binding.p,'wait')
 const b=check(offer.binding,c.operator,'trial.offer','id at agent card'+(later?' wait':''))
 if(later)validWait(b.wait)
 must(hex(b.id)&&b.card===ref(offer.card)&&home(b.agent)===c.name,403)
 time(b.at,c.at-75,c.at+75)
 return {name:c.name,url:c.origin,key:c.key,owner:c.operator,agent:b.agent,at:b.at,expires:b.at+D,...(later?{wait:b.wait}:{})}
}
export function agreement(offers){
 two(offers)
 const ordered=offers.map(offer=>({node:inspectOffer(offer),offer})).sort((a,b)=>a.node.name<b.node.name?-1:1)
 const nodes=ordered.map(x=>x.node),entries=ordered.map(x=>x.offer)
 const pins=Object.fromEntries(nodes.map(n=>[n.name,{url:n.url,key:n.key}]))
 const pair=pairing(pins,nodes[0].agent,nodes[1].agent)
 const keys=nodes.flatMap(n=>[n.owner,n.key,...address(n.agent).slice(2)])
 must(new Set(keys).size===8,403)
 const scheduled=nodes.some(n=>Object.hasOwn(n,'wait'))
 const host=nodes.findIndex(n=>n.wait>0)
 if(scheduled)must(host>=0&&nodes[1-host].wait===0,403)
 const protocol=scheduled?appointment:version
 const code=hash(JSON.stringify([protocol,'one fixed sha256 per side',maxWindow,pair.trial,...entries.map(x=>ref(x.binding))]))
 const commonNamespace=nodes[0].url.split('.').slice(1).join('.')===nodes[1].url.split('.').slice(1).join('.')
 return {code,nodes,entries,protocol,host,commonNamespace,earliest:Math.max(...nodes.map(n=>n.at)),latest:Math.min(...nodes.map(n=>n.expires))}
}
export const marker=(deal,i)=>deal.protocol+'/'+deal.code+'/'+i
export function permit(deal,i,operator,agent,seconds=maxWindow,hosted=false){
 must(deal.protocol===version,403)
 const n=deal.nodes[i]
 must(n.owner===operator.key&&agent.key===address(n.agent)[2]&&Number.isSafeInteger(seconds)&&seconds>=30&&seconds<=maxWindow,403)
 const at=now(),until=at+seconds
 must(typeof hosted==='boolean')
 const owner=stamp(operator,'trial.permit',{code:deal.code,side:i,at,until,id:id(),...(hosted?{hosted:1}:{})})
 const job=stamp(agent,'trial.request',{code:deal.code,side:i,at,until,permit:ref(owner),input:marker(deal,i)})
 const vote={owner,job}
 checkPermit(deal,i,vote)
 return vote
}
// An appointment is a separate bilateral mode. A slot is never a work permit.
// The guest approval pins the host's node signature and the exact reservation.
export function reserve(deal,i,operator,agent){
 must(deal.protocol===appointment&&i===deal.host,403)
 const at=now(),until=at+deal.nodes[i].wait
 must(until<=deal.latest,410)
 return approval(deal,i,operator,agent,at,until)
}
function approval(deal,i,operator,agent,at,until,slot){
 const host=i===deal.host
 const owner=stamp(operator,'trial.approval',{code:deal.code,side:i,at,until,id:id(),
  ...(host?{hosted:1,work:maxWindow}:{accept:ref(slot)})})
 const job=stamp(agent,'trial.request',{code:deal.code,side:i,at,until,permit:ref(owner),input:marker(deal,i)})
 const vote=host?{owner,job}:{owner,job,slot}
 checkPermit(deal,i,vote)
 return vote
}
export function slotFor(deal,key,vote){
 const i=deal.host
 must(deal.protocol===appointment&&key.key===deal.nodes[i].key,403)
 const p=checkPermit(deal,i,vote)
 const at=now()
 time(at,p.at,p.until-1)
 return stamp(key,'trial.slot',{code:p.code,side:i,at,until:p.until,owner:ref(vote.owner),job:ref(vote.job)})
}
export function checkSlot(deal,slot,reservation){
 const i=deal.host
 must(deal.protocol===appointment,403)
 const p=check(slot,deal.nodes[i].key,'trial.slot','code side at until owner job')
 must(p.code===deal.code&&p.side===i&&digest(p.owner)&&digest(p.job),403)
 time(p.until,deal.earliest,deal.latest)
 time(p.at,p.until-deal.nodes[i].wait,p.until-1)
 if(reservation!==undefined){
  const h=checkPermit(deal,i,reservation)
  must(h.until===p.until&&ref(reservation.owner)===p.owner&&ref(reservation.job)===p.job,403)
 }
 return p
}
export function visit(deal,i,operator,agent,invitation,seconds=maxWindow){
 must(deal.protocol===appointment&&i===1-deal.host,403)
 exact(invitation,'reservation slot')
 must(invitation.reservation&&Number.isSafeInteger(seconds)&&seconds>=30&&seconds<=maxWindow,403)
 const p=checkSlot(deal,invitation.slot,invitation.reservation)
 const at=now()
 time(at,p.at,p.until-30)
 return approval(deal,i,operator,agent,at,Math.min(at+seconds,p.until),invitation.slot)
}
function checkAppointment(deal,i,vote){
 const n=deal.nodes[i],isHost=i===deal.host
 exact(vote,isHost?'owner job':'owner job slot')
 const p=check(vote.owner,n.owner,'trial.approval','code side at until id '+(isHost?'hosted work':'accept'))
 const j=check(vote.job,address(n.agent)[2],'trial.request','code side at until permit input')
 must(hex(p.id)&&p.code===deal.code&&p.side===i&&j.permit===ref(vote.owner)&&j.side===i&&j.code===p.code&&j.input===marker(deal,i),403)
 time(p.at,deal.earliest-60,deal.latest)
 if(isHost){
  must(p.hosted===1&&p.work===maxWindow&&p.until===p.at+n.wait,403)
  time(p.until,p.at+3600,deal.latest)
 }else{
  const s=checkSlot(deal,vote.slot)
  must(p.accept===ref(vote.slot),403)
  time(p.at,s.at,s.until-30)
  time(p.until,p.at+30,Math.min(p.at+maxWindow,s.until))
 }
 must(j.at===p.at&&j.until===p.until,403)
 return p
}
export function checkPermit(deal,i,vote){
 if(deal.protocol===appointment)return checkAppointment(deal,i,vote)
 exact(vote,'owner job')
 const n=deal.nodes[i]
 const hosted=Object.hasOwn(vote.owner.p,'hosted')
 const p=check(vote.owner,n.owner,'trial.permit','code side at until id'+(hosted?' hosted':''))
 must(!hosted||p.hosted===1,403)
 const j=check(vote.job,address(n.agent)[2],'trial.request','code side at until permit input')
 must(hex(p.id)&&p.code===deal.code&&p.side===i&&j.permit===ref(vote.owner)&&j.side===i&&j.code===p.code&&j.input===marker(deal,i),403)
 time(p.at,deal.earliest-60,deal.latest)
 time(p.until,p.at+30,Math.min(p.at+maxWindow,deal.latest))
 must(j.at===p.at&&j.until===p.until,403)
 return p
}
export function windowOf(deal,votes){
 two(votes)
 const p=votes.map((v,i)=>checkPermit(deal,i,v))
 if(deal.protocol===appointment)checkSlot(deal,votes[1-deal.host].slot,votes[deal.host])
 const from=Math.max(p[0].at,p[1].at),until=Math.min(p[0].until,p[1].until)
 must(from<until,410)
 return {from,until}
}
export function checkLeg(deal,votes,i,leg,stage='ack'){
 const {from,until}=windowOf(deal,votes)
 exact(leg,stage==='challenge'?'challenge':stage==='answer'?'challenge answer':'challenge answer ack')
 const local=deal.nodes[i],remote=deal.nodes[1-i]
 const c=check(leg.challenge,local.key,'trial.challenge','code side at request remote')
 must(c.code===deal.code&&c.side===i&&c.request===ref(votes[i].job)&&c.remote===ref(votes[1-i].owner),403)
 time(c.at,from,until-1)
 if(stage==='challenge')return c
 const a=check(leg.answer,remote.key,'trial.answer','at challenge output')
 must(a.challenge===ref(leg.challenge)&&a.output===hash(marker(deal,i)),403)
 time(a.at,c.at-10,until-1);time(a.at,from,until-1)
 if(stage==='answer')return a
 const ack=check(leg.ack,local.key,'trial.ack','at answer')
 must(ack.answer===ref(leg.answer),403)
 time(ack.at,Math.max(from,c.at,a.at-10),until-1)
 return ack
}
export function transcript(deal,votes,legs){
 two(legs)
 const {from,until}=windowOf(deal,votes)
 for(const i of [0,1])checkLeg(deal,votes,i,legs[i])
 const summary=hash(JSON.stringify([deal.protocol,deal.code,...votes.map(v=>ref(v.job)),...legs.map(l=>ref(l.ack))]))
 return {code:deal.code,summary,from,until}
}
export function verifyBundle(bundle,expected){
 exact(bundle,'version offers votes legs')
 must([version,appointment].includes(bundle.version)&&digest(expected))
 const deal=agreement(bundle.offers)
 must(bundle.version===deal.protocol&&deal.code===expected&&ref(deal.entries[0].binding)===ref(bundle.offers[0].binding),403)
 const details=transcript(deal,bundle.votes,bundle.legs)
 const scheduled=deal.protocol===appointment
 return {...details,signatures:scheduled?15:14,...(scheduled?{
  protocol:appointment,reservedAt:bundle.votes[1-deal.host].slot.p.at,
  activeSeconds:details.until-details.from,waitingSeconds:details.from-bundle.votes[1-deal.host].slot.p.at,
  independentOperatorConfirmed:false,modelCalls:0}:{}),engines:['sha256','sha256'],sameNamespace:deal.commonNamespace,
  hosted:deal.nodes.filter((n,i)=>bundle.votes[i].owner.p.hosted===1).map(n=>n.name),
  operators:'independent control requires separate confirmation'}
}
export function verifyClosed(bundle,expected,records){
 const result=verifyBundle(bundle,expected),deal=agreement(bundle.offers)
 two(records)
 for(const i of [0,1]){
  const p=check(records[i],deal.nodes[i].key,'trial.closed','at code side until state summary')
  must(p.code===expected&&p.side===i&&p.until===result.until&&p.state==='complete'&&p.summary===result.summary,403)
  time(p.at,Math.max(result.from,...bundle.legs.map(l=>l.ack.p.at-10)),p.until-1)
 }
 return {...result,signatures:result.signatures+2,closures:2}
}
