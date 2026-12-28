// The signed decision is private by default. Sharing it does not create
// another vote, job, right to work, or permission to contact either party.
import {must,exact,ref,now} from '../federation/wire.mjs'
import {audit,validate} from './protocol.mjs'

export const deliveryOps=Object.freeze(['sharedecision','closedecision','decisionstatus','readdecision','seendecision'])

// A provider's expected context is derived from its own original answer.
// It is never taken solely from a relay response.
export function contextOf(r,service,provider,caller,practice=false){
 audit(r,service,provider,caller,'answer',practice)
 return {practice,service,provider,caller,until:r.offer.p.until,job:ref(r.call),
  claim:ref(r.claim),answer:ref(r.answer),answerAt:r.answer.p.at}
}
export function checkDecision(c,confirm,delivery){
 exact(delivery,'share seen closed')
 const {share,seen,closed}=delivery
 const f=validate(confirm,'confirm',c.caller,c.practice)
 must(f.job===c.job&&f.answer===c.answer&&f.at>=c.answerAt-30&&f.at<c.until,403)
 const same=p=>p.job===c.job&&p.answer===c.answer&&p.confirm===ref(confirm)
 if(share!==null){
  const s=validate(share,'sharedecision',c.caller,c.practice)
  must(same(s)&&s.provider===c.provider&&s.at>=f.at-30&&s.until<=c.until,403)
 }
 if(seen!==null){
  must(share,403)
  const a=validate(seen,'seendecision',c.provider,c.practice)
  must(same(a)&&a.share===ref(share)&&a.at>=share.p.at-30&&a.at<share.p.until,403)
 }
 if(closed!==null){
  const p=validate(closed,'closedecision',c.caller,c.practice)
  must(same(p)&&p.at>=f.at-30&&p.at<c.until,403)
 }
 return f.decision
}

export function auditDelivery(record,delivery,service,provider,caller,practice=false){
 const {job,decision}=audit(record,service,provider,caller,'confirm',practice)
 const c=contextOf(record,service,provider,caller,practice)
 checkDecision(c,record.confirm,delivery)
 const {share,seen,closed}=delivery
 // These are historical statements only. A signed grant is not evidence
 // that the relay still permits a read or that a person saw the result.
 return {service,job,decision,releaseSigned:!!share,providerSigned:!!seen,
  stopSigned:!!closed,signatures:5+Number(!!share)+Number(!!seen)+Number(!!closed),...(practice?{practice}:{}),
  humanReadConfirmed:false,modelExecutionConfirmed:false,workAuthorized:false}
}

export function active(c,share,t=now()){
 return !!share&&share.p.at<=t+30&&t<share.p.until&&share.p.until<=Math.min(c.until,t+600)
}
