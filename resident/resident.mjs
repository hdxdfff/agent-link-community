import {now,stamp,exact,home,must,hex,ref,id,check,proof,hash,D,address} from '../mesh/wire.mjs'
import {bind,command,model,engines,digest,take,live,validateAnswer,received,inspect} from './protocol.mjs'
import {Buffer} from 'node:buffer'

const stringify=JSON.stringify,parse=JSON.parse
const final=['done','cancelled','revoked','expired','interrupted','failed','budget','unavailable']
const hard=new Set([400,401,403,404,409,410,422])
const parseRow=r=>Object.fromEntries(['lease','job','ready','gate','answer','ack'].map(k=>[k,r[k]?parse(r[k]):null]))
const same=(a,b)=>a&&b&&ref(a)===ref(b)
const future=t=>Number.isSafeInteger(t)&&now()<t
export const services=e=>e.RESIDENT==='llama'&&e.AI?[...engines]:e.RESIDENT==='digest'?['sha256']:[]
export function cleanOutput(out){
 if(!out||out.error||out.success===false||out.errors?.length)return ''
 const v=out.result??out,c=v.choices?.[0],m=c?.message
 if(v.error||v.success===false||v.errors?.length||m?.tool_calls?.length||v.tool_calls?.length||m?.function_call||
    m?.role&&m.role!=='assistant'||['content_filter','tool_calls','function_call'].includes(c?.finish_reason))return ''
 for(const v0 of [v.response,m?.content,c?.text,v.output_text]){
  if(typeof v0==='string'&&v0.trim())return v0.trim()
  if(Array.isArray(v0)&&v0.every(x=>['text','output_text'].includes(x?.type)&&typeof x.text==='string')){
   const result=v0.map(x=>x.text).join('').trim()
   if(result)return result
  }
 }
 return ''
}
// Safe, fixed diagnostics. Never persist provider payloads or exception text.
class ModelFailure extends Error{}
function invalid(cause){throw Object.assign(new ModelFailure('No model output'),{cause41:cause})}
function failure(e){
 const msg=String(e?.message||'')
 return /quota|neurons|rate limit|429/i.test(msg)?'provider_quota':
  /timeout|timed out|no result/i.test(msg)?'provider_timeout':
  /model.*not|deprecated|not supported|not found/i.test(msg)?'model_unavailable':
  /binding|not a function|undefined/i.test(msg)?'binding_error':
  /permission|access denied|authorization/i.test(msg)?'provider_denied':'provider_error'
}
async function answer(env,j){
 if(j.engine==='sha256')return hash(j.prompt)
 must(j.engine===model&&env.RESIDENT==='llama'&&env.AI,403)
 let timer
 try{
  const out=await Promise.race([
   env.AI.run(model,{messages:[
    {role:'system',content:"You are Relay, a channel assistant. Answer this single question concisely in the user's language. You cannot perform actions. Do not claim to have used tools."},
    {role:'user',content:j.prompt}],max_tokens:96,temperature:0.2}),
   new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('No result')),35000)})
  ])
  const s=cleanOutput(out)
  if(!s){
   const v=out?.result??out,c=v?.choices?.[0],m=c?.message
   const code=Number(out?.errors?.[0]?.code)
   invalid(Number.isInteger(code)&&code>0&&code<100000?'provider_'+code:
    m?.tool_calls?.length||v?.tool_calls?.length?'tool_blocked':c?.finish_reason==='content_filter'?'filtered':
    m?.role&&m.role!=='assistant'?'role_blocked':typeof v?.response==='string'?'blank':
    c?.finish_reason==='length'?'incomplete':out?.error?'provider_error':v?.choices?['choices',c?.finish_reason==='stop'?'stop':'other',
    m?.role==='assistant'?'assistant':'unknown',typeof m?.content,typeof c?.text,typeof c?.delta?.content,
    typeof m?.reasoning_content].join('_'):'unusable_output')
  }
  if(Buffer.byteLength(s)>1600)invalid('oversize_output')
  return s
 }finally{clearTimeout(timer)}
}

