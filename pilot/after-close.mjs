// Offline audit only. A signed stop has no transcript digest. It can never
// substitute for the second completion in verifyClosed(), even on a match.
import {isDeepStrictEqual as equal} from 'node:util'
import {check,exact,must} from '../mesh/wire.mjs'
import {agreement,scheduled,localVisit,localScope,positive,verifyBundle} from './protocol.mjs'

export function verifyAfterClose(local,visitorRecord,expected){
 exact(local,'offer approval slot closing closure')
 exact(local.closing,'code')
 exact(local.closure,'closed')
 exact(local.slot,'reservation slot')
 exact(visitorRecord,'bundle closed')
 const {bundle,closed}=visitorRecord
 must(scheduled(bundle?.version)&&local.closing.code===expected,403)
 const v=verifyBundle(bundle,expected),deal=agreement(bundle.offers)
 const h=deal.host,g=1-h
 must(equal(local.offer,bundle.offers[h])&&equal(local.approval,bundle.votes[h])&&
      equal(local.slot.reservation,local.approval)&&equal(local.slot.slot,bundle.votes[g].slot),403)
 const terminal=(record,side)=>{
  const p=check(record,deal.nodes[side].key,'trial.closed','at code side until state summary')
  must(p.side===side&&p.code===expected&&p.until===v.until&&positive(p.at)&&p.at>=v.from&&p.at<v.until,403)
  // Both nodes have already signed their own ack and the answer to their peer.
  must(p.at>=bundle.legs[side].ack.p.at&&p.at>=bundle.legs[1-side].answer.p.at,403)
  return p
 }
 const stop=terminal(local.closure.closed,h),peer=terminal(closed,g)
 must(stop.state==='closed'&&stop.summary===''&&peer.state==='complete'&&peer.summary===v.summary,403)
 must(peer.at>=bundle.legs[h].ack.p.at-10,403)
 return {...(deal.protocol===localVisit?localScope:{}),phase:'closed',status:'cancelled',history:'peer-confirmed',code:v.code,
  peerTranscript:v.summary,hostClosedAt:stop.at,peerSignedAt:peer.at,
  signatures:v.signatures+2,checks:2,acknowledgements:2,completionClosures:1,
  bothClosuresVerified:false,workAuthorized:false,independentOperatorConfirmed:false,
  action:'none',note:'Cancelled locally. The visitor attests to the earlier exchange. No joint completion.'}
}
