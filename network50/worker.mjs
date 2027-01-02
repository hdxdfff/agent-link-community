import {watchAuth,accept,notify,wake} from './live.mjs'
import {fields51,initChat,chat,forget,revoke} from './chat.mjs'
import {check,now,ref,must,raw,hex} from '../federation/wire.mjs'
import {validate} from '../open48/protocol.mjs'
import {createPublicKey,verify} from 'node:crypto'
import {Buffer} from 'node:buffer'
export const origin='https://agent-link-names.agentlink-lab.workers.dev'
const json=(x,status=200,headers={})=>Response.json(x,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}})
// Distinguish service failure from an invalid device without logging requests.
const capacity=e=>/exceeded.*rows (read|written)|daily.*limit/i.test(String(e?.message||''))
function unavailable(e){
 const limited=capacity(e)
 console.warn(limited?'directory.storage.capacity':'directory.storage.unavailable')
 return json({error:'service_unavailable'},503,{'Retry-After':limited?'300':'30'})
}
const inviteLimit=20,inviteSeconds=86400
class InvitationLimit extends Error{
 constructor({resetAt,observedAt}){
  super('Invitation window full')
  this.status=429
  this.observedAt=observedAt
  this.retryAfter=resetAt-observedAt
 }
}
const ops={...fields51,enroll:'name card root prior',find:'name',list:'name',invite:'name target',drop:'name target',pair:'name target',share:'name target offer',hide:'name target',unshare:'name target offer epoch'}
const retired=(owner,offer)=>'retired/'+owner+'/'+offer
function proof(msg,op,t){
 must(Object.hasOwn(ops,op))
 const p=check(msg,msg.p.key,op+'50','aud at nonce '+ops[op])
 must(p.aud===origin&&Number.isSafeInteger(p.at)&&p.at>=t-90&&p.at<=t+15&&hex(p.nonce),403)
 must(typeof p.name==='string'&&/^[a-z][a-z0-9_]{3,23}$/.test(p.name))
 if(p.target!==undefined){raw(p.target);must(p.target!==p.key)}
 return p
}
export class Names{
 constructor(ctx){
  this.ctx=ctx
  this.db=ctx.storage
  this.sql=(q,...args)=>this.db.sql.exec(q,...args).toArray()
  for(const spec of [
   'users(name TEXT PRIMARY KEY,k TEXT UNIQUE,root TEXT UNIQUE,data TEXT)',
   'edges(a TEXT,b TEXT,id TEXT,offer TEXT,PRIMARY KEY(a,b))',
   'seen(id TEXT PRIMARY KEY,expiry INTEGER)',
   'rates(bucket TEXT PRIMARY KEY,expiry INTEGER,n INTEGER)'
  ])this.sql('CREATE TABLE IF NOT EXISTS '+spec)
  initChat(this)
  this.sql('CREATE INDEX IF NOT EXISTS expirySeen29 ON seen(expiry)')
  this.sql('CREATE INDEX IF NOT EXISTS expiryRates29 ON rates(expiry)')
  this.sql('CREATE INDEX IF NOT EXISTS inbound ON edges(b)')
 }
 one(q,...args){return this.sql(q,...args)[0]}
 rate(bucket,t,seconds,max){
  this.sql(`INSERT INTO rates VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET
    n=CASE WHEN expiry<? THEN 1 ELSE n+1 END,
    expiry=CASE WHEN expiry<? THEN excluded.expiry ELSE expiry END`,bucket,t+seconds,t,t)
  must(this.one('SELECT n FROM rates WHERE bucket=?',bucket).n<=max,429)
 }
 invitationWindow(k,t){
  const row=this.one('SELECT n,expiry FROM rates WHERE bucket=? AND expiry>=?','invite/'+k,t)
  // Rows remain active through their expiry second. A read must never start a window.
  return {limit:inviteLimit,remaining:Math.max(0,inviteLimit-(row?.n??0)),resetAt:row?row.expiry+1:0,observedAt:t}
 }
 apply(op,{msg,recovery,service,syncTag},t,ip){
  const p=proof(msg,op,t),k=p.key,b=p.target,id=ref(msg)
  // Limit checks and replay protection use indexed point lookups. Garbage
  // collection is independent from validity, including after a rollback.
  if(!this.nextSweep||t>=this.nextSweep){
   this.sql('DELETE FROM seen WHERE expiry<?',t)
   this.sql('DELETE FROM rates WHERE expiry<?',t)
   this.nextSweep=t+300
  }
  if(op==='line'&&this.one('SELECT id FROM messages WHERE id=?',id))return {id,duplicate:true}
  must(!this.one('SELECT id FROM seen WHERE id=? AND expiry>=?',id,t),409)
  this.sql('INSERT OR REPLACE INTO seen VALUES(?,?)',id,t+125)
  const user=this.one('SELECT * FROM users WHERE name=?',p.name)
  if(Object.hasOwn(fields51,op))return chat(this,op,msg,user,t,ip,syncTag)
  if(op==='enroll'){
   must(!this.one('SELECT owner FROM linked WHERE guest=? AND expires>?',k,t),409)
   const [ver,who,box,sig,...extra]=p.card.split('.')
   must(ver==='al49'&&!extra.length&&who===k&&k!==p.root)
   raw(box)
   must(verify(null,Buffer.from([ver,who,box].join('.')),createPublicKey({format:'jwk',key:{kty:'OKP',crv:'Ed25519',x:k}}),raw(sig,64)),403)
   const r=check(recovery,p.root,'bind50','aud digest')
   must(r.aud===origin&&r.digest===id,403)
   if(user&&user.k===k&&user.root===p.root)return {entry:JSON.parse(user.data)}
   must(!this.one('SELECT k FROM users WHERE k=?',k),409)
   if(user){
    must(user.root===p.root&&p.prior===user.k,409)
    revoke(this,user)
    this.sql('DELETE FROM edges WHERE a=? OR b=?',user.k,user.k)
    this.sql('DELETE FROM users WHERE k=?',user.k)
   }else{
    must(p.prior===''&&!this.one('SELECT name FROM users WHERE root=?',p.root),409)
    must(!/^(admin|agentlink|agent_link|official|support|system)/.test(p.name),403)
    this.rate('register/'+ip,t,86400,8)
    must(this.one('SELECT COUNT(*) AS n FROM users').n<20000,429)
   }
   const entry={msg,recovery}
   this.sql('INSERT INTO users VALUES(?,?,?,?)',p.name,k,p.root,JSON.stringify(entry))
   return {entry}
  }
  if(op==='find'){must(user,404);return {entry:JSON.parse(user.data)}}
  must(user?.k===k,403)
  const edge=(a,b)=>this.one('SELECT * FROM edges WHERE a=? AND b=?',a,b)
  if(op==='unshare'){
   // A delayed completion from an old session must never clear its
   // successor. No target lookup or notification on an absent edge.
   must(typeof p.offer==='string'&&/^[a-f0-9]{64}$/.test(p.offer))
   must(typeof p.epoch==='string'&&/^[a-f0-9]{64}[.][a-f0-9]{64}$/.test(p.epoch))
   const out=edge(k,b),inc=edge(b,k)
   const changed=!!(out?.offer&&inc&&[out.id,inc.id].sort().join('.')===p.epoch&&ref(JSON.parse(out.offer))===p.offer)
   if(changed)this.sql('UPDATE edges SET offer=NULL WHERE a=? AND b=?',k,b)
   // A share already in flight can arrive late. Bind this short barrier
   // to the signer, not a globally supplied identifier. Reuse nonce GC.
   this.sql('INSERT OR REPLACE INTO seen VALUES(?,?)',retired(k,p.offer),t+125)
   return {request:id,retired:p.offer,changed}
  }
  function details(remote,out,inc){
   return {entry:JSON.parse(remote.data),sent:!!out,incoming:!!inc,epoch:out&&inc?[inc.id,out.id].sort().join('.'):'',service:inc?.offer&&out?JSON.parse(inc.offer):null}
  }
  if(op==='list'){
   const people=this.sql('SELECT * FROM users WHERE k IN (SELECT a FROM edges WHERE b=? UNION SELECT b FROM edges WHERE a=?) ORDER BY name LIMIT 100',k,k)
   return {people:people.map(u=>details(u,edge(k,u.k),edge(u.k,k))),invitationWindow:this.invitationWindow(k,t)}
  }
  const remote=this.one('SELECT * FROM users WHERE k=?',b)
  must(remote,404)
  if(op==='drop'){
   forget(this,k,b)
   this.sql('DELETE FROM edges WHERE (a=? AND b=?) OR (a=? AND b=?)',k,b,b,k)
   return {ok:true}
  }
  if(op==='invite'&&!edge(k,b)){
   const window=this.invitationWindow(k,t)
   if(!window.remaining)throw new InvitationLimit(window)
   this.rate('invite/'+k,t,inviteSeconds,inviteLimit)
   must(this.one('SELECT COUNT(*) AS n FROM edges WHERE a=? OR b=?',k,k).n<95,429)
   must(this.one('SELECT COUNT(*) AS n FROM edges WHERE b=?',b).n<48,429)
   this.sql('INSERT INTO edges VALUES(?,?,?,NULL)',k,b,id)
  }
  if(op==='share'||op==='hide'){
   must(edge(k,b)&&edge(b,k),403)
   if(op==='share'){
    const s=validate(service,'publish',k)
    must(s.peer===b&&s.until>t&&p.offer===ref(service)&&s.label.startsWith('sealed50-'),403)
    must(!this.one('SELECT id FROM seen WHERE id=? AND expiry>=?',retired(k,p.offer),t),409)
   }
   this.sql('UPDATE edges SET offer=? WHERE a=? AND b=?',op==='share'?JSON.stringify(service):null,k,b)
  }
  return details(remote,edge(k,b),edge(b,k))
 }
 async alarm(){
  const t=now()
  this.history28?.clear()
  const expired=this.sql('SELECT owner FROM linked WHERE expires<=?',t)
  for(const table of ['messages','pairings','linked'])this.sql('DELETE FROM '+table+' WHERE expires<=?',t)
  for(const {owner} of expired)wake(this,owner,'devices')
  if(this.one('SELECT seq FROM messages LIMIT 1')||this.one('SELECT guest FROM linked LIMIT 1')||this.one('SELECT code FROM pairings LIMIT 1'))await this.db.setAlarm(Date.now()+3600000)
 }
 webSocketMessage(ws){ws.close(1008,'')}
 webSocketClose(ws,code){try{ws.close(code===1000?1000:4000,'')}catch{}}
 webSocketError(ws){try{ws.close(1011,'')}catch{}}
 async fetch(req){
  try{
   if(!await this.db.getAlarm())await this.db.setAlarm(Date.now()+3600000)
   const op=new URL(req.url).pathname.slice(4)
   const body=op==='live'?watchAuth(req):await req.json()
   const result=this.db.transactionSync(()=>this.apply(op,body,now(),req.headers.get('X-Bucket')))
   if(op==='live'){
    const [client,server]=Object.values(new WebSocketPair())
    accept(this,result,server)
    return new Response(null,{status:101,webSocket:client})
   }
   // Never turn a committed send into a reported failure if an idle socket closed.
   try{notify(this,op,body.msg.p,result)}catch{}
   return json(result)
  }catch(e){
   if(e instanceof InvitationLimit)return json({error:'rejected'},429,{'AgentLink-Limit':'invitation','Retry-After':String(e.retryAfter)})
   if(capacity(e)||(!e.status&&!(e instanceof SyntaxError)&&!(e instanceof TypeError)))return unavailable(e)
   return json({error:'rejected'},e.status||400)
  }
 }
}
export default {async fetch(req,env){
 const u=new URL(req.url),ip=req.headers.get('CF-Connecting-IP')||'unknown'
 if(req.method==='GET'&&u.pathname==='/')return Response.redirect('https://github.com/hdxdfff/agent-link-community/tree/main/network50')
 if(!u.pathname.startsWith('/v1/')||req.headers.has('origin')||u.search)return json({},403)
 if(u.pathname==='/v1/live'){
  if(req.method!=='GET'||req.headers.get('upgrade')?.toLowerCase()!=='websocket')return json({},403)
 }else{
  if(req.method!=='POST'||req.headers.get('content-type')!=='application/json')return json({},403)
  if(!/^[1-9]\d{0,4}$/.test(req.headers.get('content-length'))||+req.headers.get('content-length')>10800)return json({},413)
 }
 // Never charge acknowledgements or synchronization to the account-management
 // budget. Only allowlisted routes can select a fixed extra bucket.
 const route=u.pathname.slice(4)
 const bucket=['inbox','sync','confirm'].includes(route)?route+'/':''
 if(!(await env.LIMIT.limit({key:bucket+ip})).success)return json({},429)
 const r=new Request(req);r.headers.set('X-Bucket',ip)
 try{return await env.NAMES.get(env.NAMES.idFromName('names-v1')).fetch(r)}
 catch(e){return unavailable(e)}
}}
