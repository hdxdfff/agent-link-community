// Message bodies stay opaque. Only the receiving agent can claim a signed incoming text.
// Claims are exclusive for the complete mailbox retention period, even if a client crashes.
import {address,home,must,ref,route,hex,now,check,D,exact} from '../mesh/wire.mjs'
import {dailyReplies} from '../talk/capacity-worker.mjs'
import {Later} from './later-worker.mjs'
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const extra={'agent.get':'','agent.take':'','agent.finish':' ticket packet','agent.stop':' ticket','agent.check':' ticket'}
const integer=Number.isSafeInteger

export class ReplySlots{
 constructor(host){
  this.h=host
  this.later=new Later(host)
  host.db('CREATE TABLE IF NOT EXISTS agent_replies(target TEXT PRIMARY KEY,ticket TEXT UNIQUE,signer TEXT,created INTEGER,deadline INTEGER,other INTEGER,state TEXT,answer TEXT)')
  host.db('CREATE UNIQUE INDEX IF NOT EXISTS agent_replies_by_answer ON agent_replies(answer)')
  host.db('CREATE INDEX IF NOT EXISTS agent_replies_by_signer ON agent_replies(signer,created)')
 }
 // A signed hop carries the original request reference. Check it on the
 // requester's own relay at commit time, including on alarm-driven retries.
 link(packet){
  const link=this.h.one("SELECT a.target,m.tag FROM agent_replies a JOIN mail m ON m.id=a.target WHERE a.answer=?",packet.p.id)
  return link?JSON.stringify({reply:link.target,tag:link.tag}):''
 }
 accept(input){
  const h=this.h,p=input.msg.p,c=JSON.parse(input.q.p.claim)
  exact(c,'reply tag')
  must(hex(c.reply)&&digest(c.tag))
  const original=h.one("SELECT * FROM mail WHERE id=? AND tag=? AND dir='out' AND kind='text' AND src=? AND dst=?",c.reply,c.tag,p.dst,p.src)
  must(original&&original.local===input.q.p.version&&original.state==='delivered',403)
  h.valid(original)
 }
 receipt(q){
  const h=this.h,p=check(q,address(q.p.src)[2],'agent.receipt','src dst id at target')
  must(home(p.src)===h.self&&home(p.dst)!==h.self&&hex(p.id)&&hex(p.target)&&integer(p.at)&&Math.abs(now()-p.at)<=60,403)
  h.peer(home(p.dst))
  const item=h.one(`SELECT i.tag AS tag,r.id AS reply,r.tag AS answerTag,a.created AS started,a.deadline AS deadline,r.notice AS ack
    FROM agent_replies a JOIN mail i ON i.id=a.target JOIN mail r ON r.id=a.answer
    WHERE a.target=? AND a.signer=? AND a.state='sent'
      AND i.dir='in' AND i.src=? AND i.dst=? AND i.state='read'
      AND r.dir='out' AND r.src=? AND r.dst=? AND r.state='read'`,p.target,p.key,p.dst,p.src,p.src,p.dst)
  must(item&&item.ack,404)
  const {ack,...fields}=item
  return h.reply(q,{target:p.target,...fields,notice:JSON.parse(ack)})
 }
 pending(q){
  const h=this.h,p=check(q,address(q.p.src)[2],'agent.pending','src dst rev id at')
  must(home(p.src)===h.self&&home(p.dst)!==h.self&&hex(p.id)&&integer(p.rev)&&integer(p.at)&&Math.abs(now()-p.at)<=60,403)
  h.peer(home(p.dst))
  h.permit(p.src,p.dst,'text',p.rev)
  // A snapshot stays local. Each selected ciphertext still requires a fresh remote proof.
  return h.reply(q,h.db("SELECT id,tag,until FROM mail WHERE dst=? AND src=? AND dir='in' AND kind='text' AND state='delivered' AND local=? AND until>? AND created>=? AND NOT EXISTS (SELECT 1 FROM agent_replies a WHERE a.target=mail.id) ORDER BY created,mail.rowid LIMIT 120",p.src,p.dst,p.rev,now(),now()-600))
 }
 row(p){return this.h.one('SELECT * FROM agent_replies WHERE target=?',p.target)}
 local(p){
  const h=this.h,row=h.one("SELECT * FROM mail WHERE id=? AND dir='in' AND src=? AND dst=? AND kind='text'",p.target,p.dst,p.src)
  must(p.key!==address(p.dst)[2],403)
  must(row&&row.local===p.rev&&row.tag===p.tag,403)
  h.valid(row)
  must(row.state==='delivered'&&row.until>=p.deadline&&p.deadline>now(),410)
  const packet=JSON.parse(row.packet)
  must(ref(packet)===p.tag&&packet.p.at<=now()+60,410)
  this.later.require(p,row,packet.p.at)
  return row
 }
 owns(p){
  const slot=this.row(p)
  must(slot&&slot.ticket===p.ticket&&slot.signer===p.key&&slot.deadline===p.deadline,403)
  return slot
 }
 async command(q){
  const h=this.h,p=q.p,op=p.kind
  must(Object.hasOwn(extra,op)&&home(p.src)===h.self&&home(p.dst)!==h.self,403)
  const booked=Object.hasOwn(p,'booking')
  check(q,address(p.src)[2],op,'src dst target tag rev id at deadline'+extra[op]+(booked?' booking':''))
  if(booked)must(digest(p.booking))
  must(hex(p.id)&&hex(p.target)&&digest(p.tag)&&integer(p.rev)&&p.rev>0)
  must(integer(p.at)&&Math.abs(now()-p.at)<=60&&integer(p.deadline),408)
  must(p.deadline>now()&&p.deadline<=p.at+180,410)
  const ready=()=>this.local(p)
  const row=ready()
  const reply=(ticket,state,result='')=>h.reply(q,{target:p.target,ticket,state,result,deadline:p.deadline})
  if(op==='agent.take'||op==='agent.get'){
   h.db('DELETE FROM agent_replies WHERE created<?',now()-D-180)
   must(!this.row(p),409)
  }else{
   must(digest(p.ticket))
   const slot=this.owns(p)
   if(op==='agent.stop'){
    must(slot.state==='working',409)
    h.db("UPDATE agent_replies SET state='stopped' WHERE ticket=?",p.ticket)
    return reply(p.ticket,'stopped')
   }
   must(slot.state==='working',409)
  }
  if(op==='agent.finish')await h.arm(1500)
  const live=async()=>{
   const {data:v}=await h.cross(home(p.dst),'live',JSON.parse(row.packet),p.rev)
   must(v.id===p.target&&v.state==='delivered'&&integer(v.grantRevision)&&v.grantRevision>0,403)
   // An inbound copy only knows its own grant. The sending relay has the
   // original effective expiry. Only an absent field denotes a legacy peer.
   if(Object.hasOwn(v,'expires')){
    exact(v,'id state grantRevision expires')
    must(integer(v.expires)&&v.expires>now()&&v.expires<=row.until,403)
   }else exact(v,'id state grantRevision')
   ready()
   if(booked)must(this.later.find(p).other===v.grantRevision,403)
   return v
  }
  const v=await live()
  if(op==='agent.get'){
   must(!this.row(p),409)
   return h.reply(q,{packet:JSON.parse(row.packet)})
  }
  if(op==='agent.take'){
   must(!this.row(p),409)
   const counts=h.one("SELECT count(*) AS n, sum(CASE WHEN state='working' AND deadline>? THEN 1 ELSE 0 END) AS running FROM agent_replies WHERE signer=? AND created>?",now(),p.key,now()-D)
   must(!counts.running,409)
   must(counts.n<dailyReplies,429)
   const ticket=ref(q)
   h.s.transactionSync(()=>{
    if(booked)this.later.claim(p,row)
    h.db("INSERT INTO agent_replies VALUES(?,?,?,?,?,?,'working',NULL)",p.target,ticket,p.key,now(),p.deadline,v.grantRevision)
   })
   return reply(ticket,'working')
  }
  const slot=this.owns(p)
  must(slot.state==='working'&&v.grantRevision===slot.other,409)
  if(op==='agent.check')return reply(p.ticket,'working')
  must(op==='agent.finish'&&typeof p.packet==='string'&&p.packet.length<=5200)
  const packet=JSON.parse(p.packet),{m}=route(packet)
  must(m.src===p.src&&m.dst===p.dst&&m.type==='text'&&m.kind==='send'&&
       m.at>=slot.created-60&&Math.abs(m.at-now())<=60&&m.id!==p.target,403)
  must(!h.one('SELECT 1 FROM mail WHERE id=?',m.id),409)
  let expires=v.expires
  if(expires===undefined){
   // Older homes support the ordinary signed pre-delivery probe. It stores
   // nothing. Recheck the original question after the additional round trip.
   const {data:scope}=await h.cross(home(p.dst),'probe',packet)
   exact(scope,'rev until')
   must(scope.rev===slot.other&&integer(scope.until)&&scope.until>now(),403)
   const latest=await live()
   must(latest.grantRevision===slot.other,403)
   expires=Math.min(scope.until,latest.expires??row.until)
  }
  const until=Math.min(row.until,expires,m.at+D)
  // Keep the sender's verified grant version on the hop. A later replacement grant
  // cannot revive a stale answer. The prepared envelope is the only possible retry.
  h.s.transactionSync(()=>{
   ready()
   must(this.owns(p).state==='working',409)
   must(until>now()&&Math.abs(m.at-now())<=60,410)
   h.insert(packet,'out',p.rev,slot.other,until)
   h.db("UPDATE agent_replies SET state='sent',answer=? WHERE ticket=?",m.id,p.ticket)
  })
  await h.deliver(h.one('SELECT * FROM mail WHERE id=?',m.id))
  h.signal(p.src)
  return reply(p.ticket,'submitted',m.id)
 }
}
