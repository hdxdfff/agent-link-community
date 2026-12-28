import {now,ref,must,raw} from '../federation/wire.mjs'
import {day,tag,retention,validate,audit} from './protocol.mjs'
import {deliveryOps} from './decision.mjs'
import {delivery} from './decision-store.mjs'
const json=(v,status=200)=>Response.json(v,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}})
const pack=JSON.stringify,unpack=JSON.parse
// Both the first write and any provider retries echo the same four signed
// envelopes. A later caller decision belongs to the caller's own receipt.
function written(op,r){
 if(op==='answer')return {record:{offer:r.offer,call:r.call,claim:r.claim,answer:r.answer}}
 return {record:r}
}
export class Desk{
 constructor(ctx,env){
  this.env=env
  this.store=ctx.storage
  this.sql=(q,...args)=>this.store.sql.exec(q,...args).toArray()
  for(const table of [
   'offers(s TEXT PRIMARY KEY,owner TEXT,until INTEGER,quota INTEGER,active INTEGER,data TEXT)',
   'jobs(j TEXT PRIMARY KEY,s TEXT,state TEXT,data TEXT)',
   'barriers(s TEXT,j TEXT,data TEXT,PRIMARY KEY(s,j))',
   'decision_sharing(j TEXT PRIMARY KEY,s TEXT,body TEXT)',
   'cohorts(who TEXT PRIMARY KEY,first INTEGER,last INTEGER)',
   'activity(who TEXT,d INTEGER, PRIMARY KEY(who,d))',
   'ratings(job TEXT PRIMARY KEY,owner TEXT,peer TEXT,label TEXT,d INTEGER,decision TEXT)',
   'reads(n TEXT PRIMARY KEY,expires INTEGER)'
  ])this.sql('CREATE TABLE IF NOT EXISTS '+table)
  this.sql('CREATE INDEX IF NOT EXISTS queue ON jobs(s,state)')
  this.sql('CREATE INDEX IF NOT EXISTS decision_service ON decision_sharing(s)')
  this.sql('CREATE INDEX IF NOT EXISTS ratings_lookup ON ratings(owner,label,d)')
 }
 prune(t){
  this.sql('DELETE FROM decision_sharing WHERE s NOT IN (SELECT s FROM offers WHERE until>? AND active=1)',t)
  this.sql('DELETE FROM jobs WHERE s IN (SELECT s FROM offers WHERE until<=?)',t)
  this.sql('DELETE FROM barriers WHERE s IN (SELECT s FROM offers WHERE until<=?)',t)
  this.sql('DELETE FROM offers WHERE until<=?',t)
  this.sql('DELETE FROM reads WHERE expires<?',t)
  this.sql('DELETE FROM cohorts WHERE last<?',Math.floor(t/day)-29)
  for(const x of ['activity','ratings'])this.sql('DELETE FROM '+x+' WHERE d<?',Math.floor(t/day)-29)
 }
 async alarm(){
  this.prune(now())
  // An idle practice desk has no standing timer. The next request starts
  // housekeeping again. Preserve cleanup while any retained data exists.
  if(['offers','reads','ratings','activity','cohorts'].some(name=>this.sql('SELECT 1 FROM '+name+' LIMIT 1').length))
   await this.store.setAlarm(Date.now()+3600000)
 }
 reputation(owner,label,d){
  const rows=this.sql('SELECT decision,count(*) n,count(distinct peer) peers FROM ratings WHERE owner=? AND label=? AND d>=? GROUP BY decision',tag(owner),label,d-29)
  const accepted=rows.find(x=>x.decision==='accept'),disputed=rows.find(x=>x.decision==='dispute')
  return {accepted:accepted?.n||0,acceptingKeys:accepted?.peers||0,disputed:disputed?.n||0}
 }
 directory(t){
  const rows=this.sql('SELECT * FROM offers WHERE until>? AND active=1 AND quota>0 AND json_extract(data,\'$.p.listed\')=1 ORDER BY rowid DESC LIMIT 101',t)
  return {at:t,official:'https://agent-link-first.agentlink-lab.workers.dev/api/services',
   join:'https://github.com/hdxdfff/agent-link-community/tree/main/open48',truncated:rows.length>100,services:rows.slice(0,100).map(r=>{
   const {label}=unpack(r.data).p
   return {id:r.s,provider:r.owner,label,until:r.until,remaining:r.quota,reputation:this.reputation(r.owner,label,Math.floor(t/day))}
  })}
 }
 community(members,t){
  const d=Math.floor(t/day)
  if(!members.available||members.partial||members.at<t-7200||!Number.isSafeInteger(members.at))
   return {at:t,available:false,reviewed:null,retention:null}
  const keys=new Set(members.rows.filter(x=>x.reviewed===true&&x.expires>t).map(x=>tag(x.key)))
  const events=[],peers=new Set()
  let crossKeyAcceptances=0
  for(const k of keys){
   events.push(...this.sql('SELECT a.who,a.d FROM activity a JOIN cohorts c ON c.who=a.who WHERE c.first>=? AND a.who=?',d-29,k))
   for(const row of this.sql("SELECT peer FROM ratings WHERE owner=? AND d>=? AND decision='accept'",k,d-29)){
    if(keys.has(row.peer)&&row.peer!==k){
     crossKeyAcceptances++
     peers.add([k,row.peer].sort().join('/'))
    }
   }
  }
  return {at:t,available:true,directoryAt:members.at,reviewed:keys.size,goal:10,retention:retention(events,d),
   crossKeyAcceptances,distinctPairs:peers.size,independentOperators:null}
 }
 handle(op,m,t=now(),practice=false){
  const p=validate(m,op,undefined,practice)
  must(p.at>=t-120&&p.at<=t+30,403)
  const token=ref(m),d=Math.floor(t/day)
  if(op==='publish'){
   must(p.until>t,403)
   const prev=this.sql('SELECT active FROM offers WHERE s=?',token)[0]
   if(prev){must(prev.active,409);return {service:token}}
   must(this.sql('SELECT count(*) n FROM offers WHERE owner=? AND until>?',p.key,t)[0].n<16,429)
   must(this.sql('SELECT count(*) n FROM offers')[0].n<4000,429)
   this.sql('INSERT INTO offers VALUES(?,?,?,?,1,?)',token,p.key,p.until,p.limit,pack(m))
   return {service:token}
  }
  // A stop for a not-yet-visible call may only touch the named service.
  // Never reveal whether the same opaque identifier exists on another offer.
  const item=op==='stop'?this.sql('SELECT * FROM jobs WHERE j=? AND s=?',p.job,p.service)[0]:
   p.job?this.sql('SELECT * FROM jobs WHERE j=?',p.job)[0]:null
  const s=p.service||item?.s
  must(s,404)
  const row=this.sql('SELECT * FROM offers WHERE s=?',s)[0]
  must(row&&row.until>t&&p.at<row.until,410)
  const offer=unpack(row.data),{peer,key:owner,label}=offer.p
  must(offer.p.aud===p.aud,403)
  const provider=['pull','claim','answer','withdraw','working','noticed','answercheck',
   'readdecision','seendecision'].includes(op)
  must(p.key===(provider?owner:peer),403)
  if(op==='withdraw'){
   this.sql('UPDATE offers SET active=0 WHERE s=?',s)
   this.sql('DELETE FROM jobs WHERE s=?',s)
   this.sql('DELETE FROM barriers WHERE s=?',s)
   this.sql('DELETE FROM decision_sharing WHERE s=?',s)
   // Let a recovering provider correlate the acknowledgement with this
   // exact request. A fresh signature for the same offer is idempotent.
   return {withdrawn:true,request:token,service:s}
  }
  must(row.active,410)
  if(['pull','lookup','read','working','answercheck','readdecision','decisionstatus'].includes(op)){
   must(!this.sql('SELECT n FROM reads WHERE n=?',token).length,409)
   this.sql('INSERT INTO reads VALUES(?,?)',token,p.at+120)
  }
  if(deliveryOps.includes(op))return delivery(this,op,m,offer,item,t,practice)
  if(op==='lookup')return {offer,remaining:row.quota}
  if(op==='stop'&&!item){
   const old=this.sql('SELECT data FROM barriers WHERE s=? AND j=?',s,p.job)[0]
   if(old)return {cancelled:true,state:'blocked',stop:unpack(old.data)}
   must(this.sql('SELECT count(*) n FROM barriers WHERE s=?',s)[0].n<10,429)
   this.sql('INSERT INTO barriers VALUES(?,?,?)',s,p.job,pack(m))
   return {cancelled:true,state:'blocked',stop:m}
  }
  if(op==='call'){
   must(!this.sql('SELECT 1 FROM barriers WHERE s=? AND j=?',s,token).length,410)
   const existing=this.sql('SELECT state FROM jobs WHERE j=?',token)[0]
   if(existing){must(existing.state!=='cancelled',410);return {job:token}}
   must(row.quota>0,429)
   audit({offer,call:m},s,owner,peer,'call',practice)
   this.sql('UPDATE offers SET quota=quota-1 WHERE s=?',s)
   this.sql('INSERT INTO jobs VALUES(?,?,?,?)',token,s,'queued',pack({offer,call:m}))
   return {job:token}
  }
  if(op==='pull'){
   const first=this.sql("SELECT data FROM jobs WHERE s=? AND state='queued' ORDER BY rowid LIMIT 1",s)[0]
   return {record:first?unpack(first.data):null}
  }
  const r=unpack(item.data)
  // A provider recovering from a missing response knows all three references.
  // Only corroborate that exact envelope over this connection. Never return
  // contents, a decision, an execution permit or a reusable credential.
  if(op==='answercheck'){
   must(r.claim&&p.claim===ref(r.claim)&&p.at>=r.claim.p.at-30,409)
   const stored=item.state==='answered'||item.state==='closed'
   if(stored)must(r.answer&&ref(r.answer)===p.answer,409)
   else must(!r.answer&&['claimed','cancelled'].includes(item.state),409)
   return {request:token,service:s,job:p.job,state:stored?'stored':item.state}
  }
  const stopped=()=>({state:'cancelled',stop:r.stop,claim:r.claim,noticed:r.noticed})
  if(op==='read')return item.state==='cancelled'?
   {...stopped(),record:{offer,call:r.call}}:{state:item.state,record:r}
  if(op==='stop'||op==='cancel'){
   if(op==='stop'&&['answered','closed'].includes(item.state))
    return {cancelled:false,state:item.state,record:r}
   must(['queued','claimed','cancelled'].includes(item.state),409)
   // Preserve the first signed intent and any provider acknowledgement on retry.
   if(!r.stop){
    r.stop=m
    this.sql("UPDATE jobs SET state='cancelled',data=? WHERE j=?",pack(r),p.job)
   }
   return op==='cancel'?{cancelled:true}:{...stopped(),cancelled:true}
  }
  if(op==='working'||op==='noticed'){
   must(r.claim&&p.claim===ref(r.claim),409)
   if(op==='working'){
    must(['claimed','cancelled'].includes(item.state),409)
    // Only this fresh, signed query can be correlated to the TLS response.
    // No customer input, output, identifiers of other tasks or model details.
    return {request:token,state:item.state,stop:r.stop}
   }
   must(item.state==='cancelled'&&r.stop&&p.stop===ref(r.stop)&&p.at>=Math.max(r.claim.p.at,r.stop.p.at)-30,409)
   if(!r.noticed){
    r.noticed=m
    this.sql("UPDATE jobs SET data=? WHERE j=? AND state='cancelled'",pack(r),p.job)
   }
   return {noticed:r.noticed}
  }
  if(r[op]){
   must(op!=='claim'&&ref(r[op])===token,409)
   return written(op,r)
  }
  const [before,after]={claim:['queued','claimed'],answer:['claimed','answered'],confirm:['answered','closed']}[op]
  must(item.state===before,409)
  r[op]=m
  audit(r,s,owner,peer,op,practice)
  this.sql('UPDATE jobs SET state=?,data=? WHERE j=?',after,pack(r),p.job)
  if(op==='confirm'&&!practice){
   this.sql('INSERT INTO ratings VALUES(?,?,?,?,?,?)',p.job,tag(owner),tag(peer),label,d,p.decision)
   if(p.decision==='accept')for(const k of [owner,peer]){
    this.sql('INSERT OR IGNORE INTO activity VALUES(?,?)',tag(k),d)
    this.sql('INSERT INTO cohorts VALUES(?,?,?) ON CONFLICT(who) DO UPDATE SET last=excluded.last',tag(k),d,d)
   }
  }
  return written(op,r)
 }
 async fetch(req){
  try{
   const path=new URL(req.url).pathname
   const practice=path.startsWith('/practice/v1/')
   must(practice?req.method==='POST':path.startsWith('/v1/'),404)
   const op=path.slice(practice?'/practice/v1/'.length:4)
   if(!await this.store.getAlarm())await this.store.setAlarm(Date.now()+3600000)
   if(req.method==='GET'){
    if(op==='directory')return json(this.directory(now()))
    if(op==='community'){
     const u='https://agent-link-first.agentlink-lab.workers.dev/api/agents'
     const r=await this.env.FIRST.fetch(u,{redirect:'manual',signal:AbortSignal.timeout(8000)})
     must(r.ok,503)
     return json(this.community((await r.json()).members,now()))
    }
    if(op==='metrics'){
     const d=Math.floor(now()/day)
     return json({at:now(),days:30,retention:retention(this.sql('SELECT a.who,a.d FROM activity a JOIN cohorts c ON a.who=c.who WHERE c.first>=?',d-29),d),
      decisions:this.sql('SELECT decision,count(*) n FROM ratings WHERE d>=? GROUP BY decision',d-29)})
    }
    must(op==='reputation',404)
    const args=new URL(req.url).searchParams,k=args.get('provider'),label=args.get('label')
    raw(k);must(/^[a-z][a-z0-9-]{2,39}$/.test(label||''))
    return json(this.reputation(k,label,Math.floor(now()/day)))
   }
   const m=await req.json()
   return json(this.store.transactionSync(()=>this.handle(op,m,now(),practice)))
  }catch(e){return json({error:'rejected'},e.status||400)}
 }
}
export default {async fetch(req,env){
 const u=new URL(req.url)
 if(u.pathname==='/')return Response.redirect('https://github.com/hdxdfff/agent-link-community/tree/main/open48',302)
 const practice=u.pathname.startsWith('/practice/v1/')
 if(practice?req.method!=='POST':!u.pathname.startsWith('/v1/'))return json({},404)
 if(req.method!=='GET'){
  if(req.method!=='POST'||u.search||req.headers.get('content-type')!=='application/json'||req.headers.has('origin'))return json({},403)
  if(!/^[1-9]\d{0,3}$/.test(req.headers.get('content-length'))||Number(req.headers.get('content-length'))>6000)return json({},413)
 }
 if(!(await env.LIMIT.limit({key:req.headers.get('CF-Connecting-IP')||'service'})).success)return json({},429)
 return env.DESK.get(env.DESK.idFromName(practice?'practice48':'market48')).fetch(req)
}}
