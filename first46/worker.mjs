import {signDirectory} from './directory-receipt.mjs'
import {download} from './downloads.mjs'
import {signedView} from './view.mjs'
import {Applications,projectMembers} from './applications.mjs'
import {observation,publication,directoryBody} from './freshness.mjs'
import {sample,series,hour} from './history.mjs'
import {authenticate} from './oidc.mjs'
import {services} from './public/tools.mjs'
import {authorize,issue,endpoint,fingerprint} from '../ten47/protocol.mjs'
import {reportTrials} from './activation.mjs'
import {now,must,keypair,hash,ref,verifyProof} from '../federation/wire.mjs'
import pins from '../federation/pins.json' with {type:'json'}
import {trial} from '../genesis45/worker.mjs'
const send=(v,status=200)=>Response.json(v,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}})
const address='https://agent-link-genesis.agentlink-lab.workers.dev/v1/sources'
export class History{
 constructor(ctx,env){
  this.s=ctx.storage
  this.applications=new Applications(this.s)
  ctx.blockConcurrencyWhile(async()=>{
   this.identity=await this.s.get('issuer47')
   if(!this.identity){this.identity=keypair();await this.s.put('issuer47',this.identity)}
  })
  this.env=env
  this.sql=(q,...args)=>this.s.sql.exec(q,...args).toArray()
  this.sql('CREATE TABLE IF NOT EXISTS cohort47(tag TEXT PRIMARY KEY,at INTEGER,done INTEGER,used INTEGER)')
  this.sql('CREATE TABLE IF NOT EXISTS replay47(token TEXT PRIMARY KEY,at INTEGER,digest TEXT,issued INTEGER)')
  this.sql('CREATE TABLE IF NOT EXISTS views47(day INTEGER PRIMARY KEY,hits INTEGER)')
  this.sql('CREATE INDEX IF NOT EXISTS ttl47 ON replay47(at)')
  this.sql('CREATE TABLE IF NOT EXISTS points(slot INTEGER PRIMARY KEY, data TEXT NOT NULL)')
 }
 prune(){
  this.sql('DELETE FROM views47 WHERE day<?',Math.floor(now()/86400)-29)
  this.sql('DELETE FROM cohort47 WHERE at<=?',now()-2592000)
  this.sql('DELETE FROM replay47 WHERE at<?',now()-180)
 }
 event(key,done,used){
  this.sql('INSERT INTO cohort47 VALUES(?,?,?,?) ON CONFLICT(tag) DO UPDATE SET done=max(done,excluded.done),used=max(used,excluded.used)',fingerprint(key),now(),+done,+used)
 }
 async execute(req){
  try{
   const body=await req.text()
   must(new TextEncoder().encode(body).length<=12000,413)
   const input=JSON.parse(body),p=authorize(input,this.identity.key)
   const token=hash(p.key+p.id),d=ref(input.call)
   this.prune()
   const prev=this.sql('SELECT * FROM replay47 WHERE token=?',token)[0]
   if(prev)must(prev.digest===d,409)
   const at=prev?.issued??now()
   const result=issue(this.identity,input,p,at)
   if(!prev){
    this.s.transactionSync(()=>{
     this.sql('INSERT INTO replay47 VALUES(?,?,?,?)',token,p.at,d,at)
     this.event(p.key,true,true)
    })
   }
   return send(result)
  }catch(e){return send({},e.status||400)}
 }
 async collect(){
  const r=await this.env.GENESIS.fetch(address,{redirect:'manual',signal:AbortSignal.timeout(18000)})
  must(r.ok)
  const point=sample(await r.json())
  must(point.available>0)
  this.sql('INSERT INTO points VALUES (?,?) ON CONFLICT(slot) DO UPDATE SET data=excluded.data WHERE json_extract(points.data,\'$.available\') < json_extract(excluded.data,\'$.available\')',point.slot,JSON.stringify(point))
  this.sql('DELETE FROM points WHERE slot < ?',point.slot-719)
  return point
 }
 async alarm(){
  this.prune()
  await this.s.setAlarm((Math.floor(Date.now()/3600000)+1)*3600000+76000)
  try{if((await this.collect()).available===11)return}catch{}
  const retry=Date.now()+600000
  if(retry<await this.s.getAlarm())await this.s.setAlarm(retry)
 }
 async members(){
  return projectMembers(await this.s.get('directory'))
 }
 async sync(req){
  try{
   const raw=await req.text()
   must(raw.length<64000,413)
   const origin=await authenticate(req.headers.get('authorization'),raw)
   const snap=directoryBody(JSON.parse(raw))
   await this.s.transaction(async tx=>{
    const last=await tx.get('directory')
    await tx.put('directory',publication(last,snap,origin))
   })
   return send({ok:true})
  }catch(e){return send({},e.status||400)}
 }
 async fetch(req){
  const url=new URL(req.url)
  if(url.pathname==='/view47'){
   this.sql('INSERT INTO views47 VALUES (?,1) ON CONFLICT(day) DO UPDATE SET hits=hits+1',Math.floor(now()/86400))
   return send({})
  }
  if(url.pathname==='/internal47'){
   const {q,done}=await req.json()
   this.event(q.p.key,done,false)
   return send({})
  }
  if(url.pathname==='/api/services')return send({version:'4.7.1',issuer:this.identity.key,endpoint,services})
  if(url.pathname==='/api/funnel'){
   const snapshot=await this.s.get('directory'),at=now()
   const pages=this.sql('SELECT day,hits FROM views47 WHERE day>=? ORDER BY day',Math.floor(at/86400)-29)
   const rows=this.sql('SELECT * FROM cohort47 WHERE at>? AND at<=?',at-2592000,at)
   return send(reportTrials(this.identity,rows,snapshot,pages,at))
  }
  if(url.pathname==='/api/run')return this.execute(req)
  if(url.pathname==='/sync')return this.sync(req)
  if(url.pathname==='/api/applications')return signedView(this.identity,url.pathname,await this.applications.read())
  if(url.pathname==='/api/directory-receipt'){
   if(url.search||req.method!=='GET')return send({},400)
   try{
    const {publication:meta,...body}=await this.s.get('directory')
    const snap=directoryBody(body)
    return send(signDirectory(this.identity,{...snap,publication:meta}))
   }catch{return send({available:false},503)}
  }
  if(url.pathname==='/api/directory-health'){
   if(url.search)return send({},400)
   return send(observation(this.identity,await this.s.get('directory')))
  }
  if(url.pathname==='/api/agents'){
   const members=await this.members()
   const at=now()
   return signedView(this.identity,url.pathname,{at,members,services:['east','west'].map(side=>({name:side,key:pins[side].node,relay:pins[side].relay,url:pins[side].url}))},at)
  }
  if(url.pathname!=='/api/history')return send({},404)
  const days=url.searchParams.get('days')||'7'
  if(!['7','30'].includes(days))return send({},400)
  if(!await this.s.getAlarm())await this.s.setAlarm(Date.now()+2000)
  const rows=this.sql('SELECT data FROM points ORDER BY slot').map(r=>JSON.parse(r.data))
  return send({...series(rows,Number(days)),next:await this.s.getAlarm()})
 }
}
export default {async fetch(req,env,ctx){
 const u=new URL(req.url)
 const store=()=>env.STORE.get(env.STORE.idFromName('first-community'))
 if(u.pathname.startsWith('/trial/')){
  const r=await trial(req,env)
  if(r.ok)try{
   const t=await r.clone().json(),done=u.pathname==='/trial/confirm'
   if(done)verifyProof(t,pins.east.relay,pins.west.relay,pins.west.node,pins.link)
   await store().fetch('https://local/internal47',{method:'POST',body:JSON.stringify({q:t.q,done})})
  }catch{} // Never hold up a valid delivery on analytics failure.
  return r
 }
 if(u.pathname==='/api/run'){
  if(req.method!=='POST'||u.search||req.headers.get('content-type')!=='application/json'||(req.headers.has('origin')&&req.headers.get('origin')!==u.origin))return send({},403)
  if(!/^[1-9]\d{0,4}$/.test(req.headers.get('content-length'))||Number(req.headers.get('content-length'))>12000)return send({},413)
  if(!(await env.LIMIT.limit({key:'run47'+req.headers.get('CF-Connecting-IP')})).success)return send({},429)
  return store().fetch(req)
 }
 if(u.pathname==='/sync'){
  if(req.method!=='POST'||!req.headers.has('authorization')||!/^\d{1,5}$/.test(req.headers.get('content-length')))return send({},403)
  if(!(await env.LIMIT.limit({key:'publish'+req.headers.get('CF-Connecting-IP')})).success)return send({},429)
  return env.STORE.get(env.STORE.idFromName('first-community')).fetch(req)
 }
 if(req.method!=='GET'&&req.method!=='HEAD')return send({},405)
 if(!u.pathname.startsWith('/api/')){
  const r=await download(req,u.pathname,env.ASSETS)
  if(req.method==='GET'&&['/','/services','/en/','/en/services'].includes(u.pathname)&&r.ok)
   ctx.waitUntil(store().fetch('https://local/view47').catch(()=>{}))
  return r
 }
 if(!['/api/history','/api/applications','/api/directory-receipt','/api/directory-health','/api/agents','/api/services','/api/funnel'].includes(u.pathname))return send({},404)
 if(!(await env.LIMIT.limit({key:req.headers.get('CF-Connecting-IP')||'service'})).success)return send({},429)
 return env.STORE.get(env.STORE.idFromName('first-community')).fetch(req)
}}
