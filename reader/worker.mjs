import {address,check,exact,hash,home,id,must,now,proof,raw,ref,route,stamp} from '../mesh/wire.mjs'
import {code,fields,profile,schema,targets} from './schema.mjs'
const safe=Number.isSafeInteger

// Strictly separate from the mailbox. A screen key can neither acknowledge mail
// nor issue history commands. Only approved, already-read packets are referenced.
export class Screens{
 constructor(h){
  this.h=h
  h.db('CREATE TABLE IF NOT EXISTS screens45(offer TEXT PRIMARY KEY, code TEXT UNIQUE, device TEXT UNIQUE, invitation TEXT, me TEXT, peer TEXT, marker TEXT, grantHash TEXT, decision TEXT, body TEXT, until INTEGER, opened INTEGER DEFAULT 0)')
  h.db('CREATE INDEX IF NOT EXISTS screens45_expire ON screens45(until)')
  h.db('CREATE INDEX IF NOT EXISTS screens45_owner ON screens45(me,marker)')
  h.db('CREATE TRIGGER IF NOT EXISTS screens45_forget AFTER DELETE ON hist_sessions BEGIN DELETE FROM screens45 WHERE marker=OLD.marker; END')
 }
 prune(){this.h.db('DELETE FROM screens45 WHERE until<=?',now())}
 forget(marker){
  for(const row of this.h.db('SELECT offer FROM screens45 WHERE marker=?',marker))this.notice(row.offer,'stop')
 }
 notice(offer,event){this.h.signal('reader:'+offer,event)}
 row(offer){return this.h.one('SELECT * FROM screens45 WHERE offer=? AND until>?',offer,now())}
 device(p){
  const row=this.row(p.offer)
  must(row&&row.device===p.key,410)
  return row
 }
 signed(q,kind,key){
  const p=schema(q.p)
  check(q,key,kind,fields[kind])
  must(Math.abs(now()-p.at)<=60,403)
  if('box'in p)raw(p.box)
  return p
 }
 subscribe(q,challenge){
  const p=this.signed(q,'reader.subscribe',q.p.key)
  must(p.challenge===challenge,403)
  this.device(p)
  return {src:'reader:'+p.offer,until:now()+profile.seconds}
 }
 offer(q){
  const h=this.h,p=q.p,offer=ref(q),label=code(offer)
  must(p.until>now()&&p.at<=now()+10,403)
  must(!h.one('SELECT 1 FROM screens45 WHERE code=? OR device=?',label,p.key),409)
  must(h.one('SELECT COUNT(*) n FROM screens45').n<600,429)
  h.db('INSERT INTO screens45(offer,code,device,invitation,until) VALUES(?,?,?,?,?)',offer,label,p.key,JSON.stringify(q),p.until)
  return h.reply(q,{offer,until:p.until})
 }
 // This node only discloses its current grant revision to the authenticated
 // home of an already signed history activation. No device or content is sent.
 probe(input){
  exact(input,'q activation')
  const {q,activation}=input,h=this.h
  const p=this.signed(q,'reader.probe',h.peer(q.p.from).key)
  must(p.to===h.self&&ref(activation)===p.activation,403)
  const a=check(activation,address(activation.p.src)[2],'history.set','src dst id at rev marker enabled')
  must(a.enabled===1&&home(a.src)===p.from&&home(a.dst)===h.self,403)
  must(safe(a.at)&&a.at<=now()+90&&a.at>now()-86490,403)
  h.history.reserve(q)
  const w=h.one('SELECT rev,until FROM hist_watch WHERE me=? AND peer=? AND rev=? AND until>?',a.dst,a.src,p.rev,now())
  must(w,403)
  const g=h.permit(a.dst,a.src,'text',p.rev)
  return h.reply(q,{rev:g.rev,until:g.until})
 }
 async proof(cmd,session){
  const h=this.h,to=home(session.peer),peer=h.peer(to)
  const activation=JSON.parse(session.auth)
  const hop=id(),request=hash('reader/'+hop+'/'+ref(cmd))
  const q=stamp(h.key,'reader.probe',{id:hop,from:h.self,to,at:now(),activation:ref(activation),request,rev:session.other})
  const url=peer.url+'/v1/hop'
  const opts={method:'POST',body:JSON.stringify({q,activation}),headers:{'content-type':'application/json'},redirect:'manual',signal:AbortSignal.timeout(8500)}
  const res=await(peer.binding?h.env[peer.binding].fetch(url,opts):fetch(url,opts))
  must(res.ok,res.status)
  const s=await res.text()
  must(s.length<=2048,502)
  const receipt=JSON.parse(s),d=proof(receipt,peer.key,'proof',q)
  exact(d,'rev until')
  must(d.rev===session.other&&safe(d.until)&&d.until>now(),403)
  return {q,receipt,activation}
 }
 current(p){
  const h=this.h
  h.permit(p.src,p.dst,'text',p.rev)
  const s=h.history.current(p.src,p.dst,p.rev)
  must(s?.enabled&&s.marker===p.marker,403)
  return s
 }
 eligible(p){
  const h=this.h,s=this.current(p)
  must(p.other===s.other&&p.until<=s.until&&p.until>now()&&p.at>=JSON.parse(s.auth).p.at-90,403)
  const items=targets(p.targets).map(mid=>{
   const r=h.one(`SELECT m.*,r.ack FROM hist_refs r JOIN mail m ON r.mid=m.id
    WHERE r.marker=? AND m.id=? AND m.kind='text' AND m.state='read' AND m.until>=? AND m.local=?`,
    s.marker,mid,p.until,p.rev)
   must(r,403)
   h.valid(r)
   const out=r.dir==='out'
   must(out?r.src===p.src&&r.dst===p.dst&&r.remote===s.other&&r.notice:r.src===p.dst&&r.dst===p.src&&r.ack,403)
   const packet=JSON.parse(r.packet),ack=out?JSON.parse(JSON.parse(r.notice).p.claim):JSON.parse(r.ack)
   const m=route(packet).m,b=route(ack).m
   must(m.kind==='send'&&m.type==='text'&&m.id===mid&&r.tag===ref(packet)&&m.src===r.src&&m.dst===r.dst,403)
   must(b.kind==='read'&&b.target===mid&&b.src===m.dst&&b.dst===m.src,403)
   return {packet,ack}
  })
  return {s,items}
 }
 pending(p){
  const row=this.row(p.offer)
  must(row,410)
  must(!row.decision,409)
  const offer=JSON.parse(row.invitation).p
  must(p.at>=offer.at-90&&new Set([address(p.src)[2],address(p.src)[3],address(p.dst)[2],address(p.dst)[3],offer.key,offer.box,p.box]).size===7,403)
  return row
 }
 async give(q,body){
  const p=q.p,h=this.h
  must(typeof body==='string'&&body.length>40&&body.length<=48000&&/^[A-Za-z0-9_-]+$/.test(body)&&hash(body)===p.digest)
  must(p.at<=now()+10&&p.until<=now()+profile.seconds,403)
  this.pending(p)
  const {s}=this.eligible(p)
  const probe=await this.proof(q,s)
  this.pending(p)
  this.eligible(p)
  must(p.until<=JSON.parse(probe.receipt.p.body).until,403)
  must(h.one('SELECT COUNT(*) n FROM screens45 WHERE me=? AND until>?',p.src,now()).n<profile.maxScreens,429)
  h.db('UPDATE screens45 SET me=?,peer=?,marker=?,grantHash=?,decision=?,body=?,until=? WHERE offer=?',
   p.src,p.dst,p.marker,ref(q),JSON.stringify(q),body,p.until,p.offer)
  this.notice(p.offer,'check')
  h.signal(p.src)
  return h.reply(q,{grant:ref(q),until:p.until,probe})
 }
 bound(p){
  const row=this.device(p)
  must(row.grantHash&&row.grantHash===p.grant,403)
  const grant=JSON.parse(row.decision)
  must(ref(grant)===p.grant&&grant.p.offer===p.offer,403)
  const data=this.eligible(grant.p)
  return {...data,row,grant}
 }
 async view(q){
  const p=q.p,h=this.h
  const {s}=this.bound(p)
  const probe=await this.proof(q,s)
  // Both local decisions, both grant revisions and the selected mail must
  // still be valid after the cross-home await. Never return cached clearance.
  const {row,items,grant}=this.bound(p)
  must(row.until<=JSON.parse(probe.receipt.p.body).until,403)
  const until=Math.min(row.until,now()+profile.refreshSeconds)
  if(p.kind==='reader.renew'){
   must(row.opened,403)
   return h.reply(q,{grant:p.grant,until,probe})
  }
  if(!row.opened){
   h.db('UPDATE screens45 SET opened=1 WHERE offer=?',p.offer)
   h.signal(row.me)
  }
  return h.reply(q,{grant,until,probe,body:row.body,items})
 }
 stop(q,owner){
  const h=this.h,p=q.p
  const row=this.row(p.offer)
  if(row){
   if(owner)must(row.me===p.src&&row.peer===p.dst&&row.grantHash===p.grant,403)
   else must(row.device===p.key,403)
   h.db('DELETE FROM screens45 WHERE offer=?',p.offer)
   this.notice(p.offer,'stop')
   if(row.me)h.signal(row.me)
  }
  return h.reply(q,{offer:p.offer,closed:1})
 }
 async command(input){
  const {q}=input,h=this.h,kind=q.p.kind
  exact(input,kind==='reader.give'?'q body':'q')
  const isOwner=['reader.lookup','reader.give','reader.list','reader.close'].includes(kind)
  must(isOwner||['reader.offer','reader.wait','reader.view','reader.renew','reader.stop'].includes(kind))
  const p=this.signed(q,kind,isOwner?address(q.p.src)[2]:q.p.key)
  if(isOwner){
   must(home(p.src)===h.self&&home(p.dst)!==h.self,403)
   h.peer(home(p.dst))
  }else must(p.home===h.self,403)
  this.prune()
  h.history.reserve(q)
  switch(kind){
   case 'reader.offer':return this.offer(q)
   case 'reader.lookup':{
    this.current(p)
    const row=h.one('SELECT invitation FROM screens45 WHERE code=? AND me IS NULL AND until>?',p.code,now())
    must(row,410)
    return h.reply(q,{invitation:JSON.parse(row.invitation)})
   }
   case 'reader.give':return this.give(q,input.body)
   case 'reader.list':{
    this.current(p)
    const rows=h.db('SELECT code,offer,grantHash AS binding,opened,until,decision FROM screens45 WHERE me=? AND peer=? AND marker=? AND until>? ORDER BY until',p.src,p.dst,p.marker,now())
    return h.reply(q,rows.map(({decision,...r})=>({...r,count:targets(JSON.parse(decision).p.targets).length})))
   }
   case 'reader.wait':{
    const row=this.device(p)
    if(!row.decision)return h.reply(q,{grant:null})
    const grant=JSON.parse(row.decision)
    this.current(grant.p)
    return h.reply(q,{grant})
   }
   case 'reader.view':case 'reader.renew':return this.view(q)
   case 'reader.close':case 'reader.stop':return this.stop(q,isOwner)
  }
 }
}
