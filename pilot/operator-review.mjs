// An optional private comparison of a completed two-relay round.
// This verifier never reads a key file, grants work or contacts a node.
import {check,exact,hash,must,now,ref,stamp} from '../mesh/wire.mjs'
import {agreement,appointment,verifyClosed} from './protocol.mjs'

const kind='trial.receipt-review'
export const reviewFormat='AgentLink/OperatorReview/1'
const life=48*3600
const replyLife=24*3600
const code=/^ALRC1-([AB])-([1-9][0-9]{9})-([A-Za-z0-9_-]{86})$/

export function reviewedRound(receipt,expected){
 exact(receipt,'bundle closures')
 const {bundle,closures}=receipt
 // Only appointments over two public relays produce matching local copies
 // without copying the other party's private record.
 must(bundle.version===appointment,403)
 const result=verifyClosed(bundle,expected,closures)
 const deal=agreement(bundle.offers)
 const first=deal.host
 const binding=hash(JSON.stringify([reviewFormat,deal.protocol,expected,result.summary,
  ...closures.map(x=>ref(x))]))
 return {deal,first,binding,opens:Math.max(...closures.map(x=>x.p.at)),
  expires:result.until+life,result}
}
function fields(r,part,at,before){
 const first=part==='A'
 must(first?before===undefined:part==='B'&&typeof before==='string')
 const side=first?r.first:1-r.first
 return {side,at,binding:r.binding,recipient:r.deal.nodes[1-side].owner,
  prior:first?'none':hash(before)}
}
function time(r,at,t){
 must(Number.isSafeInteger(t)&&Number.isSafeInteger(at)&&at>=r.opens&&at<r.expires&&at<=t+30,410)
}
function decode(r,line,prior,t){
 must(typeof line==='string'&&line.length===105,403)
 const m=code.exec(line)
 must(m&&m[1]===(prior===undefined?'A':'B'),403)
 const [,part,seconds,sig]=m
 const at=Number(seconds)
 time(r,at,t)
 const data=fields(r,part,at,prior)
 const key=r.deal.nodes[data.side].owner
 const p={...data,key,kind}
 check({p,sig},key,kind,'side at binding recipient prior')
 return at
}
export function inspectStart(r,first,t=now()){
 const at=decode(r,first,undefined,t)
 return {at,until:Math.min(at+replyLife,r.expires)}
}
export function signReview(r,operator,side,first,t=now()){
 must(side===0||side===1)
 must(operator.key===r.deal.nodes[side].owner,403)
 const part=side===r.first?'A':'B'
 if(part==='B'){
  const start=inspectStart(r,first,t)
  must(t>=start.at&&t<start.until,410)
 }else must(first===undefined,403)
 time(r,t,t)
 const msg=stamp(operator,kind,fields(r,part,t,first))
 const line=['ALRC1',part,t,msg.sig].join('-')
 decode(r,line,first,t)
 return line
}
export function verifyReview(receipt,expected,review,t=now()){
 const r=reviewedRound(receipt,expected)
 exact(review,'format first reply')
 must(review.format===reviewFormat)
 const {at,until}=inspectStart(r,review.first,t)
 const responded=decode(r,review.reply,review.first,t)
 must(responded>=at&&responded<until,410)
 return {format:reviewFormat,phase:'both-signed',protocol:r.deal.protocol,
  sameNamespace:r.deal.commonNamespace,receiptSignatures:r.result.signatures,
  operatorSignatures:2,closures:2,checks:2,firstAt:at,replyAt:responded,replyUntil:until,
  historical:true,independentOperatorConfirmed:false,humanReviewConfirmed:false,
  modelCalls:0,workAuthorized:false,publicationAuthorized:false}
}
