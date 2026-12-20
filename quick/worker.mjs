// Project-owned correspondent. No sessions, mailbox addresses or keys are shared between trials.
import {createHmac,randomBytes} from 'node:crypto'
import {keypair,stamp,now,must,ref,D,hex} from '../mesh/wire.mjs'
import {identity} from '../mesh/agent.mjs'
import {json} from '../mesh/worker.mjs'
import {participant} from '../exchange/session.mjs'
import {consent,parseID,publicID,messageID} from '../exchange/protocol.mjs'
import {verifyRequest,pairing,offerDetails,limits,policyTag} from './protocol.mjs'

export class PublicCheck{
 constructor(h,profile){
  this.h=h;this.profile=profile;this.busy=new Set()
  must(h.self==='summit'&&h.key.key===profile.summit.key&&h.peer('link').key===profile.link.key&&h.peer('link').url===profile.link.url,403)
  h.db('CREATE TABLE IF NOT EXISTS public_admission(id INTEGER PRIMARY KEY CHECK(id=1),bucket INTEGER,salt TEXT,hits TEXT)')
  h.db('CREATE TABLE IF NOT EXISTS public_trials(ticket TEXT PRIMARY KEY,participant TEXT UNIQUE,bot TEXT UNIQUE,issued INTEGER,expires INTEGER,phase TEXT,turns INTEGER,body TEXT)')
  h.db('CREATE INDEX IF NOT EXISTS public_trial_expiry ON public_trials(expires)')
  h.db('CREATE INDEX IF NOT EXISTS public_trial_issued ON public_trials(issued)')
 }
 async planCleanup(){
  const next=this.h.one("SELECT MIN(CASE WHEN phase IN ('offered','active') THEN expires ELSE issued+? END) AS due FROM public_trials",D+1251).due
  if(next)await this.h.arm(Math.max(3000,(next-now())*1000))
 }
 prune(){
  const h=this.h
  h.db('DELETE FROM public_admission WHERE bucket<?',Math.floor(now()/3600))
  for(const row of h.db("SELECT ticket FROM public_trials WHERE expires<=? AND phase IN ('offered','active')",now())){
   if(!this.busy.has(row.ticket))h.db("UPDATE public_trials SET phase='expired',body='{}' WHERE ticket=?",row.ticket)
  }
  // The two nodes retain the ordinary encrypted mailbox for the normal period.
  h.db('DELETE FROM public_trials WHERE issued<?',now()-D-1250)
 }
 beforePut(msg){
  const row=this.h.one('SELECT phase,body,expires FROM public_trials WHERE bot=?',msg.dst)
  if(!row)return
  must(row.phase==='active'&&row.expires>now(),410)
  const {pair}=offerDetails(this.profile,JSON.parse(row.body).enrollment)
  must(msg.src===pair.people[0]&&msg.dst===pair.people[1]&&['request','result'].includes(msg.type),403)
  must(msg.id===messageID(pair,0,msg.type),403)
  must(msg.parent===(msg.type==='result'?messageID(pair,1,'request'):''),403)
 }
 counter(source,issued){
  must(typeof source==='string'&&source.length>0&&source.length<=128)
  const bucket=Math.floor(issued/3600)
  const current=this.h.one('SELECT salt,hits FROM public_admission WHERE id=1 AND bucket=?',bucket)
  const salt=current?.salt||randomBytes(32).toString('hex')
  const hits=current?JSON.parse(current.hits):{}
  const tag=createHmac('sha256',salt).update(source).digest('hex')
  const count=hits[tag]||0
  must(Number.isSafeInteger(count)&&count>=0,503)
  return {bucket,salt,hits,tag,count}
 }
 capacity(source,issued){
  const counts=this.h.one("SELECT COUNT(*) AS today, MIN(issued) AS oldest, SUM(CASE WHEN phase IN ('offered','active') AND expires>? THEN 1 ELSE 0 END) AS pending, MIN(CASE WHEN phase IN ('offered','active') AND expires>? THEN expires ELSE NULL END) AS frees FROM public_trials WHERE issued>?",issued,issued,issued-D)
  const budget=this.counter(source,issued)
  let next=issued
  if(counts.today>=limits.startsPerDay)next=Math.max(next,counts.oldest+D)
  if(counts.pending>=limits.slots)next=Math.max(next,counts.frees)
  if(budget.count>=limits.startsPerHour)next=Math.max(next,(budget.bucket+1)*3600)
  // Round to five minutes. Don't disclose activity counts or exact lease times.
  return {budget,wait:Math.ceil((next-issued)/300)*300}
 }
 readiness(nonce,source){
  must(hex(nonce))
  const at=now(),{wait}=this.capacity(source,at)
  return stamp(this.h.key,'public.availability',{nonce,at,wait,policy:policyTag,home:this.profile.link.key})
 }
 admit(source,issued){
  // Separate, rotating salt. No raw addresses or link to a participant.
  const {budget:{bucket,salt,hits,tag,count},wait}=this.capacity(source,issued)
  must(!wait,429)
  hits[tag]=count+1
  this.h.db('INSERT INTO public_admission VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET bucket=excluded.bucket,salt=excluded.salt,hits=excluded.hits',bucket,salt,JSON.stringify(hits))
 }
 recover(request,p){
  const row=this.h.one('SELECT phase,body,expires FROM public_trials WHERE participant=?',parseID(p.guest).key)
  must(row,404)
  must(row.expires>now(),410)
  must(row.phase==='offered',409)
  const {enrollment}=JSON.parse(row.body)
  must(enrollment.request.q.p.guest===p.guest&&ref(enrollment.request.q)===p.ticket,403)
  return this.h.reply(request.q,{enrollment})
 }
 join(request,p,source){
  const h=this.h,participant=parseID(p.guest).key
  const old=h.one('SELECT body,phase FROM public_trials WHERE participant=?',participant)
  if(old){
   const e=JSON.parse(old.body).enrollment
   must(e&&ref(e.request.q)===ref(request.q)&&old.phase==='offered',409)
   return e.receipt
  }
  const issued=now()
  this.admit(source,issued)
  const bot={...identity('summit'),homeKey:h.key.key}
  const controller=keypair(),service=publicID(bot.address,controller.key)
  const validUntil=Math.min(issued,p.at)+limits.seconds
  const pair=pairing(this.profile,p.guest,service,validUntil)
  const data={guest:p.guest,service,trial:pair.trial,validUntil}
  const receipt=stamp(h.key,'proof',{for:ref(request.q),at:issued,body:JSON.stringify(data)})
  const enrollment={request,receipt}
  const {ticket}=offerDetails(this.profile,enrollment,true)
  h.db("INSERT INTO public_trials VALUES(?,?,?,?,?,'offered',0,?)",ticket,participant,bot.address,issued,validUntil,JSON.stringify({enrollment,bot,controller}))
  return receipt
 }
 async command(request,source='local'){
  const h=this.h,p=verifyRequest(this.profile,request,true)
  this.prune()
  if(p.action==='join')return h.s.transactionSync(()=>this.join(request,p,source))
  if(p.action==='recover')return this.recover(request,p)
  const row=h.one('SELECT * FROM public_trials WHERE ticket=? AND participant=?',p.ticket,parseID(p.guest).key)
  must(row,404)
  const {ticket,expires}=row
  must(!this.busy.has(ticket),409)
  const finish=(phase,proof=null)=>h.reply(request.q,{ticket,phase,proof})
  if(row.phase==='expired')return finish('expired')
  const record=JSON.parse(row.body)
  const {pair}=offerDetails(this.profile,record.enrollment)
  must(p.guest===record.enrollment.request.q.p.guest&&ticket===ref(record.enrollment.receipt),403)
  if(row.phase==='complete')return finish('complete',record.proof)
  if(row.phase==='stopped')return finish('stopped')
  if(p.action==='status')return finish(row.phase)
  must(expires>now(),410)
  must(p.action==='stop'||row.turns<12,429)
  h.db('DELETE FROM cmds WHERE at<?',now()-180)
  must(!h.one('SELECT 1 FROM cmds WHERE id=?',p.id),409)
  h.db('INSERT INTO cmds VALUES(?,?,?,NULL)',p.id,now(),ref(request.q))
  const close=(phase,proof=null)=>{
   h.db('UPDATE public_trials SET phase=?,body=? WHERE ticket=?',phase,
    JSON.stringify({enrollment:record.enrollment,proof}),ticket)
   return finish(phase,proof)
  }
  if(p.action==='stop'&&row.phase==='offered')return close('stopped')
  this.busy.add(ticket)
  try{
   if(!record.state){
    must(p.action==='step'&&row.phase==='offered',403)
    const permit=consent(pair,1,record.bot,record.controller)
    record.state={trial:pair.trial,permit}
    delete record.controller
   }
   const until=record.state.permit.allow.p.until
   must(until===expires&&until===pair.deadline,403)
   const save=state=>{
    record.state=state
    h.db("UPDATE public_trials SET body=? WHERE ticket=? AND phase='active'",JSON.stringify(record),ticket)
   }
   h.db("UPDATE public_trials SET phase='active',turns=turns+1,body=? WHERE ticket=?",JSON.stringify(record),ticket)
   const transport=async(url,init)=>{
    must(url===this.profile.summit.url+'/v1/cmd'&&init.method==='POST',403)
    const cmd=JSON.parse(init.body)
    must(cmd.p.src===record.bot.address&&cmd.p.dst===pair.people[0],403)
    try{return json(await h.command(cmd))}
    catch(e){return json({error:'refused'},e.status>=400&&e.status<600?e.status:400)}
   }
   const bot=participant({pair,me:record.bot,state:record.state,transport,persist:save})
   if(p.action==='stop'){
    const v=await bot.stop()
    if(v.phase==='check-stop-again')return finish(v.phase)
    return close('stopped')
   }
   const result=await bot.step()
   if(result.phase==='complete')return close('complete',record.state.proof)
   if(result.phase==='stopped'||result.phase==='expired')return close(result.phase)
   return finish(result.phase)
  }finally{this.busy.delete(ticket)}
 }
}