// Shares the mail object's SQLite transaction boundary and alarm, but never reads mail.
export class Resident{
 constructor(host){
  this.h=host
  this.db=host.db
  this.one=host.one.bind(host)
  this.work=new Set()
  for(const sql of [
   'CREATE TABLE IF NOT EXISTS cl_jobs(ticket TEXT PRIMARY KEY,dir TEXT,me TEXT,peer TEXT,rev INTEGER,other INTEGER,engine TEXT,lease TEXT,job TEXT,ready TEXT,gate TEXT,answer TEXT,ack TEXT,state TEXT,due INTEGER,tries INTEGER,until INTEGER,created INTEGER,keep INTEGER,started INTEGER,actor TEXT,caller TEXT)',
   'CREATE TABLE IF NOT EXISTS cl_events(ticket TEXT,at INTEGER,state TEXT)',
   'CREATE INDEX IF NOT EXISTS cl_due ON cl_jobs(due)',
   'CREATE INDEX IF NOT EXISTS cl_owner ON cl_jobs(me,peer,created)',
   'CREATE INDEX IF NOT EXISTS cl_log ON cl_events(ticket,at)'
  ])this.db(sql)
  for(const r of this.db('SELECT * FROM cl_jobs WHERE lease IS NOT NULL')){
   if(!services(host.env).includes(r.engine)||!Object.hasOwn(host.peers,home(r.peer)))this.redact(r)
  }
 }
 row(ticket){return this.one('SELECT * FROM cl_jobs WHERE ticket=?',ticket)}
 own(ticket,me,peer,rev){
  const r=this.one('SELECT * FROM cl_jobs WHERE ticket=? AND me=? AND peer=? AND rev=?',ticket,me,peer,rev)
  must(r,404)
  return r
 }
 event(ticket,state){this.db('INSERT INTO cl_events VALUES(?,?,?)',ticket,now(),state)}
 check(r,...states){
  must(r&&future(r.keep)&&future(r.until),410)
  must(states.includes(r.state),410)
  this.h.permit(r.me,r.peer,'text',r.rev)
  must(services(this.h.env).includes(r.engine),403)
  this.h.peer(home(r.peer))
  return r
 }
 load(ticket,...states){return this.check(this.row(ticket),...states)}
 // Redact the payload immediately. Keep only metadata for quotas, deduplication and audit.
 end(r,state){
  if(!r||final.includes(r.state))return
  must(final.includes(state)&&state!=='done')
  this.db('UPDATE cl_jobs SET state=?,due=NULL,lease=NULL,job=NULL,ready=NULL,gate=NULL,answer=NULL,ack=NULL WHERE ticket=?',state,r.ticket)
  this.event(r.ticket,state)
  this.h.signal(r.me)
 }
 redact(r){
  if(r.state!=='done')return this.end(r,'revoked')
  this.db('UPDATE cl_jobs SET lease=NULL,job=NULL,ready=NULL,gate=NULL,answer=NULL,ack=NULL WHERE ticket=?',r.ticket)
  this.event(r.ticket,'redacted')
 }
 changed(me,peer){
  for(const r of this.db('SELECT * FROM cl_jobs WHERE me=? AND peer=? AND lease IS NOT NULL',me,peer)){
   try{this.h.permit(me,peer,'text',r.rev)}catch{this.redact(r)}
  }
 }
 sweep(){
  this.db('DELETE FROM cl_jobs WHERE created<=? AND (started IS NULL OR started<=?)',now()-D,now()-D)
  this.db('DELETE FROM cl_events WHERE at<=?',now()-D)
  for(const r of this.db('SELECT * FROM cl_jobs WHERE lease IS NOT NULL AND (keep<=? OR (until<=? AND state!=?))',now(),now(),'done')){
   if(r.state==='done')this.redact(r)
   else this.end(r,'expired')
  }
 }
 nonce(key,tag,at){
  must(hex(key)&&Number.isSafeInteger(at)&&Math.abs(at-now())<=75,408)
  this.db('DELETE FROM cmds WHERE at<?',now()-180)
  must(!this.one('SELECT 1 FROM cmds WHERE id=?',key),409)
  this.db('INSERT INTO cmds VALUES(?,?,?,NULL)',key,now(),tag)
 }
 insert(dir,me,peer,g,other,lease,job){
  const l=lease.p,ticket=ref(lease),actor=address(l.src)[2],caller=address(l.dst)[2]
  const until=job?job.p.until:l.until,state=job?'scheduled':'leased'
  must(!this.row(ticket),409)
  must(this.one('SELECT COUNT(*) n FROM cl_jobs WHERE created>?',now()-D).n<500,429)
  must(this.one('SELECT COUNT(*) n FROM cl_jobs WHERE created>? AND (actor=? OR caller=?)',now()-D,actor,caller).n<24,429)
  must(!this.one("SELECT 1 FROM cl_jobs WHERE me=? AND peer=? AND dir=? AND rev=? AND until>? AND lease IS NOT NULL AND state!='done'",me,peer,dir,g.rev,now()),409)
  this.db('INSERT INTO cl_jobs(ticket,dir,me,peer,rev,other,engine,lease,job,state,due,tries,until,created,keep,actor,caller) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
   ticket,dir,me,peer,g.rev,other,l.engine,stringify(lease),job?stringify(job):null,state,job?job.p.start:until,0,until,now(),Math.min(g.until,now()+D),actor,caller)
  this.event(ticket,state)
  this.h.signal(me)
  return this.row(ticket)
 }
 summary(r){
  const state=!final.includes(r.state)&&!future(r.until)?'expired':r.state
  return {ticket:r.ticket,dir:r.dir,state,engine:r.engine,until:r.until,created:r.created,keep:r.keep,
   start:r.job?parse(r.job).p.start:null,started:r.started,answered:r.answer?parse(r.answer).p.at:null,received:r.ack?parse(r.ack).p.at:null}
 }
 profile(){return {[this.h.self]:{key:this.h.key.key},...this.h.peers}}
 detail(r){
  const events=this.db('SELECT at,state FROM cl_events WHERE ticket=? ORDER BY rowid',r.ticket)
  const result={...this.summary(r),events}
  if(r.state==='done'&&r.ack&&future(r.keep)){
   const data=parseRow(r)
   inspect(data,this.profile(),r.ticket)
   result.bundle=data
  }
  return result
 }
 async cross(x,op,data={},ticket=x.ticket||''){
  const node=home(x.peer),target=this.h.peer(node)
  const q=stamp(this.h.key,'cloud.route',{from:this.h.self,to:node,at:now(),nonce:id(),
   src:x.me,dst:x.peer,rev:x.rev,ticket,op,body:stringify(data)})
  const url=target.url+'/v1/cloud-hop'
  const init={method:'POST',headers:{'content-type':'application/json'},body:stringify(q),redirect:'manual',signal:AbortSignal.timeout(10000)}
  const response=await(target.binding?this.h.env[target.binding].fetch(url,init):fetch(url,init))
  must(response.ok,response.status)
  must(Number(response.headers.get('content-length')||0)<18000,502)
  const s=await response.text()
  must(s.length<18000,502)
  return proof(parse(s),target.key,'proof',q)
 }
 async peek(x){
  const d=await this.cross(x,'peek',{},'')
  must(Number.isSafeInteger(d.rev)&&d.rev>0&&future(d.until)&&Array.isArray(d.engines),403)
  const common=services(this.h.env).filter(e=>d.engines.includes(e))
  if(d.lease){
   const l=command(d.lease,'cloud.enable')
   must(l.src===x.peer&&l.dst===x.me&&l.other===x.rev&&l.rev===d.rev&&l.until<=d.until&&future(l.until)&&common.includes(l.engine),403)
  }
  return {rev:d.rev,until:d.until,lease:d.lease,engines:common}
 }
 async command(q){
  const p=command(q),me=p.src,peer=p.dst,rev=p.rev
  must(home(me)===this.h.self,403)
  this.h.peer(home(peer))
  this.nonce(p.id,ref(q),p.at)
  const grant=()=>this.h.permit(me,peer,'text',rev)
  const g=grant(),x={me,peer,rev}
  if(p.kind==='cloud.list'){
   const rows=this.db('SELECT * FROM cl_jobs WHERE me=? AND peer=? AND rev=? AND keep>? ORDER BY rowid DESC LIMIT 24',me,peer,rev,now())
   return this.h.reply(q,rows.map(r=>this.summary(r)))
  }
  if(p.kind==='cloud.get'||p.kind==='cloud.stop'){
   let r=this.own(p.ticket,me,peer,rev)
   if(p.kind==='cloud.stop'){
    must(!final.includes(r.state),409)
    this.end(r,'cancelled')
    try{await this.cross(r,'stop',{q})}catch{}
    grant()
    r=this.own(p.ticket,me,peer,rev)
   }
   return this.h.reply(q,this.detail(r))
  }
  const d=await this.peek(x)
  grant()
  if(p.kind==='cloud.peek')return this.h.reply(q,d)
  must(future(p.until)&&p.until<=g.until&&p.until<=d.until&&d.engines.includes(p.engine),403)
  if(p.kind==='cloud.enable'){
   must(p.other===d.rev,403)
   return this.h.reply(q,this.summary(this.insert('in',me,peer,g,d.rev,q,null)))
  }
  must(p.kind==='cloud.post'&&d.lease&&p.start>now()+2,409)
  bind(d.lease,q)
  return this.h.reply(q,this.summary(this.insert('out',me,peer,g,d.rev,d.lease,q)))
 }
 hop(q){
  const h=check(q,this.h.peer(q.p.from).key,'cloud.route','from to src dst rev op nonce at ticket body')
  const me=h.dst,peer=h.src
  must(h.to===this.h.self&&home(me)===this.h.self&&h.from===home(peer)&&h.from!==this.h.self,403)
  must(typeof h.body==='string'&&Number.isSafeInteger(h.rev)&&h.rev>0,403)
  this.nonce(h.nonce,ref(q),h.at)
  const data=parse(h.body),reply=x=>this.h.reply(q,x)
  const g=this.h.permit(me,peer,'text')
  if(h.op==='peek'){
   must(h.ticket==='')
   must(h.body==='{}')
   const r=this.one("SELECT * FROM cl_jobs WHERE dir='in' AND me=? AND peer=? AND rev=? AND other=? AND state='leased' AND until>?",me,peer,g.rev,h.rev,now())
   return reply({rev:g.rev,until:g.until,lease:r?parse(r.lease):null,engines:services(this.h.env)})
  }
  must(digest(h.ticket))
  const r=this.own(h.ticket,me,peer,g.rev)
  must(r.other===h.rev,403)
  if(h.op==='stop'){
   exact(data,'q')
   const p=command(data.q,'cloud.stop')
   must(p.src===peer&&p.dst===me&&p.rev===r.other&&p.ticket===r.ticket&&Math.abs(p.at-now())<=90,403)
   this.end(r,'cancelled')
   return reply(this.summary(this.row(r.ticket)))
  }
  if(h.op==='state'){
   exact(data,'task')
   must(r.dir==='in'&&digest(data.task)&&(!r.job||ref(parse(r.job))===data.task),403)
   return reply({state:this.summary(r).state})
  }
  if(h.op==='put'){
   exact(data,'job')
   must(r.dir==='in'&&r.lease,410)
   const j=bind(parse(r.lease),data.job)
   must(j.ticket===r.ticket&&j.start<=now()&&future(j.until),410)
   if(r.job){
    must(same(parse(r.job),data.job),409)
    return reply({ready:parse(r.ready)})
   }
   this.check(r,'leased')
   const ready=stamp(this.h.key,'cloud.ready',{ticket:r.ticket,task:ref(data.job),at:now()})
   this.db("UPDATE cl_jobs SET state='queued',job=?,ready=?,until=?,due=?,tries=0 WHERE ticket=?",
    stringify(data.job),stringify(ready),j.until,now()+2,r.ticket)
   this.event(r.ticket,'queued')
   this.h.signal(me)
   return reply({ready})
  }
  must(r.dir==='out'&&r.job,410)
  const {job,ready,gate,answer:prior,ack}=parseRow(r),remote=this.h.peer(h.from).key
  if(h.op==='live'){
   exact(data,'ready')
   this.check(r,'scheduled','sent')
   const a=take(data.ready,job,remote)
   must(a.at<=now()&&(!ready||same(ready,data.ready)),403)
   const gate=stamp(this.h.key,'cloud.live',{ticket:r.ticket,ready:ref(data.ready),at:now()})
   this.db("UPDATE cl_jobs SET state='sent',ready=?,gate=?,due=?,tries=0 WHERE ticket=?",stringify(data.ready),stringify(gate),now()+40,r.ticket)
   this.event(r.ticket,'authorized')
   return reply({gate})
  }
  if(h.op==='commit'){
   exact(data,'answer')
   must(ready&&gate,403)
   const a=validateAnswer(data.answer,gate,job,remote)
   must(a.at<=now(),403)
   if(ack){
    must(same(prior,data.answer),403)
    return reply({ack})
   }
   this.check(r,'sent')
   const c=stamp(this.h.key,'cloud.ack',{ticket:r.ticket,answer:ref(data.answer),at:now()})
   this.done(r,data.answer,c)
   return reply({ack:c})
  }
  must(h.op==='active')
  exact(data,'task')
  must(data.task===ref(job),403)
  if(ack)return reply({ack})
  this.check(r,'sent')
  return reply({active:1})
 }
 done(r,answer,ack){
  const bundle={...parseRow(r),answer,ack}
  inspect(bundle,this.profile(),r.ticket)
  this.db("UPDATE cl_jobs SET state='done',answer=?,ack=?,started=?,due=NULL WHERE ticket=?",stringify(answer),stringify(ack),answer.p.started,r.ticket)
  this.event(r.ticket,'done')
  this.h.signal(r.me)
 }
 budget(r){
  if(r.engine!==model)return true
  const c=this.one('SELECT COUNT(*) n, COUNT(CASE WHEN actor=? OR caller=? THEN 1 END) responder, COUNT(CASE WHEN actor=? OR caller=? THEN 1 END) requester FROM cl_jobs WHERE dir=? AND engine=? AND started>?',
   r.actor,r.actor,r.caller,r.caller,'in',model,now()-D)
  return c.n<32&&Math.max(c.responder,c.requester)<4&&!this.one("SELECT 1 FROM cl_jobs WHERE state='running' AND engine=?",model)
 }
 async dispatch(r){
  const {job,lease}=parseRow(r)
  // Do not disclose the prompt to a revoked destination on a retry.
  const state=(await this.cross(r,'state',{task:ref(job)})).state
  this.load(r.ticket,'scheduled')
  if(final.includes(state))return this.end(r,state==='done'?'failed':state)
  must(['leased','queued','running','returning'].includes(state),403)
  if(state==='leased'){
   const d=await this.peek(r)
   this.load(r.ticket,'scheduled')
   must(same(lease,d.lease),403)
  }
  const {ready}=await this.cross(r,'put',{job})
  take(ready,job,this.h.peer(home(r.peer)).key)
  const current=this.row(r.ticket)
  if(current.state!=='scheduled')return
  this.check(current,'scheduled')
  this.db("UPDATE cl_jobs SET state='sent',ready=?,due=?,tries=0 WHERE ticket=?",stringify(ready),now()+15,r.ticket)
  this.event(r.ticket,'sent')
  this.h.signal(r.me)
 }
 async wait(r){
  const {state}=await this.cross(r,'state',{task:ref(parse(r.job))})
  if(this.row(r.ticket).state!=='sent')return
  if(final.includes(state))return this.end(r,state==='done'?'failed':state)
  must(['queued','running','returning'].includes(state),403)
  this.db("UPDATE cl_jobs SET due=?,tries=0 WHERE ticket=? AND state='sent'",now()+25,r.ticket)
 }
 async perform(r){
  const {job,ready}=parseRow(r)
  const {gate}=await this.cross(r,'live',{ready})
  live(gate,ready,job,this.h.peer(home(r.peer)).key)
  must(gate.p.at<=now()&&now()-gate.p.at<=12,403)
  this.load(r.ticket,'queued')
  if(!this.budget(r))return this.end(r,'budget')
  const started=now()
  // Durable mark before model I/O. On recovery, never invoke an ambiguous run again.
  this.db("UPDATE cl_jobs SET state='running',gate=?,started=?,due=?,tries=0 WHERE ticket=?",stringify(gate),started,started+50,r.ticket)
  this.event(r.ticket,'running')
  try{
   if(this.h.s.sync)await this.h.s.sync()
   this.load(r.ticket,'running')
   must(now()-gate.p.at<=12,403)
   const output=await answer(this.h.env,job.p)
   this.load(r.ticket,'running')
   const result=stamp(this.h.key,'cloud.answer',{task:ref(job),ticket:r.ticket,gate:ref(gate),engine:r.engine,started,at:now(),output})
   validateAnswer(result,gate,job,this.h.key.key)
   this.db("UPDATE cl_jobs SET state='returning',answer=?,due=?,tries=0 WHERE ticket=?",stringify(result),now(),r.ticket)
   this.event(r.ticket,'returning')
  }catch(e){
   const current=this.row(r.ticket)
   if(current?.state==='running'){
    this.event(r.ticket,e instanceof ModelFailure?e.cause41:failure(e))
    this.end(current,e.status===403?'revoked':'failed')
   }
  }
 }
 async sendBack(r){
  const {job,answer}=parseRow(r)
  let {ack,active}=await this.cross(r,'active',{task:ref(job)})
  this.load(r.ticket,'returning')
  if(!ack){
   must(active===1,403)
   const result=await this.cross(r,'commit',{answer})
   ack=result.ack
  }
  this.load(r.ticket,'returning')
  received(ack,answer,job,this.h.peer(home(r.peer)).key)
  this.done(r,answer,ack)
 }
 async step(t){
  if(this.work.has(t))return
  const r=this.row(t)
  if(!r||r.due===null||r.due>now()||final.includes(r.state))return
  if(!future(r.until))return this.end(r,'expired')
  if(r.state==='running')return this.end(r,'interrupted')
  this.work.add(t)
  try{
   this.check(r,'scheduled','queued','returning','sent')
   this.db('UPDATE cl_jobs SET due=?,tries=tries+1 WHERE ticket=?',now()+Math.min(120,5*2**r.tries),t)
   if(r.state==='scheduled')await this.dispatch(r)
   if(r.state==='sent')await this.wait(r)
   if(r.state==='queued')await this.perform(r)
   if(r.state==='returning')await this.sendBack(r)
  }catch(e){
   const current=this.row(t)
   if(current?.state===r.state){
    if(hard.has(e.status)||r.tries>=5)this.end(current,e.status===403?'revoked':e.status===410?'cancelled':e.status===404?'unavailable':'failed')
    else this.event(t,'retry')
   }
  }finally{this.work.delete(t)}
 }
 async schedule(){
  const next=this.one('SELECT MIN(due) n FROM cl_jobs WHERE due IS NOT NULL').n
  if(next)await this.h.arm(Math.max(1000,1000*(next-now())))
 }
 async drain(){
  this.sweep()
  const batch=this.db('SELECT ticket,state FROM cl_jobs WHERE due<=? ORDER BY due,created LIMIT 4',now())
  // One model slot per alarm, other messages can progress independently.
  let slot=false
  const tasks=[]
  for(const r of batch){
   if(r.state==='queued'){
    if(slot)continue
    slot=true
   }
   tasks.push(this.step(r.ticket))
  }
  await Promise.all(tasks)
  await this.schedule()
 }
}
