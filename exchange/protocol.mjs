// Agent Link: an asynchronous two-party, two-home trial. All offline checks
// use locally selected pins and separately exchanged public identities.
import {address,check,exact,hash,hex,home,id,must,now,raw,ref,route,stamp,D} from '../mesh/wire.mjs'
import {pairing} from '../joint/evidence.mjs'

export const protocol='AgentLink/Exchange/1'
export const lifetime=D,mask=12 // request + result only
const product='one-sha256-each',encode=JSON.stringify
const instant=t=>must(Number.isSafeInteger(t)&&t>0)
function within(t,start,end){instant(t);must(t>=start&&t<end,410)}
function two(a){must(Array.isArray(a)&&a.length===2)}
export const publicID=(agent,controller)=>{
 const [,n,signing,box]=address(agent)
 raw(controller)
 must(controller!==signing&&controller!==box)
 return ['al46',n,controller,signing,box].join(':')
}
export function parseID(value){
 must(typeof value==='string'&&value.length<=165)
 const [version,name,controller,key,box]=value.split(':')
 const agent=['al38',name,key,box].join(':')
 must(version==='al46'&&publicID(agent,controller)===value)
 return {name,controller,agent,key}
}
export function agreement(pins,first,second){
 const cards=[first,second].map(parseID)
 const pair=pairing(pins,...cards.map(x=>x.agent))
 const roles=pair.people.map(a=>Object.freeze(cards.find(c=>c.agent===a)))
 const keys=roles.flatMap(r=>[r.controller,...address(r.agent).slice(2),pair.pins[r.name].key])
 must(new Set(keys).size===8,403)
 const trial=hash(encode([protocol,product,lifetime,mask,pair.trial,...roles.map(r=>r.controller)]))
 return Object.freeze({...pair,trial,roles:Object.freeze(roles)})
}
export const marker=(pair,i)=>protocol+'/'+pair.trial+'/'+i
export const messageID=(pair,i,type)=>hash(marker(pair,i)+'/'+type).slice(0,32)
const agent=(pair,i)=>pair.roles[i].key
const homeKey=(pair,i)=>pair.pins[pair.nodes[i]].key
function command(pair,i,envelope,kind){
 const {m}=route(envelope)
 must(m.kind===kind&&m.src===pair.people[i]&&m.dst===pair.people[1-i],403)
 instant(m.at)
 return m
}
function sealed(pair,i,{q,receipt},kind){
 const c=command(pair,i,q,kind)
 const p=check(receipt,homeKey(pair,i),'proof','for at body')
 must(p.for===ref(q)&&typeof p.body==='string'&&p.body.length<=8000,403)
 within(p.at,c.at-90,c.at+181)
 const data=JSON.parse(p.body)
 return {c,t:p.at,data}
}
function grantEnd(pair,start){
 if(pair.short!==true)return start+lifetime
 // A ten-minute check starts at the earlier signed join or offer time.
 // Neither delayed opt-in nor retries can extend the same agreement.
 instant(pair.deadline)
 must(pair.deadline>start&&pair.deadline<=start+600,410)
 return pair.deadline
}
export function consent(pair,i,me,controller){
 must([0,1].includes(i)&&pair.people[i]===me.address&&controller.key===pair.roles[i].controller,403)
 const at=now(),until=grantEnd(pair,at)
 const allow=stamp(me.signing,'allow',{id:id(),at,src:me.address,dst:pair.people[1-i],mask,rev:0,until})
 const owner=stamp(controller,'exchange.permit',{trial:pair.trial,at,until,side:i,scope:product,grant:ref(allow)})
 const job=stamp(me.signing,'exchange.job',{trial:pair.trial,permit:ref(owner),input:marker(pair,i),id:messageID(pair,i,'request')})
 const permit={owner,allow,job}
 checkPermit(pair,i,permit)
 return permit
}
export function checkPermit(pair,i,v){
 exact(v,'owner allow job')
 const g=command(pair,i,v.allow,'allow')
 must(g.rev===0&&g.mask===mask&&g.until===grantEnd(pair,g.at),403)
 const p=check(v.owner,pair.roles[i].controller,'exchange.permit','trial at until side scope grant')
 must(p.trial===pair.trial&&p.at===g.at&&p.until===g.until&&p.side===i&&p.scope===product&&p.grant===ref(v.allow),403)
 const job=check(v.job,agent(pair,i),'exchange.job','trial permit input id')
 must(job.trial===p.trial&&job.permit===ref(v.owner)&&job.input===marker(pair,i)&&job.id===messageID(pair,i,'request'),403)
 return g
}
export function packet(pair,i,msg,type){
 must(type==='request'||type==='result')
 const m=command(pair,i,msg,'send')
 must(m.type===type&&m.id===messageID(pair,i,type),403)
 must(m.parent===(type==='request'?'':messageID(pair,1-i,'request')),403)
 return m
}
export function authorized(pair,i,leg){
 exact(leg,'request permit')
 const p=checkPermit(pair,i,leg.permit),m=packet(pair,i,leg.request,'request')
 within(m.at,p.at,p.until)
 return p
}
export function span(pair,legs){
 two(legs)
 const times=legs.map((l,i)=>authorized(pair,i,l))
 const after=Math.max(...times.map(x=>x.at)),until=Math.min(...times.map(x=>x.until))
 must(after<until,410)
 return {after,until}
}
function relation(pair,i,legs){
 return {trial:pair.trial,side:i,received:ref(legs[1-i].request),sent:ref(legs[i].request),
  origin:ref(legs[1-i].permit.job),local:ref(legs[i].permit.job),id:messageID(pair,i,'result')}
}
// This is the only local service. It has no text, URL, model or tool argument.
export function result(pair,i,legs,me){
 const {after,until}=span(pair,legs)
 const at=now()
 within(at,after,until)
 must(pair.people[i]===me.address)
 return stamp(me.signing,'exchange.result',{...relation(pair,i,legs),at,digest:hash(marker(pair,1-i))})
}
export function checkedAnswer(pair,i,legs,answer){
 const {after,until}=span(pair,legs)
 const p=check(answer,agent(pair,i),'exchange.result','trial side received sent origin local id at digest')
 for(const [k,v] of Object.entries(relation(pair,i,legs)))must(p[k]===v,403)
 within(p.at,after,until)
 must(p.digest===hash(marker(pair,1-i)),403)
 return p
}
function transcript(pair,legs,outcomes){
 two(outcomes)
 const {until}=span(pair,legs)
 const tags=outcomes.map((d,i)=>{
  exact(d,'reply answer')
  const p=checkedAnswer(pair,i,legs,d.answer)
  const m=packet(pair,i,d.reply,'result')
  within(m.at,p.at,until)
  return [ref(legs[i].permit.job),ref(legs[i].request),ref(d.answer),ref(d.reply)]
 })
 return hash(encode([protocol,'completed',pair.trial,...tags]))
}
export function currentGrant(pair,i,witness,permit,closed=false){
 exact(witness,'q receipt')
 const {c,t,data}=sealed(pair,i,witness,'grant')
 exact(data,'rev until mask')
 const p=checkPermit(pair,i,permit)
 must(data.rev===(closed?2:1)&&data.mask===(closed?0:mask)&&data.until===(closed?0:p.until),403)
 must(c.at>=p.at&&t>=p.at-90,403)
 if(!closed)must(c.at<p.until&&t<p.until,410)
 return t
}
function readProof(pair,i,witness,msg,until){
 exact(witness,'q receipt')
 const {c,t,data}=sealed(pair,i,witness,'read')
 exact(data,'id state')
 must(c.target===msg.p.id&&data.id===c.target&&data.state==='read',403)
 within(c.at,msg.p.at-90,until);within(t,msg.p.at-90,until)
 return t
}
function statusProof(pair,i,witness,msg,until){
 exact(witness,'q receipt')
 const {c,t,data}=sealed(pair,i,witness,'status')
 exact(data,'id state tag expires attempts notice')
 must(c.target===msg.p.id&&data.id===c.target&&data.state==='read'&&data.tag===ref(msg)&&data.expires===until,403)
 const h=check(data.notice,homeKey(pair,1-i),'hop','op from to at nonce tag version claim')
 must(h.op==='ack'&&h.from===pair.nodes[1-i]&&h.to===pair.nodes[i]&&hex(h.nonce)&&h.tag===data.tag&&h.version===1,403)
 const r=command(pair,1-i,JSON.parse(h.claim),'read')
 must(r.target===data.id&&t>=h.at-90,403)
 within(h.at,msg.p.at-90,until);within(r.at,msg.p.at-90,until)
 return t
}
export function finish(pair,i,me,{legs,outcomes,granted,reads,statuses,closed}){
 const summary=transcript(pair,legs,outcomes)
 const attestation=stamp(me.signing,'exchange.complete',{trial:pair.trial,summary,side:i,
  closed:ref(closed.receipt),at:now(),evidence:witnessHash(granted,reads,statuses)})
 const proof={protocol,trial:pair.trial,side:i,legs,outcomes,granted,reads,statuses,closed,attestation}
 audit(pair,proof)
 return proof
}
function witnessHash(granted,reads,statuses){
 return hash(encode([protocol,...[granted,...reads,...statuses].map(w=>ref(w.receipt))]))
}
export function audit(pair,proof){
 exact(proof,'protocol trial side legs outcomes granted reads statuses closed attestation')
 const {side:i,legs,outcomes,granted,reads,statuses,closed,attestation}=proof
 must([0,1].includes(i)&&proof.protocol===protocol&&proof.trial===pair.trial,403)
 const summary=transcript(pair,legs,outcomes),{until}=span(pair,legs)
 const g=currentGrant(pair,i,granted,legs[i].permit)
 two(reads);two(statuses)
 const arrivals=reads.map((r,n)=>readProof(pair,i,r,n===0?legs[1-i].request:outcomes[1-i].reply,until))
 const confirmations=statuses.map((r,n)=>statusProof(pair,i,r,n===0?legs[i].request:outcomes[i].reply,until))
 const ended=currentGrant(pair,i,closed,legs[i].permit,true)
 const p=check(attestation,agent(pair,i),'exchange.complete','trial summary side closed at evidence')
 must(p.trial===pair.trial&&p.side===i&&p.summary===summary&&p.closed===ref(closed.receipt),403)
 must(p.evidence===witnessHash(granted,reads,statuses),403)
 instant(p.at)
 must(ended>=Math.max(g,...arrivals,...confirmations)-90&&p.at>=ended-90,403)
 return {trial:pair.trial,summary,side:i,home:pair.nodes[i],locallyClosed:true,
  results:2,recipientReads:2,remoteReads:2,operation:product,until,independentOperatorConfirmed:false}
}
export function compare(pair,proofs){
 two(proofs)
 const reports=proofs.map(p=>audit(pair,p))
 must(reports[0].side!==reports[1].side&&reports[0].summary===reports[1].summary,403)
 return {trial:pair.trial,summary:reports[0].summary,homes:pair.nodes,closures:2,
  requests:2,results:2,reads:4,independentOperatorConfirmed:false}
}
