// Offline verification of a bounded, synthetic REST-to-A2A transfer.
import {isDeepStrictEqual as equal} from 'node:util'
import {check,exact,hash,must,ref,route} from '../mesh/wire.mjs'
import {exchange} from '../station/evidence.mjs'
import {inspectProof,version} from './accord.mjs'
import {pair,checkGrant,checkMark,checkReport,reference,masks,homes} from './pair.mjs'

function signed(state,kind,who,other,node){
 exact(state,'q receipt data')
 const m=route(state.q).m
 must(m.kind===kind&&m.src===who.agent&&m.dst===other.agent,403)
 const p=check(state.receipt,node.key,'proof','for at body')
 must(p.for===ref(state.q)&&typeof p.body==='string'&&Number.isSafeInteger(p.at)&&Math.abs(p.at-m.at)<120,403)
 const value=JSON.parse(p.body)
 must(equal(state.data,value),403)
 return {m,value,at:p.at}
}
function two(list){
 must(Array.isArray(list)&&list.length===2)
}
export function validate(record,pins,expected,issuerPin){
 exact(record,'version offers approvals grants proof result wires marks cuts final')
 must(record.version===version&&typeof expected==='string'&&/^[0-9a-f]{64}$/.test(expected),403)
 const deal=pair(record.offers,pins)
 must(deal.code===expected,403)
 const checkResult=inspectProof(deal.data,record.proof,issuerPin)
 checkReport(record.result,record.proof,deal)
 for(const k of ['approvals','grants','wires','marks','cuts','final'])two(record[k])
 const flow=exchange(pins,record.wires[0],record.wires[1])
 const relayTimes=[]
 for(const i of [0,1]){
  const j=1-i,a=deal.parties[i],b=deal.parties[j],node=pins[homes[i]]
  const g=signed(record.grants[i],'allow',a,b,node)
  const until=checkGrant(record.approvals[i],deal,i,g.m.at)
  const active=at=>checkGrant(record.approvals[i],deal,i,at)
  must(g.m.mask===masks&&g.m.until===until&&g.m.rev===0,403)
  must(equal(g.value,{rev:1,mask:masks,until}),403)
  const end=signed(record.cuts[i],'cut',a,b,node)
  const last=signed(record.final[i],'grant',a,b,node)
  must(end.m.rev===1&&equal(end.value,{rev:2,mask:0,until:0})&&equal(last.value,end.value),403)
  must(last.m.at>=end.m.at&&end.m.at>=g.m.at,403)
  const w=record.wires[i],mark=record.marks[i]
  exact(w,'packet status');exact(mark,'sent read')
  const status=signed(w.status,'status',a,b,node)
  must(status.value.state==='read'&&status.value.tag===ref(w.packet))
  const claim=JSON.parse(status.value.notice.p.claim).p
  const summary=reference(record.proof,i?record.result:undefined)
  const sent=checkMark(mark.sent,w.packet,deal,i,'sent',summary)
  const read=checkMark(mark.read,w.packet,deal,i,'read',summary)
  active(status.m.at)
  must(status.m.at<=end.m.at,410)
  for(const moment of [w.packet.p.at,sent.at,read.at,claim.at]){
   for(const side of [0,1]){
    checkGrant(record.approvals[side],deal,side,moment)
    must(record.grants[side].q.p.at<=moment+5&&moment<=record.cuts[side].q.p.at+5,410)
   }
  }
  must(Math.abs(read.at-claim.at)<120&&status.m.at>=claim.at-5,410)
  relayTimes.push(status.at)
 }
 const when=Date.parse(record.proof.created_at)/1000
 must(when>=record.grants[0].q.p.at-120&&when<=record.wires[0].packet.p.at+120,410)
 const tag=hash(JSON.stringify([version,expected,...record.wires.map(w=>ref(w.packet)),...record.final.map(s=>ref(s.receipt)),reference(record.proof,record.result)]))
 return {verified:true,summary:tag,route:[flow.from,flow.to],verifiedReads:flow.verifiedReads,closures:2,
  serviceHashMatches:true,serviceSignatureVerified:checkResult.signed,issuerPinned:checkResult.issuerPinned,
  recordedMode:checkResult.mode,readConfirmedAt:relayTimes,
  a2aObservation:'recipient-reported',independentOperatorConfirmed:false}
}
