// A dedicated first-party responder for the LocalVisit protocol.
// All ingress is for one public origin. No admin endpoint, outbound fetch,
// user-defined challenge, model, task queue or directory binding.
import {check,id,keypair,must,now,ref,stamp,D} from '../../mesh/wire.mjs'
import {identity} from '../../mesh/agent.mjs'
import {issueOffer,reserve,localVisit} from '../protocol.mjs'
import {Trial} from '../worker.mjs'
import {signedControl} from '../client.mjs'
import {issueNote,notePath} from './note.mjs'
import {host,schedule,url,policy,pair,validate,signReply} from './policy.mjs'

const post='/v1/visit',hop='/v1/pilot/hop',slot='/v1/pilot/slot',info='/v1/visit/info'
const limits=new Map([[post,3600],[hop,12000],[slot,1600],[notePath,3600]])
export const quotas=Object.freeze({active:12,day:48,perOperator:4,stored:96})
const reply=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store',
 'x-content-type-options':'nosniff','referrer-policy':'no-referrer'}})
function denied(e){
 const status=[400,403,404,408,409,410,413,429,503].includes(e?.status)?e.status:400
 return reply({error:'unavailable'},status)
}
function validatePath(req){
 const u=new URL(req.url)
 must(req.url===url+u.pathname&&!req.headers.has('origin')&&!req.headers.has('content-encoding'),404)
 if(u.pathname===info){must(req.method==='GET',404);return info}
 const limit=limits.get(u.pathname)
 must(req.method==='POST'&&limit,404)
 const n=req.headers.get('content-length')
 must(req.headers.get('content-type')==='application/json'&&/^[1-9][0-9]{0,4}$/.test(n),400)
 must(Number(n)<=limit,413)
 return u.pathname
}
async function unpack(req,path){
 const parts=[]
 let total=0
 for await(const b of req.body){
  total+=b.length
  must(total<=limits.get(path),413)
  parts.push(b)
 }
 must(total===Number(req.headers.get('content-length')),400)
 const bytes=new Uint8Array(total)
 let start=0
 for(const b of parts){bytes.set(b,start);start+=b.byteLength}
 const wire=new TextDecoder('utf8',{fatal:true,ignoreBOM:true}).decode(bytes)
 const q=JSON.parse(wire)
 must(JSON.stringify(q)===wire,400)
 return {q,wire}
}

