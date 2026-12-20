import {address,check,exact,must,ref,stamp,now} from '../mesh/wire.mjs'
import {messengerPins} from '../assistant/receipt.mjs'
import {verifyLater} from '../assistant/later-receipt.mjs'
import {authorization,binding,chainCode} from './protocol.mjs'

function replay(plan,rounds,profile){
 const p=authorization(plan)
 must(Array.isArray(rounds)&&rounds.length<=p.turns,403)
 const codes=[],ids=new Set()
 let other,until,last=p.at,signatures=1
 for(const r of rounds){
  const index=codes.length+1
  const a=binding(r.approval,{plan,index,previous:codes.at(-1)||''},profile)
  const result=verifyLater(r,profile)
  other??=a.other
  until??=a.until
  must(a.other===other&&a.until<=until&&a.opens>last,403)
  until=a.until
  for(const unique of [a.booking,result.request,result.reply]){
   must(!ids.has(unique),403)
   ids.add(unique)
  }
  // Both timestamps come from one pinned home relay, not a peer clock.
  last=r.read.receipt.p.at
  must(last>=result.started&&last<=a.until,410)
  codes.push(result.code)
  signatures+=result.signatures
 }
 return {code:chainCode(plan,codes),signatures,last}
}
export function seal(me,plan,rounds,profile=messengerPins){
 const {code}=replay(plan,rounds,profile)
 const end=stamp(me.signing,'talk.end',{session:ref(plan),at:now(),code,count:rounds.length})
 const record={plan,rounds,end}
 verifyTalk(record,profile)
 return record
}
export function verifyTalk(record,profile=messengerPins){
 exact(record,'plan rounds end')
 const {plan,rounds,end}=record
 const {code,signatures,last}=replay(plan,rounds,profile)
 const p=check(end,address(plan.p.src)[2],'talk.end','session at code count')
 must(p.session===ref(plan)&&p.code===code&&p.count===rounds.length,403)
 must(Number.isSafeInteger(p.at)&&p.at>=last-60&&p.at>=plan.p.at,410)
 return {state:p.count===plan.p.turns?'complete':'stopped',confirmed:p.count,approved:plan.p.turns,
  until:plan.p.until,code,signatures:signatures+1,modelExecutionIndependentlyVerified:false}
}
