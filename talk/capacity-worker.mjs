// Signed, self-only capacity. Never reserves a slot or grants the right to run.
import {D,check,must,now,hex,address,home} from '../mesh/wire.mjs'
import {laterProfile} from '../assistant/later-protocol.mjs'
export const dailyReplies=16
export function capacity(h,later,q){
 const p=check(q,address(q.p.src)[2],'agent.capacity','src at id turns')
 const at=now()
 must(home(p.src)===h.self&&hex(p.id)&&Number.isSafeInteger(p.at)&&Math.abs(at-p.at)<=60,403)
 must(Number.isSafeInteger(p.turns)&&p.turns>=1&&p.turns<=3)
 later.remember(q)
 const since=at-D
 const issues=h.db('SELECT opens,until,active,target FROM later_bookings WHERE me=? AND opens>? ORDER BY opens',p.src,since)
 const uses=h.db('SELECT created,state,deadline FROM agent_replies WHERE signer=? AND created>? ORDER BY created',p.key,since)
 const open=issues.filter(v=>v.active&&v.until>at&&!v.target).map(v=>v.until).sort((a,b)=>a-b)
 const running=uses.filter(v=>v.state==='working'&&v.deadline>at).map(v=>v.deadline)
 const available=Math.max(0,Math.min(dailyReplies-uses.length,laterProfile.daily-issues.length))
 // Time bounds assume no new work, no cancellations and no changes of policy.
 const expires=(entries,limit,field)=>entries.length+p.turns>limit?entries[entries.length+p.turns-limit-1][field]+D:0
 const retryAt=Math.max(at,expires(issues,laterProfile.daily,'opens'),expires(uses,dailyReplies,'created'),
   open.length>=laterProfile.maxOpen?open[open.length-laterProfile.maxOpen]:0,...running)
 return h.reply(q,{at,window:D,bookings:issues.length,claims:uses.length,open:open.length,busy:running.length,
  dailyBookings:laterProfile.daily,dailyClaims:dailyReplies,maxOpen:laterProfile.maxOpen,available,turns:p.turns,retryAt})
}
