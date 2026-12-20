// The invited peer can check an open booking or a claimed reply pair.
// No inbox retrieval, claim, read acknowledgement or model action happens here.
import {address,check,exact,hex,home,must,now,ref,hash,route} from '../mesh/wire.mjs'
import {digest} from '../assistant/later-protocol.mjs'

export const reviewProfile=Object.freeze({version:1,scope:'booking',textOnly:true})
const pos=n=>Number.isSafeInteger(n)&&n>0
const fields='id at src dst rev other booking until target reply'
function query(cmd){
 const [,from,key,box]=address(cmd.p.src)
 const p=check(cmd,key,'talk.review',fields)
 const [,to,peer,peerBox]=address(p.dst)
 must(from!==to&&key!==peer&&box!==peerBox&&hex(p.id)&&digest(p.booking),403)
 must(pos(p.at)&&Math.abs(now()-p.at)<60&&pos(p.until)&&p.until>now(),410)
 must(pos(p.rev)&&pos(p.other),403)
 must((p.target===''&&p.reply==='')||
      (hex(p.target)&&hex(p.reply)&&p.target!==p.reply),400)
 return p
}
function local(h,p,owner){
 const mine=owner?p.dst:p.src,other=owner?p.src:p.dst
 const rev=owner?p.other:p.rev
 must(home(mine)===h.self&&h.peer(home(other)).key!==h.key.key,403)
 const g=h.permit(mine,other,'text',rev)
 must(g.mask===1&&g.until>=p.until,403)
 must(p.until>now()&&Math.abs(now()-p.at)<60,410)
 if(!p.target)return {state:'open',tag:'',answerTag:''}
 const row=(mid,src,dst)=>{
  const out=src===mine
  const m=h.one("SELECT * FROM mail WHERE id=? AND src=? AND dst=? AND kind='text' AND dir=?",
   mid,src,dst,out?'out':'in')
  must(m&&m.local===rev&&(!out||m.remote===(owner?p.rev:p.other)),403)
  h.valid(m)
  must(['delivered','read'].includes(m.state),409)
  return m.tag
 }
 return {state:'linked',tag:row(p.target,p.src,p.dst),answerTag:row(p.reply,p.dst,p.src)}
}

// Reproduce the owner's stable per-turn comparison code only after both reads.
// It is used by the requester to validate a follow-up invitation.
function confirmed(h,p,b,{tag,answerTag}){
 const pair=h.one("SELECT r.notice FROM mail i JOIN mail r ON r.id=? WHERE i.id=? AND i.state='read' AND r.state='read'",p.reply,p.target)
 if(!pair?.notice)return ''
 const notice=JSON.parse(pair.notice),from=home(p.src),remote=h.peer(from).key
 const s=check(notice,remote,'hop','op from to nonce at tag version claim')
 must(s.op==='ack'&&s.from===from&&s.to===h.self&&s.tag===answerTag&&hex(s.nonce)&&s.version===p.rev,403)
 const read=route(JSON.parse(s.claim)).m
 must(read.kind==='read'&&read.target===p.reply&&read.src===p.src&&read.dst===p.dst,403)
 const inner=hash(JSON.stringify(['AgentLink/ReplyReceipt/4.2',h.key.key,remote,p.dst,p.src,p.target,tag,p.reply,answerTag,ref(notice)]))
 return hash(JSON.stringify(['AgentLink/Later/4.7',inner,p.booking,ref(JSON.parse(b.receipt)),b.received,b.sent]))
}

export function witness(h,input){
 exact(input,'q msg')
 const {q,msg}=input
 const p=query(msg)
 const s=check(q,h.peer(home(p.src)).key,'hop','op from to at nonce tag version claim')
 must(s.from===home(p.src)&&s.to===h.self&&s.op==='review'&&hex(s.nonce)&&
      s.tag===ref(msg)&&s.version===p.other&&s.claim==='',403)
 must(pos(s.at)&&Math.abs(s.at-now())<60,408)
 const result=local(h,p,true)
 h.slots.later.remember(msg)
 const b=h.one('SELECT * FROM later_bookings WHERE booking=? AND me=? AND peer=?',p.booking,p.dst,p.src)
 must(b&&b.active===1&&b.rev===p.other&&b.other===p.rev&&b.until===p.until,403)
 must(b.opens<=now()&&b.until>now(),410)
 if(!p.target)must(!b.target&&b.until>now()+15,409)
 else{
  must(b.target===p.target&&b.received>=b.opens&&b.sent>=b.opens&&b.sent<b.until,403)
  const slot=h.slots.row(p)
  must(slot&&slot.state==='sent'&&slot.signer===address(p.dst)[2]&&slot.other===p.rev&&
       slot.answer===p.reply&&slot.created>=b.received&&slot.created<p.until,403)
 }
 return h.reply(q,{...result,code:p.target?confirmed(h,p,b,result):''})
}
export async function review(h,cmd){
 const p=query(cmd)
 local(h,p,false)
 h.slots.later.remember(cmd)
 const remote=await h.cross(home(p.dst),'review',cmd,p.other)
 // A grant, cancellation or expiry can race the remote observation.
 const data=local(h,p,false)
 exact(remote.data,'state tag answerTag code')
 must(remote.data.code===''||(p.target&&digest(remote.data.code)),403)
 if(remote.data.code)must(h.one("SELECT count(*) AS n FROM mail WHERE id IN (?,?) AND state='read'",p.target,p.reply).n===2,403)
 must(Object.keys(data).every(k=>remote.data[k]===data[k]),403)
 const s=check(remote.receipt,h.peer(home(p.dst)).key,'proof','for at body')
 must(s.for===ref(remote.q)&&s.at<p.until&&Math.abs(now()-s.at)<60,410)
 return h.reply(cmd,{hop:remote.q,witness:remote.receipt})
}
