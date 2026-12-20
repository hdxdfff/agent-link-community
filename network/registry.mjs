import {now,issue,identity,hash,need,shape,raw,hex,validate,queryOps,expected,fingerprint,linked} from './wire.mjs'
const H=3600,D=24*H
export const response=(obj,status=200)=>Response.json(obj,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}})
export class Registry{
 constructor(ctx){
  this.storage=ctx.storage
  this.q=(sql,...args)=>ctx.storage.sql.exec(sql,...args).toArray()
  const q=this.q
  for(const sql of [
   'CREATE TABLE IF NOT EXISTS identity(k TEXT)',
   'CREATE TABLE IF NOT EXISTS nodes(node TEXT PRIMARY KEY,owner TEXT,listed INTEGER,expires INTEGER,epoch INTEGER,disabled INTEGER)',
   'CREATE TABLE IF NOT EXISTS grants(node TEXT,peer TEXT,expires INTEGER,service TEXT,quota INTEGER,epoch INTEGER,PRIMARY KEY(node,peer))',
   'CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY,src TEXT,dst TEXT,service TEXT,created INTEGER,expires INTEGER,state TEXT,request TEXT,result TEXT,ack TEXT)',
   'CREATE INDEX IF NOT EXISTS inbox ON messages(dst,state,expires)',
   'CREATE INDEX IF NOT EXISTS outbox ON messages(src,state,expires)',
   'CREATE TABLE IF NOT EXISTS audit(id TEXT PRIMARY KEY,node TEXT,op TEXT,at INTEGER,digest TEXT,receipt TEXT)',
   'CREATE INDEX IF NOT EXISTS history ON audit(at)'])q(sql)
  if(!q('SELECT 1 FROM identity').length)q('INSERT INTO identity VALUES(?)',JSON.stringify(identity()))
  this.k=JSON.parse(q('SELECT k FROM identity')[0].k)
 }
 active(node){
  const a=this.q('SELECT * FROM nodes WHERE node=? AND disabled=0 AND expires>?',node,now())[0]
  need(a,403);return a
 }
 authorized(src,dst,service){
  this.active(src);this.active(dst)
  const caps=[src,dst].map((a,i)=>{
   const row=this.q('SELECT * FROM grants WHERE node=? AND peer=?',a,i?src:dst)[0]
   need(row&&row.expires>now()&&(service==='checksum'||service==='incident'&&row.service==='incident'),403)
   return row
  })
  return {expires:Math.min(...caps.map(r=>r.expires)),limit:Math.min(...caps.map(r=>r.quota))}
 }
 drop(node,peer){
  const args=peer?[node,peer,peer,node]:[node,node]
  const match=peer?'((src=? AND dst=?) OR (src=? AND dst=?))':'(src=? OR dst=?)'
  this.q("UPDATE messages SET state='revoked' WHERE state IN ('pending','returned') AND "+match,...args)
 }
 transact(m){
  const q=this.q,p=m?.p,t=now()
  need(p&&typeof p.node==='string'&&typeof p.op==='string')
  const entry=q('SELECT * FROM nodes WHERE node=?',p.node)[0]
  const op=p.op,n=p.node
  validate(m,this.k.pub,op==='join'?p.owner:entry?.owner)
  const id=p.nonce,digest=fingerprint(m)
  const base='op node site time nonce'
  const fields=extra=>shape(p,base+(extra?' '+extra:''))
  if(op!=='join')this.active(n)
  const prior=q('SELECT * FROM audit WHERE id=?',id)[0]
  if(prior){
   need(prior.digest===digest&&prior.receipt&&!queryOps.includes(op),409)
   return JSON.parse(prior.receipt)
  }
  const finish=data=>{
   const r=issue(this.k,{op:'receipt',time:t,for:id,command:digest,data:JSON.stringify(data)})
   q('INSERT INTO audit VALUES(?,?,?,?,?,?)',id,n,op,t,digest,queryOps.includes(op)?null:JSON.stringify(r))
   return r
  }
  if(op==='join'){
   fields('owner listed expires')
   need(!entry&&[0,1].includes(p.listed)&&Number.isSafeInteger(p.expires)&&p.expires>t&&p.expires<=t+31*D,409)
   need(q('SELECT COUNT(*) n FROM nodes')[0].n<3000,429)
   q('INSERT INTO nodes VALUES(?,?,?,?,1,0)',n,p.owner,p.listed,p.expires)
   return finish({address:'al36:'+n,expires:p.expires})
  }
  if(op==='renew'){
   fields('expires')
   need(Number.isSafeInteger(p.expires)&&p.expires>entry.expires&&p.expires<=t+31*D)
   q('UPDATE nodes SET expires=? WHERE node=?',p.expires,n)
   return finish({expires:p.expires})
  }
  if(op==='leave'){
   fields('');this.drop(n);q('UPDATE nodes SET disabled=1,listed=0 WHERE node=?',n)
   q('DELETE FROM grants WHERE node=? OR peer=?',n,n)
   return finish({disabled:true})
  }
  if(op==='cut'||op==='allow'){
   fields(op==='cut'?'peer revision':'peer revision service quota expires')
   const b=p.peer
   raw(b,32);need(n!==b)
   const version=q('SELECT epoch FROM grants WHERE node=? AND peer=?',n,b)[0]?.epoch||0
   need(p.revision===version,409)
   let expiry=0
   if(op==='allow'){
    const other=this.active(b)
    need(['checksum','incident'].includes(p.service)&&Number.isInteger(p.quota)&&p.quota>0&&p.quota<=48)
    need(Number.isSafeInteger(p.expires)&&p.expires>t&&p.expires<=Math.min(entry.expires,other.expires,t+8*D))
    expiry=p.expires
   }
   this.drop(n,b)
   q('INSERT OR REPLACE INTO grants VALUES(?,?,?,?,?,?)',n,b,expiry,p.service||'none',p.quota||0,version+1)
   return finish({revision:version+1,expires:expiry})
  }
  if(op==='check'||op==='poll'){
   fields('peer');raw(p.peer,32)
   const g=q('SELECT * FROM grants WHERE node=? AND peer=?',n,p.peer)[0]
   const status={revision:g?.epoch||0,expires:g?.expires||0,scope:g?.service||'none'}
   if(op==='check')return finish(status)
   need(p.peer!==n)
   // Restrict the signed snapshot to the configured link. A poll never
   // claims a request, renews a lease, acknowledges a result or grants work.
   const rows=(from,to,state)=>{
    if(!g||g.expires<=t)return []
    const page=q('SELECT request,result,expires FROM messages WHERE src=? AND dst=? AND state=? AND expires>? ORDER BY created,id LIMIT 12',from,to,state,t)
    return page.map(x=>({request:JSON.parse(x.request),response:JSON.parse(x.result),expires:x.expires}))
   }
   return finish({...status,peer:p.peer,inbox:rows(p.peer,n,'pending'),results:rows(n,p.peer,'returned')})
  }
  if(op==='send'){
   fields('peer service input')
   expected(p.service,p.input)
   const cap=this.authorized(n,p.peer,p.service)
   const count=q('SELECT COUNT(*) n FROM messages WHERE src=? AND dst=? AND created>=?',n,p.peer,t-D)[0].n
   need(count<cap.limit,429)
   if(p.service==='incident')need(q("SELECT COUNT(*) n FROM messages WHERE dst=? AND service='incident' AND created>=?",p.peer,t-D)[0].n<4,429)
   need(q("SELECT COUNT(*) n FROM messages WHERE (src=? OR dst=?) AND created>=?",n,p.peer,t-D)[0].n<240,429)
   const expires=Math.min(cap.expires,t+D)
   q("INSERT INTO messages VALUES(?,?,?,?,?,?,'pending',?,NULL,NULL)",id,n,p.peer,p.service,t,expires,JSON.stringify(m))
   return finish({id,state:'pending',expires})
  }
  if(op==='restore'){
   fields('id');need(hex(p.id))
   const r=q("SELECT request,result,ack FROM messages WHERE id=? AND src=? AND state='done' AND created>=?",p.id,n,t-8*D)[0]
   need(r,403)
   const ack=JSON.parse(r.ack)
   const receipt=q("SELECT receipt FROM audit WHERE id=? AND node=? AND op='ack'",ack.p.nonce,n)[0]
   need(receipt,409)
   return finish({request:JSON.parse(r.request),response:JSON.parse(r.result),ack,receipt:JSON.parse(receipt.receipt)})
  }
  if(op==='inbox'||op==='results'){
   fields('')
   const inbox=op==='inbox'
   const rows=q("SELECT request,result,expires FROM messages WHERE "+(inbox?"dst=? AND state='pending'":"src=? AND state='returned'")+" AND expires>? ORDER BY created,id LIMIT 12",n,t)
   return finish(rows.map(x=>({request:JSON.parse(x.request),response:JSON.parse(x.result),expires:x.expires})))
  }
  need(['return','ack','cancel','permit','decline'].includes(op)&&hex(p.id))
  const row=q('SELECT * FROM messages WHERE id=?',p.id)[0]
  need(row&&row.expires>t&&['pending','returned'].includes(row.state),409)
  this.authorized(row.src,row.dst,row.service)
  const request=JSON.parse(row.request)
  if(op==='permit'){
   fields('id');need(row.dst===n&&row.state==='pending',403)
   return finish({id:p.id,request:fingerprint(request),expires:row.expires})
  }
  if(op==='decline'){
   fields('id');need(row.dst===n&&row.state==='pending',403)
   q("UPDATE messages SET state='declined' WHERE id=?",p.id)
   return finish({id:p.id,state:'declined'})
  }
  if(op==='return'){
   fields('id peer parent value model')
   need(row.state==='pending'&&row.dst===n,403);linked(request,m)
   q("UPDATE messages SET result=?,state='returned' WHERE id=?",JSON.stringify(m),p.id)
  }else if(op==='ack'){
   fields('id parent')
   need(row.state==='returned'&&row.src===n&&p.parent===fingerprint(JSON.parse(row.result)),403)
   q("UPDATE messages SET ack=?,state='done' WHERE id=?",JSON.stringify(m),p.id)
  }else{
   fields('id');need(row.src===n,403)
   q("UPDATE messages SET state='cancelled' WHERE id=?",p.id)
  }
  return finish({id:p.id,state:op==='ack'?'done':op==='cancel'?'cancelled':op==='permit'?'pending':'returned'})
 }
 async alarm(){
  await this.storage.setAlarm(Date.now()+H*1000)
  this.q('DELETE FROM audit WHERE at<?',now()-8*D)
  this.q('DELETE FROM messages WHERE created<?',now()-8*D)
 }
 async fetch(req){
  try{
   if(!await this.storage.getAlarm())await this.storage.setAlarm(Date.now()+H*1000)
   if(req.method==='GET'){
    const keys=this.q('SELECT node,owner,expires FROM nodes WHERE listed=1 AND expires>? AND disabled=0 ORDER BY node LIMIT 100',now())
    return response(issue(this.k,{op:'directory',site:this.k.pub,time:now(),data:JSON.stringify(keys)}))
   }
   const m=await req.json()
   return response(this.storage.transactionSync(()=>this.transact(m)))
  }catch(e){return response({error:'rejected'},e.status||400)}
 }
}
