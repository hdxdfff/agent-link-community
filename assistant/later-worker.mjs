import {check,D,exact,hex,home,id,must,now,proof,ref,stamp} from '../mesh/wire.mjs'
import {laterProfile,control,reservation} from './later-protocol.mjs'

export class Later{
 constructor(h){
  this.h=h
  h.db("CREATE TABLE IF NOT EXISTS later_bookings(booking TEXT PRIMARY KEY,me TEXT,peer TEXT,rev INTEGER,other INTEGER,opens INTEGER,until INTEGER,active INTEGER,receipt TEXT,target TEXT UNIQUE,received INTEGER,sent INTEGER)")
  h.db('CREATE INDEX IF NOT EXISTS later_by_origin ON later_bookings(me,peer,opens)')
  h.db('CREATE INDEX IF NOT EXISTS later_by_time ON later_bookings(opens)')
 }
 cleanup(){
  this.h.db("DELETE FROM later_bookings WHERE opens<?",now()-D-laterProfile.maxSeconds-420)
 }
 remember(q){
  const h=this.h
  h.db('DELETE FROM cmds WHERE at<?',now()-180)
  must(!h.one('SELECT 1 FROM cmds WHERE id=?',q.p.id),409)
  h.db('INSERT INTO cmds VALUES(?,?,?,NULL)',q.p.id,now(),ref(q))
 }
 probe(input){
  exact(input,'q msg')
  const {q,msg}=input,h=this.h
  const a=check(q,h.peer(q.p.from).key,'later.probe','id at from to tag')
  must(a.to===h.self&&hex(a.id)&&Number.isSafeInteger(a.at)&&Math.abs(now()-a.at)<=60&&a.tag===ref(msg),403)
  const p=msg.p.kind==='agent.reserve'?reservation(msg,true):control(msg,true)
  must(['agent.reserve','agent.waiting'].includes(p.kind)&&home(p.src)===a.from&&home(p.dst)===a.to,403)
  this.remember(q)
  const g=h.permit(p.dst,p.src,'text')
  return h.reply(q,{rev:g.rev,until:g.until})
 }
 async remote(msg){
  const h=this.h,to=home(msg.p.dst),peer=h.peer(to)
  const q=stamp(h.key,'later.probe',{id:id(),at:now(),from:h.self,to,tag:ref(msg)})
  const init={method:'POST',body:JSON.stringify({q,msg}),headers:{'content-type':'application/json'},redirect:'manual',signal:AbortSignal.timeout(10000)}
  const url=peer.url+'/v1/hop'
  const r=await (peer.binding?h.env[peer.binding].fetch(url,init):fetch(url,init))
  must(r.ok,r.status)
  const s=await r.text()
  must(s.length<1800,413)
  const data=proof(JSON.parse(s),peer.key,'proof',q)
  exact(data,'rev until')
  must(Number.isSafeInteger(data.rev)&&data.rev>0&&Number.isSafeInteger(data.until)&&data.until>now(),403)
  return data
 }
 find(p){
  const b=this.h.one('SELECT * FROM later_bookings WHERE booking=? AND me=? AND peer=?',p.booking,p.src,p.dst)
  must(b,404)
  return b
 }
 stop(b){
  const h=this.h
  h.db('UPDATE later_bookings SET active=0 WHERE booking=?',b.booking)
  if(b.target)h.db("UPDATE agent_replies SET state='stopped' WHERE target=? AND state='working'",b.target)
 }
 changed(src,dst){
  for(const b of this.h.db('SELECT * FROM later_bookings WHERE me=? AND peer=? AND active=1 AND until>? AND rev!=COALESCE((SELECT rev FROM grants WHERE me=? AND peer=?),-1)',src,dst,now(),src,dst))this.stop(b)
 }
 describe(b){
  const slot=b.target?this.h.one('SELECT * FROM agent_replies WHERE target=?',b.target):null
  must(!b.target||slot,410)
  const state=slot?.state==='sent'?'submitted':!b.active||slot?.state==='stopped'?'stopped':
   b.until<=now()?'expired':slot&&slot.deadline<=now()?'interrupted':slot?'working':'armed'
  return {booking:b.booking,receipt:JSON.parse(b.receipt),state,target:b.target||'',received:b.received||0,
   sent:b.sent||0,started:slot?.created||0,reply:slot?.answer||''}
 }
 async open(q){
  const h=this.h,p=reservation(q,true)
  must(home(p.src)===h.self,403)
  h.peer(home(p.dst))
  h.permit(p.src,p.dst,'text',p.rev)
  this.remember(q)
  const remote=await this.remote(q)
  const g=h.permit(p.src,p.dst,'text',p.rev)
  const opened=now(),opens=Math.max(opened,p.at)+1,until=Math.min(g.until,p.until,remote.until)
  must(until>opens+15,410)
  this.cleanup()
  const counts=h.one("SELECT COUNT(*) AS n,SUM(CASE WHEN active=1 AND until>? AND target IS NULL THEN 1 ELSE 0 END) AS waiting FROM later_bookings WHERE me=? AND opens>?",opened,p.src,opened-D)
  must(counts.n<laterProfile.daily&&counts.waiting<laterProfile.maxOpen,429)
  must(!h.one("SELECT 1 FROM later_bookings WHERE me=? AND peer=? AND active=1 AND until>? AND target IS NULL",p.src,p.dst,opened),409)
  const booking=ref(q),receipt=h.reply(q,{booking,opens,until,rev:p.rev,other:remote.rev})
  h.db('INSERT INTO later_bookings VALUES(?,?,?,?,?,?,?,1,?,NULL,NULL,NULL)',booking,p.src,p.dst,p.rev,remote.rev,opens,until,JSON.stringify(receipt))
  return receipt
 }
 async command(q){
  if(q.p.kind==='agent.reserve')return this.open(q)
  const h=this.h,p=control(q,true)
  must(home(p.src)===h.self,403)
  h.peer(home(p.dst))
  const b=this.find(p)
  this.remember(q)
  if(p.kind==='agent.report')return h.reply(q,this.describe(b))
  if(p.kind==='agent.release'){
   if(b.target)must(this.describe(b).state!=='submitted',409)
   this.stop(b)
   return h.reply(q,{booking:p.booking,state:'stopped'})
  }
  must(b.active&&b.until>now()&&!b.target,410)
  h.permit(b.me,b.peer,'text',b.rev)
  const remote=await this.remote(q)
  const current=this.find(p)
  h.permit(b.me,b.peer,'text',b.rev)
  must(remote.rev===b.other&&current.active&&!current.target&&current.until>now(),403)
  const rows=h.db("SELECT id,tag,until,packet FROM mail WHERE dst=? AND src=? AND dir='in' AND kind='text' AND state='delivered' AND local=? AND until>? AND created>=? AND NOT EXISTS (SELECT 1 FROM agent_replies WHERE target=mail.id) ORDER BY created,mail.rowid LIMIT 120",p.src,p.dst,b.rev,now(),b.opens)
  return h.reply(q,rows.filter(r=>JSON.parse(r.packet).p.at>=b.opens).map(({id,tag,until})=>({id,tag,until:Math.min(b.until,until)})))
 }
 require(p,row,posted){
  if(!Object.hasOwn(p,'booking')){
   if(!['agent.get','agent.take'].includes(p.kind))
    must(!this.h.one('SELECT 1 FROM later_bookings WHERE target=?',p.target),403)
   must(posted>=now()-600,410)
   return
  }
  const b=this.find(p)
  must(b.active&&b.rev===p.rev&&p.deadline<=b.until&&b.until>now(),410)
  must(row.created>=b.opens&&posted>=b.opens&&posted<b.until,410)
  if(['agent.get','agent.take'].includes(p.kind))must(!b.target,409)
  else must(b.target===p.target,403)
  return b
 }
 claim(p,row){
  const b=this.require(p,row,JSON.parse(row.packet).p.at)
  if(b)this.h.db('UPDATE later_bookings SET target=?,received=?,sent=? WHERE booking=?',row.id,row.created,JSON.parse(row.packet).p.at,b.booking)
 }
}
