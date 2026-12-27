import {check,exact,must,now,id,proof,stamp,ref} from '../mesh/wire.mjs'
import {validOrigin,cardIdentity,agreement,verifyBundle,verifyClosed,positive,checkSlot,appointment} from './protocol.mjs'
import {pickupLimit} from './pickup.mjs'
export async function getCard(origin,expected,transport=fetch){
 const r=await transport(validOrigin(origin)+'/v1/pilot/card',{redirect:'error',signal:AbortSignal.timeout(12000)})
 must(r.ok,r.status)
 const text=await r.text()
 must(text.length<2100)
 const card=JSON.parse(text),c=cardIdentity(card)
 must(c.origin===origin&&c.name===expected.name&&c.operator===expected.owner&&
  (!expected.key||expected.key===c.key)&&Math.abs(now()-c.at)<=60,403)
 return card
}
export function signedControl(deal,i,owner,op,vote){
 must(owner.key===deal.nodes[i].owner&&['open','step','close','status','collect','share-slot','slot-status'].includes(op),403)
 if(['share-slot','slot-status'].includes(op))must(deal.protocol===appointment&&i===deal.host,403)
 must(op==='open'?!!vote:vote===undefined)
 return stamp(owner,'trial.admin',{code:deal.code,side:i,at:now(),op,id:id(),body:JSON.stringify(vote?{offers:deal.entries,vote}:{})})
}
export function checkView(view,deal,i){
 const {code,side,until,phase}=view
 must(code===deal.code&&i===side&&positive(until),403)
 if(phase==='active'){
  const waiting=deal.protocol===appointment&&i===deal.host&&!view.paired
  const enabled=Object.hasOwn(view,'pickupsRemaining')
  if(enabled)must(waiting&&Number.isInteger(view.pickupsRemaining)&&view.pickupsRemaining>=0&&view.pickupsRemaining<=pickupLimit,403)
  exact(view,'code side until phase paired received sent'+(waiting?' invitation':'')+(enabled?' pickupsRemaining':''))
  must(['sent','paired','received'].every(k=>typeof view[k]==='boolean'))
  if(waiting){
   exact(view.invitation,'slot reservation')
   const marker=checkSlot(deal,view.invitation.slot,view.invitation.reservation)
   must(!view.sent&&!view.received&&until===marker.until&&marker.at<=now()+45&&until>now()-5,410)
  }else must(until>now()-5&&until<=now()+660,410)
 }else{
  const shared=Object.hasOwn(view,'remote')
  if(shared)must(phase==='complete'&&deal.protocol===appointment,403)
  exact(view,'code side until phase closed'+(phase==='complete'?' bundle':'')+(shared?' remote':''))
  const v=check(view.closed,deal.nodes[i].key,'trial.closed','at code side until state summary')
  must(['complete','closed','expired'].includes(phase)&&v.code===code&&v.side===i&&v.until===until&&v.state===phase&&positive(v.at),403)
  if(phase==='complete'){
   const x=verifyBundle(view.bundle,code)
   if(shared)verifyClosed(view.bundle,code,i===0?[view.closed,view.remote]:[view.remote,view.closed])
   must(until===x.until&&x.summary===v.summary&&v.at<x.until&&v.at>=x.from,403)
  }else must(v.summary===''&&(phase!=='expired'||v.at>=until))
 }
 return view
}
export async function sendControl(deal,i,q,transport=fetch){
 const local=deal.nodes[i]
 const p=check(q,local.owner,'trial.admin','at id op code side body')
 must(p.code===deal.code&&p.side===i,403)
 const r=await transport(validOrigin(local.url)+'/v1/pilot/admin',{method:'POST',redirect:'error',
  headers:{'content-type':'application/json'},body:JSON.stringify(q),signal:AbortSignal.timeout(35000)})
 must(r.ok,r.status)
 const s=await r.text()
 must(s.length<26000,413)
 return checkView(proof(JSON.parse(s),local.key,'proof',q),deal,i)
}
export function review(mine,theirs){
 const deal=agreement([mine,theirs])
 const i=ref(mine.binding)===ref(deal.entries[0].binding)?0:1
 return {deal,i}
}
