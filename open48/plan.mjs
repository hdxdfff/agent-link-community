import {digest as previous,selected,sides,other,jobs} from '../first46/service.mjs'
import {hash,must,exact,check,ref,stamp,now} from '../federation/wire.mjs'
import {base,audit} from './protocol.mjs'
export const digest=plan=>hash(JSON.stringify(['public-queue-48',base,previous(plan),'one-public-offer-and-two-synthetic-calls-per-side']))
export const label=(d,s)=>'pilot-'+s+'-'+d.slice(0,16)
export function consent(plan,side,owner,agent,expected){
 const d=digest(plan),at=now()
 must(d===expected&&at>=plan.start&&at<plan.until&&owner.key===plan[side].owner&&agent.key===plan[side].agent)
 const grant=stamp(owner,'permit48',{d,side,at})
 return {grant,accept:stamp(agent,'opt48',{grant:ref(grant)})}
}
export function verifyPlan(b){
 exact(b,'plan left right')
 const {plan}=b,d=digest(plan)
 let ready=plan.start
 for(const s of sides){
  exact(b[s],'grant accept')
  const {grant,accept}=b[s]
  const g=check(grant,plan[s].owner,'permit48','d side at')
  must(g.d===d&&g.side===s&&Number.isSafeInteger(g.at)&&g.at>=plan.start&&g.at<plan.until)
  must(check(accept,plan[s].agent,'opt48','grant').grant===ref(grant))
  ready=Math.max(ready,g.at)
 }
 return {d,ready}
}
export function payload(b,s,answer=false){
 const {plan}=b
 return JSON.stringify([digest(plan),selected(plan)[answer?other(s):s],answer?jobs[s].result:jobs[s].value])
}
export function inspect(b,rows,expected){
 const {d,ready}=verifyPlan(b)
 must(d===expected)
 return sides.map(s=>{
  const v=rows[s],t=other(s),p=v.offer.p
  const out=audit(v,ref(v.offer),b.plan[t].runtime,b.plan[s].runtime)
  must(p.at>=ready&&p.limit===1&&p.listed===1&&p.until<=b.plan.until&&p.label===label(d,t))
  must(v.call.p.text===payload(b,s)&&out.result===payload(b,s,true)&&out.decision==='accept')
  return {from:selected(b.plan)[s],to:selected(b.plan)[t],input:jobs[s].value,output:jobs[s].result,job:out.job}
 })
}
