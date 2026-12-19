// Narrow operator trial. No user-selected payload, grant type, URL path or model.
// All public checks work offline with the comparison code agreed out of band.
import {address,check,exact,hash,hex,home,id,must,now,raw,ref,stamp,D} from '../mesh/wire.mjs'
import {pairing} from '../joint/evidence.mjs'
export const version='AgentLink/OperatorTrial/1'
export const maxWindow=600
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
export function issueOffer(card,operator,agent){
 const c=cardIdentity(card)
 must(c.operator===operator.key&&Math.abs(c.at-now())<=75&&home(agent)===c.name,403)
 const offer={card,binding:stamp(operator,'trial.offer',{card:ref(card),agent,at:now(),id:id()})}
 inspectOffer(offer)
 return offer
}
export function inspectOffer(offer){
 exact(offer,'card binding')
 const c=cardIdentity(offer.card)
 const b=check(offer.binding,c.operator,'trial.offer','id at agent card')
 must(hex(b.id)&&b.card===ref(offer.card)&&home(b.agent)===c.name,403)
 time(b.at,c.at-75,c.at+75)
 return {name:c.name,url:c.origin,key:c.key,owner:c.operator,agent:b.agent,at:b.at,expires:b.at+D}
}
export function agreement(offers){
 two(offers)
 const ordered=offers.map(offer=>({node:inspectOffer(offer),offer})).sort((a,b)=>a.node.name<b.node.name?-1:1)
 const nodes=ordered.map(x=>x.node),entries=ordered.map(x=>x.offer)
 const pins=Object.fromEntries(nodes.map(n=>[n.name,{url:n.url,key:n.key}]))
 const pair=pairing(pins,nodes[0].agent,nodes[1].agent)
 const keys=nodes.flatMap(n=>[n.owner,n.key,...address(n.agent).slice(2)])
 must(new Set(keys).size===8,403)
 const code=hash(JSON.stringify([version,'one fixed sha256 per side',maxWindow,pair.trial,...entries.map(x=>ref(x.binding))]))
 const commonNamespace=nodes[0].url.split('.').slice(1).join('.')===nodes[1].url.split('.').slice(1).join('.')
 return {code,nodes,entries,commonNamespace,earliest:Math.max(...nodes.map(n=>n.at)),latest:Math.min(...nodes.map(n=>n.expires))}
}
export const marker=(deal,i)=>version+'/'+deal.code+'/'+i
export function permit(deal,i,operator,agent,seconds=maxWindow,hosted=false){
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
export function checkPermit(deal,i,vote){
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
 const summary=hash(JSON.stringify([version,deal.code,...votes.map(v=>ref(v.job)),...legs.map(l=>ref(l.ack))]))
 return {code:deal.code,summary,from,until}
}
export function verifyBundle(bundle,expected){
 exact(bundle,'version offers votes legs')
 must(bundle.version===version&&digest(expected))
 const deal=agreement(bundle.offers)
 must(deal.code===expected&&ref(deal.entries[0].binding)===ref(bundle.offers[0].binding),403)
 const details=transcript(deal,bundle.votes,bundle.legs)
 return {...details,signatures:14,engines:['sha256','sha256'],sameNamespace:deal.commonNamespace,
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
 return {...result,signatures:16,closures:2}
}
