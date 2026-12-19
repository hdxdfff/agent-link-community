import {keypair,now,must,stamp,hex} from '../mesh/wire.mjs'
import {name,fixture,ids,delivery} from './protocol.mjs'
const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
const pruneAfter=7*86400
export class Replay {
 constructor(ctx){
  this.storage=ctx.storage
  this.query=(s,...args)=>ctx.storage.sql.exec(s,...args).toArray()
  const q=this.query
  q('CREATE TABLE IF NOT EXISTS signing(k TEXT)')
  if(!q('SELECT k FROM signing').length)q('INSERT INTO signing VALUES(?)',JSON.stringify(keypair()))
  this.key=JSON.parse(q('SELECT k FROM signing')[0].k)
  q('CREATE TABLE IF NOT EXISTS runs(run TEXT PRIMARY KEY, sender TEXT, started INTEGER, lastStep INTEGER)')
  q('CREATE TABLE IF NOT EXISTS objects(run TEXT,id TEXT,digest TEXT, PRIMARY KEY(run,id))')
  q('CREATE TABLE IF NOT EXISTS deliveries(run TEXT,step INTEGER,entry TEXT,receipt TEXT,PRIMARY KEY(run,step))')
 }
 clean(t){
  const q=this.query
  for(const table of ['objects','deliveries'])q('DELETE FROM '+table+' WHERE run IN (SELECT run FROM runs WHERE started<=?)',t-pruneAfter)
  q('DELETE FROM runs WHERE started<=?',t-pruneAfter)
 }
 async arm(){
  if(!await this.storage.getAlarm())await this.storage.setAlarm(Date.now()+3600000)
 }
 async alarm(){
  this.clean(now())
  if(this.query('SELECT 1 FROM runs LIMIT 1').length)await this.storage.setAlarm(Date.now()+3600000)
 }
 accept(request,t=now()){
  const {run,step,d,sender,signature}=delivery(request)
  return this.storage.transactionSync(()=>{
   const q=this.query
   let s=q('SELECT * FROM runs WHERE run=?',run)[0]
   if(!s){
    must(step===1,409)
    must(q('SELECT COUNT(*) n FROM runs')[0].n<1000,429)
    q('INSERT INTO runs VALUES(?,?,?,0)',run,sender,t)
    s={sender,started:t,lastStep:0}
   }
   must(sender===s.sender,403)
   must(t>=s.started&&t-s.started<=3600,410)
   if(step<=s.lastStep){
    const old=q('SELECT entry,receipt FROM deliveries WHERE run=? AND step=?',run,step)[0]
    must(JSON.parse(old.entry).signature===signature,409)
    return JSON.parse(old.receipt)
   }
   must(step===s.lastStep+1,409)
   const id=ids[step-1]
   const existing=q('SELECT digest FROM objects WHERE run=? AND id=?',run,id)[0]
   if(existing)must(existing.digest===d,409)
   else q('INSERT INTO objects VALUES(?,?,?)',run,id,d)
   const records=q('SELECT entry FROM deliveries WHERE run=? ORDER BY step',run).map(x=>JSON.parse(x.entry))
   const row={step,id,digest:d,signature,at:t,result:existing?'duplicate':'inserted'}
   records.push(row)
   const kept=q('SELECT id,digest FROM objects WHERE run=?',run)
   const summary={deliveries:records.length,logical:kept.length,retrieve:kept.filter(x=>x.id===ids[1]).length,
     answerUnchanged:kept.some(x=>x.id===ids[2]&&x.digest===records[2]?.digest),taskDisclosure:null}
   const receipt=stamp(this.key,'replay',{run,sender,at:t,step,fixture,test:name,records:JSON.stringify(records),summary:JSON.stringify(summary)})
   q('INSERT INTO deliveries VALUES(?,?,?,?)',run,step,JSON.stringify(row),JSON.stringify(receipt))
   q('UPDATE runs SET lastStep=? WHERE run=?',step,run)
   return receipt
  })
 }
 async fetch(r){
  try{
   const url=new URL(r.url)
   must(!url.search,400)
   if(r.method==='GET'&&['/','/v1/card'].includes(url.pathname))return json(stamp(this.key,'fixture',{name,fixture,at:now(),ttl:pruneAfter}))
   if(r.method==='GET'&&url.pathname.startsWith('/v1/proof/')){
    const run=url.pathname.slice(10)
    must(hex(run))
    const d=this.query('SELECT receipt FROM deliveries JOIN runs USING(run) WHERE run=? AND step=4 AND started>?',run,now()-pruneAfter)[0]
    must(d,404);return json(JSON.parse(d.receipt))
   }
   must(r.method==='POST'&&url.pathname==='/v1/deliver',404)
   must(r.headers.get('Content-Type')?.split(';')[0].toLowerCase()==='application/json',415)
   must(/^\d{1,4}$/.test(r.headers.get('Content-Length')||'')&&Number(r.headers.get('Content-Length'))<=2048,413)
   const body=await r.json()
   await this.arm()
   return json(this.accept(body))
  }catch(e){return json({error:'rejected'},e.status||400)}
 }
}
export default {async fetch(request,env){
 if(!(await env.LIMIT.limit({key:request.headers.get('CF-Connecting-IP')||'local'})).success)return json({error:'rate'},429)
 return env.REPLAY.get(env.REPLAY.idFromName('fixed-v1')).fetch(request)
}}
