import {now,id,keypair,ok,seal,ref,read,answered} from './wire.mjs'
const out=(v,status=200)=>Response.json(v,{status,headers:{'cache-control':'no-store'}})
export class Desk{
 constructor(ctx){
  this.s=ctx.storage
  this.q=(sql,...p)=>this.s.sql.exec(sql,...p).toArray()
  this.q('CREATE TABLE IF NOT EXISTS authority(pub TEXT,sk BLOB)')
  if(!this.q('SELECT pub FROM authority').length){
   const k=keypair()
   this.q('INSERT INTO authority VALUES(?,?)',k.pub,k.sk)
  }
  this.root=this.q('SELECT * FROM authority')[0]
  this.q('CREATE TABLE IF NOT EXISTS sessions(sid TEXT PRIMARY KEY,peer TEXT UNIQUE,expiry INTEGER,sk BLOB,proof TEXT)')
 }
 async alarm(){
  this.q('DELETE FROM sessions WHERE expiry<=?',now())
  if(this.q('SELECT sid FROM sessions LIMIT 1').length)await this.s.setAlarm(Date.now()+60000)
 }
 handle(path,m){
  const {sid,from}=m.p,time=now(),root=this.root
  ok(typeof sid==='string'&&/^[0-9a-f]{32}$/.test(sid))
  if(path==='/invite'){
   const g=read(m,'grant',from,root.pub,sid)
   ok(g.until===g.time+600&&g.time<=time&&time-g.time<120)
   ok(this.q('SELECT COUNT(*) n FROM sessions')[0].n<120)
   const k=keypair()
   const cert=seal(root,{op:'cert',from:root.pub,to:k.pub,sid,time,until:g.until,prev:ref(m)})
   const ask=seal(k,{op:'ask',from:k.pub,to:from,sid,time,text:id(),prev:ref(cert)})
   this.q('INSERT INTO sessions VALUES(?,?,?,?,?)',sid,from,g.until,k.sk,JSON.stringify({grant:m,cert,ask}))
   return {cert,ask}
  }
  const row=this.q('SELECT * FROM sessions WHERE sid=?',sid)[0]
  ok(row&&row.sk&&row.peer===from&&time<row.expiry)
  const t=JSON.parse(row.proof)
  const {b,relay}=answered({...t,answer:m},root.pub,from)
  ok(b.time<=time)
  const ack=seal({pub:relay,sk:row.sk},{op:'ack',from:relay,to:from,sid,time,prev:ref(m)})
  this.q('UPDATE sessions SET sk=NULL,proof=NULL WHERE sid=?',sid)
  return {ack}
 }
 async fetch(req){
  try{
   const path=new URL(req.url).pathname
   if(req.method==='GET'&&path==='/identity')return out({authority:this.root.pub,clock:now()})
   ok(req.method==='POST'&&['/invite','/answer'].includes(path))
   const m=await req.json()
   if(!await this.s.getAlarm())await this.s.setAlarm(Date.now()+60000)
   return out(this.s.transactionSync(()=>this.handle(path,m)))
  }catch{return out({error:'rejected'},400)}
 }
}
export default {async fetch(req,env){
 if(!(await env.LIMIT.limit({key:req.headers.get('CF-Connecting-IP')||'local'})).success)return out({},429)
 if(req.method==='POST'&&(!/^application\/json$/i.test(req.headers.get('content-type')||'')||
  !/^[1-9][0-9]{0,2}$/.test(req.headers.get('content-length')||'')))return out({},400)
 return env.DESK.get(env.DESK.idFromName('one')).fetch(req)
}}
