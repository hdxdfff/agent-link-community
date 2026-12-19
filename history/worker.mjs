// An opt-in index of read envelopes. No second copy of the message body.
// Authorize the current identity and *both* grant revisions for every page.
import {address,check,exact,hex,home,id,must,now,proof,ref,route,stamp,D} from '../mesh/wire.mjs'
const int=Number.isSafeInteger
const pageSize=8
export const historyProfile={version:'4.4',pageSize,maxSeconds:D,defaultOn:false,readOnly:true}
function request(q){
 const {src,dst,kind}=q.p
 must(kind==='history.set'||kind==='history.page')
 const p=check(q,address(src)[2],kind,'src dst id at rev marker '+(kind==='history.set'?'enabled':'before'))
 must(home(src)!==home(dst)&&hex(p.id)&&int(p.at)&&Math.abs(now()-p.at)<=90,403)
 must(int(p.rev)&&p.rev>0&&(p.marker===''||hex(p.marker)))
 if(kind==='history.set')must(p.enabled===0||p.enabled===1)
 else must(hex(p.marker)&&int(p.before)&&p.before>=0)
 return p
}
export class History{
 constructor(h){
  this.h=h
  h.db('CREATE TABLE IF NOT EXISTS hist_sessions(me TEXT, peer TEXT, rev INTEGER, other INTEGER, marker TEXT UNIQUE, until INTEGER, enabled INTEGER, auth TEXT, PRIMARY KEY(me,peer))')
  h.db('CREATE INDEX IF NOT EXISTS hist_cutoff ON hist_sessions(until)')
  h.db('CREATE TABLE IF NOT EXISTS hist_refs(n INTEGER, marker TEXT, mid TEXT UNIQUE, ack TEXT, PRIMARY KEY(marker,n))')
  h.db('CREATE TRIGGER IF NOT EXISTS hist_forget AFTER DELETE ON hist_sessions BEGIN DELETE FROM hist_refs WHERE marker=OLD.marker; END')
  h.db('CREATE TRIGGER IF NOT EXISTS hist_prune AFTER DELETE ON mail BEGIN DELETE FROM hist_refs WHERE mid=OLD.id; END')
  h.db('CREATE TABLE IF NOT EXISTS hist_watch(me TEXT, peer TEXT, rev INTEGER, until INTEGER, PRIMARY KEY(me,peer))')
  h.db('CREATE INDEX IF NOT EXISTS hist_watch_cutoff ON hist_watch(until)')
  this.pending=new Set()
 }
 prune(){
  this.h.db('DELETE FROM hist_sessions WHERE until<=?',now())
  this.h.db('DELETE FROM hist_watch WHERE until<=?',now())
 }
 forget(row){
  if(!row)return
  this.h.screens?.forget(row.marker)
  this.h.db('DELETE FROM hist_sessions WHERE marker=?',row.marker)
  if(row.enabled)this.h.signal(row.me,'forget:'+row.marker)
 }
 stopped(s){
  const h=this.h
  this.forget(s)
  // Keep a compare-and-swap tombstone. A delayed initial enable from
  // another device must not silently opt in after the peer re-grants.
  h.db("INSERT INTO hist_sessions VALUES(?,?,?,0,?,?,0,'remote-stop')",s.me,s.peer,s.rev,id(),s.until)
  h.signal(s.me)
 }
 async changed(me,peer){
  const h=this.h
  const g=h.one('SELECT rev FROM grants WHERE me=? AND peer=?',me,peer)
  const s=h.one('SELECT * FROM hist_sessions WHERE me=? AND peer=?',me,peer)
  if(s&&s.rev!==g?.rev)this.forget(s)
  // A notification only invalidates an already observed revision. A failure to
  // notify must never delay the effective cut or replace fresh proof on reads.
  const old=h.one('SELECT * FROM hist_watch WHERE me=? AND peer=?',me,peer)
  if(!old||old.rev===g?.rev)return
  h.db('DELETE FROM hist_watch WHERE me=? AND peer=?',me,peer)
  if(old.until<=now())return
  try{
   const to=home(peer),target=h.peer(to)
   const q=stamp(h.key,'history.stop',{id:id(),from:h.self,to,at:now(),src:me,dst:peer,rev:old.rev})
   const url=target.url+'/v1/hop'
   const init={method:'POST',body:JSON.stringify({q}),headers:{'content-type':'application/json'},redirect:'manual',signal:AbortSignal.timeout(2300)}
   const r=await(target.binding?h.env[target.binding].fetch(url,init):fetch(url,init))
   await r.body?.cancel()
  }catch{/* page requests still require current bilateral proofs */}
 }
 stop(input){
  exact(input,'q')
  const {q}=input,h=this.h
  const p=check(q,h.peer(q.p.from).key,'history.stop','id from to at src dst rev')
  must(hex(p.id)&&int(p.at)&&Math.abs(p.at-now())<=90&&int(p.rev)&&p.rev>0,403)
  must(home(p.src)===p.from&&home(p.dst)===p.to&&p.to===h.self&&p.from!==p.to,403)
  this.reserve(q)
  for(const pending of this.pending)if(pending.me===p.dst&&pending.peer===p.src)pending.stopped.add(p.rev)
  const s=h.one('SELECT * FROM hist_sessions WHERE me=? AND peer=? AND enabled=1 AND other=?',p.dst,p.src,p.rev)
  if(s)this.stopped(s)
  // Never reveal if the user currently has a session.
  return h.reply(q,{received:1})
 }
 current(me,peer,rev){
  return this.h.one('SELECT * FROM hist_sessions WHERE me=? AND peer=? AND rev=? AND until>?',me,peer,rev,now())
 }
 // The book lists only the caller's settings. A fresh bilateral check is required for the bodies.
 book(me,rows){
  const index=new Map(this.h.db("SELECT peer,marker,rev,enabled,until,other,auth='remote-stop' AS stopped FROM hist_sessions WHERE me=? AND until>?",me,now()).map(r=>[r.peer,r]))
  for(const item of rows){
   const row=index.get(item.peer)
   if(row?.rev===item.rev){
    item.history={marker:row.marker,enabled:row.enabled,until:row.until,other:row.other}
    if(row.stopped)item.historyStopped=true
   }
  }
 }
 inserted(msg,dir,local,remote){
  const {type,src,dst,id:mid,at}=msg.p
  if(type!=='text')return
  const s=dir==='out'?this.current(src,dst,local):this.current(dst,src,local)
  if(!s?.enabled||at<JSON.parse(s.auth).p.at||(dir==='out'&&s.other!==remote))return
  this.h.db('INSERT INTO hist_refs(n,marker,mid) SELECT COALESCE(MAX(n),0)+1,?,? FROM hist_refs WHERE marker=?',s.marker,mid,s.marker)
 }
 read(cmd){
  // Remember the actual recipient's signed read, never synthesize one on restore.
  const p=cmd.p
  this.h.db("UPDATE hist_refs SET ack=? WHERE mid=? AND ack IS NULL AND marker IN (SELECT marker FROM hist_sessions WHERE me=? AND peer=? AND enabled=1 AND until>?)",JSON.stringify(cmd),p.target,p.src,p.dst,now())
 }
 reserve(q){
  const h=this.h
  h.db('DELETE FROM cmds WHERE at<?',now()-180)
  must(!h.one('SELECT 1 FROM cmds WHERE id=?',q.p.id),409)
  h.db('INSERT INTO cmds VALUES(?,?,?,NULL)',q.p.id,now(),ref(q))
 }
 // Only a pinned node may ask about an origin-signed inquiry. This never changes a grant.
 probe(input){
  exact(input,'q msg')
  const {q,msg}=input,h=this.h
  const peer=h.peer(q.p.from)
  const hop=check(q,peer.key,'history.probe','id from to at tag')
  must(hex(hop.id)&&int(hop.at)&&Math.abs(hop.at-now())<=90&&hop.to===h.self,403)
  const m=request(msg)
  must(home(m.src)===hop.from&&home(m.dst)===h.self&&hop.tag===ref(msg),403)
  must(m.kind==='history.page'||m.enabled===1,403)
  this.reserve(q)
  const g=h.one('SELECT rev,until,mask FROM grants WHERE me=? AND peer=?',m.dst,m.src)
  const ok=g&&(g.mask&1)&&g.until>now()
  if(ok&&!h.one('SELECT 1 FROM hist_watch WHERE me=? AND peer=? AND rev=? AND until>?',m.dst,m.src,g.rev,now())){
   h.db('INSERT OR REPLACE INTO hist_watch VALUES(?,?,?,?)',m.dst,m.src,g.rev,Math.min(g.until,now()+D))
  }
  return h.reply(q,ok?{rev:g.rev,until:g.until}:{rev:0,until:0})
 }
 async remote(cmd){
  const h=this.h,to=home(cmd.p.dst),target=h.peer(to)
  const q=stamp(h.key,'history.probe',{id:id(),from:h.self,to,at:now(),tag:ref(cmd)})
  const url=target.url+'/v1/hop'
  const opts={method:'POST',body:JSON.stringify({q,msg:cmd}),headers:{'content-type':'application/json'},redirect:'manual',signal:AbortSignal.timeout(10000)}
  const r=await (target.binding?h.env[target.binding].fetch(url,opts):fetch(url,opts))
  must(r.ok,r.status)
  const text=await r.text()
  must(text.length<=2048,502)
  const receipt=JSON.parse(text),g=proof(receipt,target.key,'proof',q)
  exact(g,'rev until')
  must(int(g.rev)&&int(g.until)&&g.rev>=0&&g.until>=0,502)
  return {g,probe:{q,receipt}}
 }
 guard(p){
  const grant=this.h.permit(p.src,p.dst,'text',p.rev)
  const prior=this.current(p.src,p.dst,p.rev)
  if(p.kind==='history.page'&&prior?.auth==='remote-stop')must(false,403)
  must((prior?.marker||'')===p.marker,409)
  if(p.kind==='history.page'||!p.enabled)must(prior?.enabled===1,403)
  else must(!prior?.enabled,409)
  return {grant,prior}
 }
 set(cmd,g,other,probe){
  const h=this.h,p=cmd.p
  const until=p.enabled?Math.min(g.until,other.until,now()+D):g.until
  must(until>now(),403)
  // A disabled marker prevents stale tabs from re-opening a later epoch.
  this.forget(this.current(p.src,p.dst,g.rev))
  h.db('DELETE FROM hist_sessions WHERE me=? AND peer=?',p.src,p.dst)
  h.db('INSERT INTO hist_sessions VALUES(?,?,?,?,?,?,?,?)',p.src,p.dst,g.rev,other?.rev||0,p.id,until,p.enabled,p.enabled?JSON.stringify(cmd):null)
  h.signal(p.src)
  return h.reply(cmd,{marker:p.id,enabled:p.enabled,until,probe:probe||null})
 }
 async command(cmd){
  const h=this.h,p=request(cmd)
  must(home(p.src)===h.self,403)
  h.peer(home(p.dst))
  this.reserve(cmd)
  const {grant}=this.guard(p)
  if(p.kind==='history.set'&&!p.enabled)return this.set(cmd,grant)
  const pending={me:p.src,peer:p.dst,stopped:new Set()}
  this.pending.add(pending)
  let g,probe
  try{({g,probe}=await this.remote(cmd))}finally{this.pending.delete(pending)}
  must(!pending.stopped.has(g.rev),403)
  // The local user may cut, replace the grant or opt out during the network round trip.
  const {grant:current,prior}=this.guard(p)
  if(g.rev===0||g.until<=now()||(prior?.enabled&&g.rev!==prior.other)){
   if(prior?.enabled)this.stopped(prior)
   must(false,403)
  }
  if(p.kind==='history.set')return this.set(cmd,current,g,probe)
  const rows=h.db(`SELECT r.n,r.ack,m.* FROM hist_refs r JOIN mail m ON m.id=r.mid
    WHERE r.marker=? AND r.n<? AND m.kind='text' AND m.state='read' AND m.until>? AND m.local=?
    AND ((m.dir='in' AND m.dst=? AND m.src=? AND r.ack IS NOT NULL) OR
         (m.dir='out' AND m.src=? AND m.dst=? AND m.remote=? AND m.notice IS NOT NULL))
    ORDER BY r.n DESC LIMIT ?`,p.marker,p.before||Number.MAX_SAFE_INTEGER,now(),p.rev,p.src,p.dst,p.src,p.dst,g.rev,pageSize+1)
  const items=rows.slice(0,pageSize).map(r=>{
   h.valid(r)
   const packet=JSON.parse(r.packet),m=route(packet).m
   must(m.kind==='send'&&m.type==='text'&&m.id===r.id&&r.tag===ref(packet)&&m.src===r.src&&m.dst===r.dst,403)
   const ack=r.dir==='in'?JSON.parse(r.ack):JSON.parse(JSON.parse(r.notice).p.claim)
   const v=route(ack).m
   must(v.kind==='read'&&v.target===m.id&&v.src===m.dst&&v.dst===m.src,403)
   return {n:r.n,packet,ack}
  })
  const next=rows.length>pageSize?items.at(-1).n:0
  const until=Math.min(prior.until,g.until,current.until)
  must(until>now(),403)
  return h.reply(cmd,{marker:p.marker,until,next,items,probe,activation:JSON.parse(prior.auth)})
 }
}
