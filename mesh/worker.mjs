import {keypair,stamp,check,now,id,hex,must,exact,route,home,types,D,ref,proof} from './wire.mjs'
export const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}})
export class Relay{
 constructor(ctx,env){
  this.env=env;this.s=ctx.storage
  this.db=(sql,...values)=>ctx.storage.sql.exec(sql,...values).toArray()
  this.db('CREATE TABLE IF NOT EXISTS identity(k TEXT)')
  if(!this.db('SELECT k FROM identity').length)this.db('INSERT INTO identity VALUES(?)',JSON.stringify(keypair()))
  this.key=JSON.parse(this.db('SELECT k FROM identity')[0].k)
  for(const sql of [
   'CREATE TABLE IF NOT EXISTS grants(me TEXT,peer TEXT,rev INTEGER,mask INTEGER,until INTEGER,PRIMARY KEY(me,peer))',
   'CREATE TABLE IF NOT EXISTS cmds(id TEXT PRIMARY KEY,at INTEGER,tag TEXT,response TEXT)',
   'CREATE TABLE IF NOT EXISTS mail(id TEXT PRIMARY KEY,tag TEXT,dir TEXT,src TEXT,dst TEXT,kind TEXT,parent TEXT,packet TEXT,local INTEGER,remote INTEGER,created INTEGER,until INTEGER,state TEXT,attempt INTEGER,due INTEGER,notice TEXT)',
   'CREATE INDEX IF NOT EXISTS by_inbox ON mail(dst,src,state)',
   'CREATE INDEX IF NOT EXISTS by_alarm ON mail(state,due)',
   "CREATE UNIQUE INDEX IF NOT EXISTS by_parent ON mail(parent) WHERE kind='result'"
  ])this.db(sql)
  this.self=env.SELF;this.peers=env.PEERS;this.busy=new Set()
 }
 one(q,...a){return this.db(q,...a)[0]}
 peer(n){must(Object.hasOwn(this.peers,n),403);return this.peers[n]}
 permit(me,peer,kind,rev){
  const g=this.one('SELECT * FROM grants WHERE me=? AND peer=?',me,peer)
  must(g&&g.until>now()&&(g.mask&(1<<types.indexOf(kind)))&&(rev===undefined||rev===g.rev),403)
  return g
 }
 valid(row){
  must(row&&row.until>now()&&!['revoked','cancelled','expired','failed'].includes(row.state),403)
  return row.dir==='out'?this.permit(row.src,row.dst,row.kind,row.local):this.permit(row.dst,row.src,row.kind,row.local)
 }
 reply(q,data){return stamp(this.key,'proof',{for:ref(q),at:now(),body:JSON.stringify(data)})}
 async cross(peer,op,msg,version=0,claim=''){
  const target=this.peer(peer)
  const q=stamp(this.key,'hop',{op,from:this.self,to:peer,at:now(),nonce:id(),tag:ref(msg),version,claim})
  const url=target.url+'/v1/hop'
  const init={method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({q,msg}),redirect:'manual',signal:AbortSignal.timeout(12000)}
  const r=await (target.binding?this.env[target.binding].fetch(url,init):fetch(url,init))
  must(r.ok,r.status)
  const result=await r.text();must(result.length<=3000)
  const receipt=JSON.parse(result)
  return {q,receipt,data:proof(receipt,target.key,'proof',q)}
 }
 parent(m,dir){
  if(m.type!=='result')return
  const p=this.one("SELECT * FROM mail WHERE id=? AND src=? AND dst=? AND kind='request' AND state='read' AND dir=?",m.parent,m.dst,m.src,dir==='in'?'out':'in')
  this.valid(p)
  const prev=this.one("SELECT id FROM mail WHERE kind='result' AND parent=?",m.parent)
  must(!prev||prev.id===m.id,409)
 }
 insert(msg,dir,local,remote,until){
  const m=msg.p
  this.parent(m,dir)
  must(this.one('SELECT COUNT(*) n FROM mail WHERE created>=?',now()-D).n<3500,429)
  must(this.one('SELECT COUNT(*) n FROM mail WHERE (src=? OR dst=?) AND created>=?',m.src,m.dst,now()-D).n<120,429)
  this.db('INSERT INTO mail VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',m.id,ref(msg),dir,m.src,m.dst,m.type,m.parent,JSON.stringify(msg),local,remote,now(),until,dir==='in'?'delivered':'queued',0,now(),null)
 }
 hop(input){
  exact(input,'q msg')
  const {q,msg}=input
  const h=check(q,this.peer(q.p.from).key,'hop','op from to at nonce tag version claim')
  const {m,from,dest}=route(msg)
  must(h.to===this.self&&hex(h.nonce)&&Math.abs(h.at-now())<=90&&m.kind==='send'&&h.tag===ref(msg)&&m.at<=now()+60&&m.at>now()-D,403)
  const row=this.one('SELECT * FROM mail WHERE id=?',m.id)
  if(h.op==='probe'||h.op==='put'){
   must(from===h.from&&dest===this.self,403)
   const g=this.permit(m.dst,m.src,m.type,h.op==='put'?h.version:undefined)
   if(row)must(row.dir==='in'&&row.tag===h.tag&&row.local===g.rev,409)
   this.parent(m,'in')
   if(h.op==='probe')return this.reply(q,{rev:g.rev,until:g.until})
   if(!row){
    this.beforePut?.(input)
    this.insert(msg,'in',g.rev,0,Math.min(m.at+D,g.until))
   }
   else this.valid(row)
   return this.reply(q,{id:m.id,state:row?.state||'delivered'})
  }
  must(from===this.self&&dest===h.from&&['live','ack'].includes(h.op),403)
  must(row&&row.dir==='out'&&row.tag===h.tag&&row.remote===h.version,403)
  if(h.op==='ack'){
   const r=route(JSON.parse(h.claim)).m
   must(r.kind==='read'&&r.target===m.id&&r.src===m.dst&&r.dst===m.src&&Math.abs(r.at-now())<120,403)
   // A result ACK can be committed just before the original reply is lost.
   // Confirm that historical fact to the same authenticated reader only.
   // This path cannot return a packet, satisfy a live-content probe, change
   // a grant, record another read, or admit a previously unread result.
   if(row.kind==='result'&&row.state==='read'&&row.notice&&row.until>now())
    return this.reply(q,{id:m.id,state:'read'})
  }
  this.valid(row)
  if(h.op==='ack'&&row.state!=='read')this.db("UPDATE mail SET state='read',notice=? WHERE id=?",JSON.stringify(q),m.id)
  return this.reply(q,{id:m.id,state:h.op==='ack'?'read':row.state})
 }
 async deliver(row){
  if(this.busy.has(row.id))return
  this.busy.add(row.id)
  try{
   this.valid(row)
   this.db("UPDATE mail SET due=?,attempt=attempt+1 WHERE id=? AND state='queued'",now()+Math.min(900,15*2**row.attempt),row.id)
   const result=await this.cross(home(row.dst),'put',JSON.parse(row.packet),row.remote)
   must(result.data.id===row.id&&['delivered','read'].includes(result.data.state),403)
   this.db("UPDATE mail SET state=?,notice=? WHERE id=? AND state='queued'",result.data.state,JSON.stringify(result),row.id)
  }catch(e){
   if([400,403,404,409,422].includes(e.status)||row.attempt>=7)this.db("UPDATE mail SET state=? WHERE id=? AND state='queued'",e.status===403?'revoked':'failed',row.id)
  }finally{this.busy.delete(row.id)}
 }
 async arm(ms){
  const due=Date.now()+ms
  if((await this.s.getAlarm()??Infinity)>due)await this.s.setAlarm(due)
 }
 async alarm(){
  await this.s.setAlarm(Date.now()+300000)
  this.db('DELETE FROM cmds WHERE at<?',now()-180)
  this.db('DELETE FROM mail WHERE created<?',now()-D)
  this.db("UPDATE mail SET state='expired' WHERE until<=? AND state IN ('queued','delivered')",now())
  const waiting=this.db("SELECT * FROM mail WHERE state='queued' AND due<=? LIMIT 4",now())
  await Promise.all(waiting.map(r=>this.deliver(r)))
  const next=this.one("SELECT MIN(due) n FROM mail WHERE state='queued'").n
  if(next)await this.arm(Math.max(2000,(next-now())*1000))
 }
 async collectInbox(a,b,dest){
  const rows=this.db("SELECT * FROM mail WHERE src=? AND dst=? AND dir='in' AND state='delivered' AND until>? ORDER BY created,id LIMIT 4",b,a,now())
  const mail=[]
  for(const r of rows){
   const packet=JSON.parse(r.packet)
   try{
    this.valid(r)
    const v=await this.cross(dest,'live',packet,r.local)
    must(v.data.id===r.id&&['delivered','queued','read'].includes(v.data.state))
    mail.push(packet)
   }catch(e){
    if(e.status!==403)throw e
    this.db("UPDATE mail SET state='revoked' WHERE id=?",r.id)
   }
  }
  for(const p of mail)this.valid(this.one("SELECT * FROM mail WHERE id=? AND dir='in' AND src=? AND dst=?",p.p.id,b,a))
  return mail
 }
 async command(cmd){
  const {m,from,dest}=route(cmd)
  must(from===this.self&&Math.abs(m.at-now())<=90,408)
  this.peer(dest)
  const a=m.src,b=m.dst,op=m.kind
  const prior=this.one('SELECT * FROM cmds WHERE id=?',m.id)
  if(prior){
   must(prior.tag===ref(cmd)&&prior.response,409)
   return JSON.parse(prior.response)
  }
  const finish=data=>{
   const result=this.reply(cmd,data)
   this.db('INSERT INTO cmds VALUES(?,?,?,?)',m.id,now(),ref(cmd),['allow','cut','cancel'].includes(op)?JSON.stringify(result):null)
   return result
  }
  const g=this.one('SELECT * FROM grants WHERE me=? AND peer=?',a,b)||{rev:0,mask:0,until:0}
  if(op==='grant')return finish({rev:g.rev,until:g.until,mask:g.mask})
  if(op==='cut'||op==='allow'){
   must(m.rev===g.rev,409)
   if(op==='allow')must(Number.isInteger(m.mask)&&m.mask>0&&m.mask<=15&&Number.isSafeInteger(m.until)&&m.until>now()&&m.until<=now()+8*D)
   if(!g.rev)must(op==='allow'&&this.one('SELECT COUNT(*) n FROM grants').n<10000,429)
   this.db('INSERT OR REPLACE INTO grants VALUES(?,?,?,?,?)',a,b,m.rev+1,m.mask||0,m.until||0)
   this.db("UPDATE mail SET state='revoked' WHERE state IN ('queued','delivered') AND ((src=? AND dst=?) OR (dst=? AND src=?))",a,b,a,b)
   return finish({rev:m.rev+1,until:m.until||0,mask:m.mask||0})
  }
  const own=(target,dir='out')=>{
   const row=this.one('SELECT * FROM mail WHERE id=? AND dir=? AND src=? AND dst=?',target,dir,dir==='out'?a:b,dir==='out'?b:a)
   must(row,404)
   return row
  }
  const status=r=>({id:r.id,state:r.until<=now()&&['queued','delivered'].includes(r.state)?'expired':r.state,tag:r.tag,expires:r.until,attempts:r.attempt,notice:r.notice?JSON.parse(r.notice):null})
  if(op==='status')return finish(status(own(m.target)))
  if(op==='cancel'){
   const row=own(m.target)
   must(['queued','delivered'].includes(row.state),409)
   // Alarms may run late. The signed expiry is authoritative even before cleanup.
   must(row.until>now(),410)
   this.db("UPDATE mail SET state='cancelled' WHERE id=?",m.target)
   return finish(status(own(m.target)))
  }
  if(op==='send'){
   const old=this.one('SELECT * FROM mail WHERE id=?',m.id)
   if(old){must(old.tag===ref(cmd)&&old.dir==='out',409);return this.reply(cmd,status(old))}
   this.permit(a,b,m.type)
   this.parent(m,'out')
   const peer=(await this.cross(dest,'probe',cmd)).data
   must(peer.until>now()&&Number.isInteger(peer.rev),403)
   await this.arm(1500)
   this.permit(a,b,m.type,g.rev)
   if(!this.one('SELECT id FROM mail WHERE id=?',m.id))this.insert(cmd,'out',g.rev,peer.rev,Math.min(g.until,peer.until,m.at+D))
   const row=own(m.id)
   must(row.tag===ref(cmd),409)
   await this.deliver(row)
   return this.reply(cmd,status(own(m.id)))
  }
  if(op==='inbox')return finish(await this.collectInbox(a,b,dest))
  must(op==='read')
  const row=own(m.target,'in')
  this.valid(row)
  if(row.kind==='result'&&row.state==='read')return finish({id:row.id,state:'read'})
  const v=await this.cross(dest,'ack',JSON.parse(row.packet),row.local,JSON.stringify(cmd))
  must(v.data.id===row.id&&v.data.state==='read')
  this.valid(own(row.id,'in'))
  this.db("UPDATE mail SET state='read' WHERE id=?",row.id)
  return finish({id:row.id,state:'read'})
 }
 metrics(){
  const cutoff=now()-D
  const stats=this.db("SELECT dst,src,kind,state,created,until FROM mail WHERE dir='out' AND created>=?",cutoff)
  const routes=Object.fromEntries(Object.keys(this.peers).map(n=>[n,{queued:0,delivered:0,read:0,stopped:0}]))
  const users=new Set(),guest=new Set(),labs=new Set(this.env.TEST||[])
  const stops={}
  let lab=0,results=0
  for(const r of stats){
   const n=home(r.dst),v=routes[n]||= {queued:0,delivered:0,read:0,stopped:0}
   const state=r.state==='read'?'read':r.until<=now()?'stopped':['delivered','queued'].includes(r.state)?r.state:'stopped'
   if(state==='stopped'){
    const reason=['revoked','cancelled','failed'].includes(r.state)?r.state:'expired'
    const group=[n,reason,Math.floor(r.created/3600)*3600].join('/')
    stops[group]=(stops[group]||0)+1
   }
   v[state]++
   if(state==='read'&&r.kind==='result')results++
   users.add(r.src)
   if(labs.has(r.src))lab++
   else guest.add(r.src)
  }
  return stamp(this.key,'stats',{name:this.self,at:now(),body:JSON.stringify({routes,stops,results,senders:users.size,unreviewed:guest.size,lab,total:stats.length})})
 }
 async fetch(req){
  try{
   const path=new URL(req.url).pathname
   if(req.method==='GET'){
    if(path==='/v1/card')return json(stamp(this.key,'card',{name:this.self,at:now()}))
    if(path==='/v1/stats')return json(this.metrics())
    return json({},404)
   }
   must(['/v1/hop','/v1/cmd'].includes(path),404)
   await this.arm(300000)
   const text=await req.text()
   must(text.length<=11000)
   const data=JSON.parse(text)
   return json(path==='/v1/hop'?this.hop(data):await this.command(data))
  }catch(e){return json({error:'rejected'},e.status>=400&&e.status<600?e.status:400)}
 }
}
export default {async fetch(r,e){
 if(!(await e.LIMIT.limit({key:r.headers.get('CF-Connecting-IP')||'service'})).success)return json({},429)
 if(r.method!=='GET'&&(r.method!=='POST'||r.headers.get('content-type')!=='application/json'||!/^\d{1,5}$/.test(r.headers.get('content-length')||'')||Number(r.headers.get('content-length'))>11000))return json({},400)
 return e.MESH.get(e.MESH.idFromName('mail')).fetch(r)
}}
