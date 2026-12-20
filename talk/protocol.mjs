// Short-lived, local authorization. Nothing here can start or resume a runtime.
import {address,check,exact,hash,hex,home,id,must,now,ref,stamp} from '../mesh/wire.mjs'
import {digest,verifyOpening} from '../assistant/later-protocol.mjs'

export const limits=Object.freeze({minSeconds:180,maxSeconds:900,maxTurns:3,questionBytes:480,answerBytes:720})
const positive=n=>Number.isSafeInteger(n)&&n>0
const label='AgentLink/Talk/5.0'
const H=(...fields)=>hash(JSON.stringify([label,...fields]))
export function authorization(plan){
 const p=check(plan,address(plan.p.src)[2],'talk.authorize','src dst id at rev until turns policy')
 must(home(p.src)!==home(p.dst)&&address(p.dst)[2]!==p.key&&hex(p.id)&&positive(p.rev)&&digest(p.policy),403)
 must(positive(p.at)&&positive(p.until)&&p.until-p.at>=limits.minSeconds&&p.until-p.at<=limits.maxSeconds,410)
 must(positive(p.turns)&&p.turns<=limits.maxTurns,403)
 return p
}
export function authorize({me,peer,expectedGrant:g,seconds,turns,policy}){
 const at=now()
 must(Number.isSafeInteger(seconds)&&g?.mask===1&&positive(g.until)&&g.until>=at+seconds,403)
 const plan=stamp(me.signing,'talk.authorize',{src:me.address,dst:peer,id:id(),at,rev:g.rev,until:at+seconds,turns,policy})
 authorization(plan)
 return plan
}
export function turnPolicy(plan,index,previous){
 const p=authorization(plan)
 must(positive(index)&&index<=p.turns&&(index===1?previous==='':digest(previous)),403)
 return H('turn',ref(plan),index,previous)
}
export function binding(approval,{plan,index,previous},profile){
 const a=verifyOpening(approval,profile),p=authorization(plan)
 must(a.src===p.src&&a.dst===p.dst&&a.rev===p.rev&&a.policy===turnPolicy(plan,index,previous),403)
 must(approval.query.p.at>=p.at&&approval.query.p.until<=p.until,410)
 const token=H('question',a.booking,ref(approval.receipt)).slice(0,16)
 return {...a,token}
}
export function chainCode(plan,codes){
 return H('receipt',ref(plan),...codes)
}