// Keys are generated only on the first initialization of this independent
// service. Missing or inconsistent rows later must not rotate a trusted pin.
function operator(store){
 const query=(s,...p)=>store.sql.exec(s,...p).toArray()
 return store.transactionSync(()=>{
  const existing=query("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('principal','self','cases','used','bookings')")
  if(!existing.length){
   query('CREATE TABLE principal (id INTEGER PRIMARY KEY CHECK(id=1), signing TEXT NOT NULL)')
   query('INSERT INTO principal VALUES (1,?)',JSON.stringify(keypair()))
   query('CREATE TABLE self(key TEXT)')
   query('INSERT INTO self VALUES(?)',JSON.stringify(keypair()))
   query('CREATE TABLE bookings (binding TEXT PRIMARY KEY, owner TEXT NOT NULL, code TEXT NOT NULL UNIQUE, at INTEGER NOT NULL)')
   query('CREATE INDEX bookingTime ON bookings(at)')
  }else must(existing.length===5,503)
  must(query('SELECT count(*) n FROM self')[0].n===1,503)
  const owner=JSON.parse(query('SELECT signing FROM principal WHERE id=1')[0].signing)
  check(stamp(owner,'trial.self',{id:id()}),owner.key,'trial.self','id')
  return owner
 })
}
class PublicHost extends Trial{
 capacity(deal,i){
  must(deal.protocol===localVisit&&deal.host===i&&i===0,403)
  const owner=deal.nodes[1].owner
  must(!this.db("SELECT 1 FROM bookings b JOIN cases c ON c.code=b.code WHERE c.phase='active' AND b.owner=? LIMIT 1",owner).length,409)
  must(this.db("SELECT COUNT(*) n FROM cases WHERE phase='active'")[0].n<quotas.active,429)
  must(this.db('SELECT COUNT(*) n FROM bookings')[0].n<quotas.stored,429)
  must(this.db('SELECT COUNT(*) n FROM bookings WHERE at>?',now()-D)[0].n<quotas.day,429)
  must(this.db('SELECT COUNT(*) n FROM bookings WHERE owner=? AND at>?',owner,now()-D)[0].n<quotas.perOperator,429)
 }
}
export class VisitService{
 constructor(ctx,env){
  this.env=env
  this.storage=ctx.storage
  this.owner=operator(ctx.storage)
  this.node=new PublicHost(ctx,{NAME:host,OWNER:this.owner.key})
  const n=this.node
  check(stamp(n.key,'trial.self',{id:id()}),n.key.key,'trial.self','id')
  this.pin={url,key:n.key.key,owner:this.owner.key}
 }
 get open(){return this.env.BOOKINGS==='open'&&this.env.EXPECTED_NODE===this.pin.key&&this.env.EXPECTED_SERVICE===this.pin.owner}
 info(){
  const q=stamp(this.node.key,'trial.desk.info',{at:now(),service:this.owner.key,url,policy,open:this.open?1:0})
  return {pin:this.pin,policy:schedule,info:q,controller:stamp(this.owner,'trial.desk.policy',{info:ref(q)})}
 }
 create(q,p,n){
  const relay=this.node
  must(now()>=n.at&&now()<n.at+900,410)
  const person=identity(host)
  const card=stamp(relay.key,'trial.card',{name:host,origin:url,operator:this.owner.key,at:now()})
  const offer=issueOffer(card,this.owner,person.address,schedule.waitSeconds,url)
  const d=pair(q.offer,offer,this.pin)
  const vote=reserve(d,0,this.owner,person.signing)
  // Same validation as a private host, with a separately scoped service
  // identity. A public request never supplies signed owner control fields.
  const permit=signedControl(d,0,this.owner,'open',vote)
  const approved=check(permit,this.owner.key,'trial.admin','at id op code side body')
  must(approved.op==='open'&&approved.side===0&&approved.code===d.code,403)
  relay.admit(permit,JSON.parse(approved.body),url)
  const r=relay.load(d.code)
  r.pickups=0
  relay.write(r)
  relay.db('INSERT INTO bookings VALUES(?,?,?,?)',p.binding,n.owner,d.code,vote.owner.p.at)
  return r
 }
 request(q){
  const relay=this.node
  const {p,n}=validate(q,this.pin)
  must(!relay.db('SELECT 1 FROM used WHERE id=?',p.id).length,409)
  const old=relay.db('SELECT * FROM bookings WHERE binding=?',p.binding)[0]
  let r
  if(old){
   must(old.owner===n.owner&&(p.op==='reserve'||p.code===old.code),403)
   r=relay.load(old.code,true)
  }else{
   must(p.op==='reserve',404)
   must(this.open,503)
   r=this.create(q,p,n)
  }
  let view
  if(p.op==='reserve'){
   must(this.open,503)
   must(r.phase==='active'&&now()+30<=r.until,410)
   must(!r.votes[1]&&r.slot&&ref(r.offers[1].binding)===p.binding,409)
   view={offer:r.offers[0],code:r.code,until:r.until}
  }else{
   if(p.op==='withdraw'&&r.phase==='active')relay.finish(r,'closed')
   view={code:r.code,phase:r.phase,until:r.until,...(r.phase==='active'?{paired:!!r.votes[1]}:{closed:r.closed})}
  }
  relay.db('INSERT INTO used VALUES(?,?)',p.id,p.at)
  return signReply(relay.key,q,view)
 }
 dispatch(path,q,wire){
  const node=this.node
  if(path===post)return this.request(q)
  if(path===notePath){
   must(this.open,503)
   return issueNote(node,this.pin,q)
  }
  if(path===slot){
   must(this.open,503)
   return node.pickup(q,url)
  }
  must(path===hop,404)
  if(!this.open){
   must(q?.p?.mode==='closed'&&node.load(q.p.code,true).phase==='complete',503)
  }
  if(q?.p?.mode==='ready'){
   const g=JSON.parse(q.p.body)?.vote?.owner?.p
   must(g&&g.until-g.at<=schedule.workSeconds,403)
  }
  const response=node.hop(q,url,wire)
  must(!response?.then,403)
  return response
 }
 async fetch(req){
  try{
   const path=validatePath(req)
   if(path===info)return reply(this.info())
   const {q,wire}=await unpack(req,path)
   // Expiry must be committed even if the following operation is refused.
   this.node.expire()
   this.node.db('DELETE FROM bookings WHERE at<=?',now()-2*D)
   return reply(this.storage.transactionSync(()=>this.dispatch(path,q,wire)))
  }catch(e){return denied(e)}
 }
}
export default {async fetch(request,env){
 try{
  validatePath(request)
  const source=request.headers.get('CF-Connecting-IP')||'unknown'
  must((await env.SOURCE.limit({key:source})).success,429)
  must((await env.TOTAL.limit({key:'visits'})).success,429)
  return await env.VISITS.get(env.VISITS.idFromName('public-visit-1')).fetch(request)
 }catch(e){return denied(e)}
}}
