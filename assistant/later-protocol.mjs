// Signed authorization for one future /later text from one already authorized identity.
import {address,check,exact,hex,home,must,now,ref} from '../mesh/wire.mjs'

export const laterProfile=Object.freeze({version:'4.7',maxSeconds:3600,maxOpen:3,daily:16,uses:1})
export const maxTime=laterProfile.maxSeconds
export const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const positive=x=>Number.isSafeInteger(x)&&x>0
export function reservation(q,live=false){
 const {src,dst}=q.p
 const p=check(q,address(src)[2],'agent.reserve','src dst id at rev until policy')
 must(home(src)!==home(dst)&&p.key!==address(dst)[2]&&positive(p.rev)&&hex(p.id)&&digest(p.policy),403)
 must(positive(p.at)&&positive(p.until)&&p.until>=p.at+60&&p.until<=p.at+maxTime,410)
 if(live)must(Math.abs(p.at-now())<=60&&p.until>now()+20,410)
 return p
}
export const actions=['agent.waiting','agent.release','agent.report']
export function control(q,live=false){
 const {kind,src,dst}=q.p
 must(actions.includes(kind))
 const p=check(q,address(src)[2],kind,'src dst id at booking')
 must(home(src)!==home(dst)&&p.key!==address(dst)[2]&&hex(p.id)&&positive(p.at)&&digest(p.booking),403)
 if(live)must(Math.abs(p.at-now())<=60,408)
 return p
}
export function verifyOpening(approval,profile){
 exact(approval,'query receipt')
 const {query,receipt}=approval
 const p=reservation(query),a=home(p.src),b=home(p.dst)
 must(Object.hasOwn(profile,a)&&Object.hasOwn(profile,b)&&profile[a].key!==profile[b].key,403)
 const h=check(receipt,profile[a].key,'proof','for at body')
 must(h.for===ref(query)&&positive(h.at)&&Math.abs(h.at-p.at)<=80&&typeof h.body==='string'&&h.body.length<900,403)
 const decision=JSON.parse(h.body)
 exact(decision,'booking opens until rev other')
 const {booking,opens,until,other}=decision
 must(booking===ref(query)&&decision.rev===p.rev&&positive(other)&&positive(opens)&&positive(until),403)
 must(opens>p.at&&opens>=h.at-1&&opens<=Math.max(p.at,h.at)+1&&until>opens+15&&until<=p.until,410)
 return {...decision,src:p.src,dst:p.dst,policy:p.policy}
}
export function status(signed,approval,profile){
 exact(signed,'query receipt')
 const {query,receipt}=signed
 const a=verifyOpening(approval,profile)
 const p=control(query)
 must(p.kind==='agent.report'&&p.src===a.src&&p.dst===a.dst&&p.booking===a.booking,403)
 const h=check(receipt,profile[home(p.src)].key,'proof','for at body')
 must(h.for===ref(query)&&positive(h.at)&&Math.abs(h.at-p.at)<=80&&h.body.length<3000,403)
 const data=JSON.parse(h.body)
 exact(data,'booking receipt state target received sent reply started')
 must(data.booking===a.booking&&ref(data.receipt)===ref(approval.receipt)&&data.receipt.sig===approval.receipt.sig,403)
 must(['armed','working','expired','interrupted','stopped','submitted'].includes(data.state))
 if(data.target===''){
  must(!['working','interrupted','submitted'].includes(data.state)&&data.received===0&&data.sent===0&&data.started===0&&data.reply==='')
 }else{
  must(hex(data.target)&&positive(data.received)&&positive(data.sent)&&positive(data.started))
  must(data.received>=a.opens&&data.sent>=a.opens&&data.sent<a.until&&data.sent<=data.received+60&&data.received<=data.started&&data.started<a.until&&data.started<=h.at)
  if(data.state==='submitted')must(hex(data.reply)&&data.reply!==data.target,403)
  else must(data.reply===''&&data.state!=='armed')
 }
 const {receipt:omit,...result}=data
 return {...result,opens:a.opens,until:a.until}
}
