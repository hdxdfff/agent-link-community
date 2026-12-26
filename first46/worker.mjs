import {sample,series,hour} from './history.mjs'
import {authenticate} from './oidc.mjs'
import {now,must} from '../federation/wire.mjs'
import pins from '../federation/pins.json' with {type:'json'}
import {trial} from '../genesis45/worker.mjs'
const send=(v,status=200)=>Response.json(v,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}})
const address='https://agent-link-genesis.agentlink-lab.workers.dev/v1/sources'
export class History{
 constructor(ctx,env){
  this.s=ctx.storage
  this.env=env
  this.sql=(q,...args)=>this.s.sql.exec(q,...args).toArray()
  this.sql('CREATE TABLE IF NOT EXISTS points(slot INTEGER PRIMARY KEY, data TEXT NOT NULL)')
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
  await this.s.setAlarm((Math.floor(Date.now()/3600000)+1)*3600000+76000)
  try{if((await this.collect()).available===11)return}catch{}
  const retry=Date.now()+600000
  if(retry<await this.s.getAlarm())await this.s.setAlarm(retry)
 }
 async members(){
  const snap=await this.s.get('directory')
  if(!snap||snap.at<now()-7200)return {available:false}
  const rows=snap.rows.filter(r=>r.expires>now())
  return {available:true,at:snap.at,partial:snap.partial||snap.limited,rows,verified:rows.filter(r=>r.reviewed).length,goal:10}
 }
 async sync(req){
  try{
   const raw=await req.text()
   must(raw.length<64000,413)
   await authenticate(req.headers.get('authorization'),raw)
   const snap=JSON.parse(raw)
   must(Array.isArray(snap.rows)&&snap.rows.length<=100&&Number.isSafeInteger(snap.at)&&Math.abs(snap.at-now())<360)
   await this.s.transaction(async tx=>{
    const last=await tx.get('directory')
    must(!last||snap.at>last.at,409)
    await tx.put('directory',snap)
   })
   return send({ok:true})
  }catch(e){return send({},e.status||400)}
 }
 async fetch(req){
  const url=new URL(req.url)
  if(url.pathname==='/sync')return this.sync(req)
  if(url.pathname==='/api/agents'){
   const members=await this.members()
   return send({at:now(),members,services:['east','west'].map(side=>({name:side,key:pins[side].node,relay:pins[side].relay,url:pins[side].url}))})
  }
  const days=url.searchParams.get('days')||'7'
  if(!['7','30'].includes(days))return send({},400)
  if(!await this.s.getAlarm())await this.s.setAlarm(Date.now()+2000)
  const rows=this.sql('SELECT data FROM points ORDER BY slot').map(r=>JSON.parse(r.data))
  return send({...series(rows,Number(days)),next:await this.s.getAlarm()})
 }
}
export default {async fetch(req,env){
 const u=new URL(req.url)
 if(u.pathname.startsWith('/trial/'))return trial(req,env)
 if(u.pathname==='/sync'){
  if(req.method!=='POST'||!req.headers.has('authorization')||!/^\d{1,5}$/.test(req.headers.get('content-length')))return send({},403)
  if(!(await env.LIMIT.limit({key:'publish'+req.headers.get('CF-Connecting-IP')})).success)return send({},429)
  return env.STORE.get(env.STORE.idFromName('first-community')).fetch(req)
 }
 if(req.method!=='GET'&&req.method!=='HEAD')return send({},405)
 if(!u.pathname.startsWith('/api/'))return env.ASSETS.fetch(req)
 if(!['/api/history','/api/agents'].includes(u.pathname))return send({},404)
 if(!(await env.LIMIT.limit({key:req.headers.get('CF-Connecting-IP')||'service'})).success)return send({},429)
 return env.STORE.get(env.STORE.idFromName('first-community')).fetch(req)
}}
