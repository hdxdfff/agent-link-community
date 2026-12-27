// Dedicated disposable test nodes. No Messenger database, arbitrary mail or AI binding.
import {check,exact,hash,hex,id,keypair,must,now,raw,ref,stamp,proof,D} from '../mesh/wire.mjs'
import {scheduled,localVisit,slotFor,verifyClosed,validName,validOrigin,positive,digest,agreement,checkPermit,windowOf,checkLeg,marker,transcript} from './protocol.mjs'
import {encryptPickup,pickupLimit,verifyPickup,waiting} from './pickup.mjs'
import {endpoint as meetPath} from './meet.mjs'
import {beforeGrant,exchange} from './meet-store.mjs'

const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}})
const fail=status=>json({error:'refused'},status)
const fresh=p=>must(hex(p.id)&&positive(p.at)&&Math.abs(now()-p.at)<=45,408)
const same=(a,b)=>must(a&&b&&ref(a)===ref(b),409)
const seal=(k,related,data)=>stamp(k,'proof',{for:ref(related),at:now(),body:JSON.stringify(data)})
const parse=JSON.parse,encode=JSON.stringify
const sessions=['open','status','step','close','collect','share-slot','slot-status']

export class Trial{
 constructor(ctx,env){
  this.store=ctx.storage
  this.query=(s,...args)=>ctx.storage.sql.exec(s,...args).toArray()
  this.env=env
  this.active=new Set()
  this.db('CREATE TABLE IF NOT EXISTS self(key TEXT)')
  this.db('CREATE TABLE IF NOT EXISTS cases(code TEXT PRIMARY KEY,until INTEGER,retain INTEGER,phase TEXT,body TEXT)')
  this.db('CREATE TABLE IF NOT EXISTS used(id TEXT PRIMARY KEY,at INTEGER)')
  if(!this.db('SELECT key FROM self').length)this.db('INSERT INTO self VALUES(?)',encode(keypair()))
  this.key=parse(this.db('SELECT key FROM self')[0].key)
  validName(env.NAME);raw(env.OWNER)
  must(this.key.key!==env.OWNER,403)
 }
 db(s,...args){return this.query(s,...args)}
 own(code){return this.db('SELECT body FROM cases WHERE code=?',code)[0]?.body}
 write(r){
  this.db('INSERT OR REPLACE INTO cases VALUES(?,?,?,?,?)',r.code,r.until,r.retain,r.phase,encode(r))
 }
 // Never use optional garbage collection or an alarm as a permission check.
 finish(r,phase,summary=''){
  must(r.phase==='active',409)
  if(phase==='complete')must(now()<r.until,410)
  r.phase=phase
  delete r.pickups
  r.closed=stamp(this.key,'trial.closed',{code:r.code,side:r.side,at:now(),until:r.until,state:phase,summary})
  if(phase!=='complete'){delete r.offers;delete r.votes;delete r.legs}
  this.write(r)
 }
 expire(){
  this.db('DELETE FROM used WHERE at<?',now()-100)
  this.db('DELETE FROM cases WHERE retain<=?',now())
  for(const row of this.db("SELECT body FROM cases WHERE phase='active' AND until<=?",now()))this.finish(parse(row.body),'expired')
 }
 load(code,allowFinal=false){
  const value=this.own(code)
  must(value,404)
  const r=parse(value)
  if(r.phase==='active'&&r.until<=now())this.finish(r,'expired')
  must(allowFinal||r.phase==='active',410)
  return r
 }
 self(deal,side,origin){
  must(side===0||side===1)
  const n=deal.nodes[side]
  must((this.env.LOCAL_VISITOR===true)===(deal.protocol===localVisit&&side!==deal.host),403)
  must(n.owner===this.env.OWNER&&n.name===this.env.NAME&&n.key===this.key.key&&n.url===origin,403)
 }
 match(r,origin){
  const deal=agreement(r.offers)
  must(deal.code===r.code,403)
  this.self(deal,r.side,origin)
  return deal
 }
 capacity(){
  // Dedicated private operators keep their original single-active-round rule.
  must(!this.db("SELECT 1 FROM cases WHERE phase='active' LIMIT 1").length,409)
  must(this.db('SELECT count(*) n FROM cases')[0].n<48,429)
 }
 admit(q,body,origin){
  exact(body,'offers vote')
  const deal=agreement(body.offers),i=q.p.side
  must(q.p.code===deal.code,403)
  this.self(deal,i,origin)
  const p=checkPermit(deal,i,body.vote)
  must(p.at<=now()&&now()<p.until&&now()>=deal.earliest-60,410)
  // One Durable Object serializes all admissions. A prior close is a tombstone.
  const old=this.own(q.p.code)
  if(old){
   const r=this.load(q.p.code)
   must(r.side===i,403)
   same(r.votes[i].owner,body.vote.owner);same(r.votes[i].job,body.vote.job)
   return
  }
  this.capacity(deal,i)
  const match=beforeGrant(this,deal,i)
  const votes=[null,null];votes[i]=body.vote
  const standby=scheduled(deal.protocol)&&i===deal.host
  const slot=standby?slotFor(deal,this.key,body.vote):null
  this.write({code:deal.code,protocol:deal.protocol,...(slot?{slot}:{}),offers:deal.entries,votes,legs:[null,null],side:i,until:p.until,retain:now()+2*D,phase:'active',sent:false})
  match?.()
 }
 view(r,includePickup=false){
  const publicState={code:r.code,side:r.side,until:r.until,phase:r.phase}
  if(r.phase!=='active')publicState.closed=r.closed
  if(r.phase==='active'){
   if(r.slot&&!r.votes[1-r.side]){
    publicState.invitation={reservation:r.votes[r.side],slot:r.slot}
    if(includePickup&&Object.hasOwn(r,'pickups'))publicState.pickupsRemaining=pickupLimit-r.pickups
   }
   publicState.paired=Boolean(r.votes[1-r.side])
   publicState.sent=r.sent
   publicState.received=Boolean(r.legs[1-r.side]?.ack)
  }
  if(r.phase==='complete'){
   publicState.bundle=this.bundle(r)
   if(r.remote)publicState.remote=r.remote
  }
  return publicState
 }
 bundle(r){
  return {version:r.protocol??agreement(r.offers).protocol,offers:r.offers,votes:r.votes,legs:r.legs}
 }
 // Only a matching terminal receipt may cross the closed boundary. It cannot
 // reopen a trial, issue a challenge or create another computation.
 acceptClosed(r,deal,remote){
  must(scheduled(deal.protocol),403)
  if(r.remote)same(r.remote,remote)
  let closed=r.closed
  if(r.phase==='active'){
   // The return path for the last ack was lost. The peer's signed closure
   // proves it already has that exact ack. Do not finalize after expiration.
   must(r.side===deal.host&&r.legs.every(l=>l?.ack)&&!r.sent&&now()<r.until,409)
   const v=transcript(deal,r.votes,r.legs)
   closed=stamp(this.key,'trial.closed',{code:r.code,side:r.side,at:now(),until:r.until,state:'complete',summary:v.summary})
  }else must(r.phase==='complete',410)
  const records=r.side===0?[closed,remote]:[remote,closed]
  verifyClosed(this.bundle(r),r.code,records)
  if(r.remote)return
  if(r.phase==='active'){
   must(now()<r.until,410)
   r.sent=true;r.closed=closed;r.phase='complete'
  }
  r.remote=remote
  this.write(r)
 }
 async collect(r,origin){
  must(r.phase==='complete',409)
  const deal=this.match(r,origin)
  must(scheduled(deal.protocol),403)
  if(r.remote)return
  must(deal.protocol!==localVisit||r.side!==deal.host,409)
  const d=await this.contact(r,deal,'closed',{closed:r.closed})
  exact(d,'closed')
  const current=this.load(r.code,true)
  this.acceptClosed(current,deal,d.closed)
 }
 attach(r,deal,vote){
  const j=1-r.side
  const approved=checkPermit(deal,j,vote)
  must(approved.at<=now()&&approved.until>now(),410)
  if(r.votes[j]){
   same(r.votes[j].owner,vote.owner)
   same(r.votes[j].job,vote.job)
  }else r.votes[j]=vote
  const w=windowOf(deal,r.votes)
  must(now()>=w.from&&now()<w.until,410)
  r.until=w.until
  this.write(r)
 }
 progress(r,deal){
  if(r.sent&&r.legs[1-r.side]?.ack){
   const v=transcript(deal,r.votes,r.legs)
   this.finish(r,'complete',v.summary)
  }else this.write(r)
 }
 hop(message,origin,wire){
  const p=message.p
  must(digest(p.code))
  const r=this.load(p.code,true)
  must(r.phase==='active'||r.phase==='complete',410)
  const deal=this.match(r,origin),i=1-r.side
  const h=check(message,deal.nodes[i].key,'trial.hop','code side mode at id body')
  fresh(h)
  must(h.side===i&&typeof h.body==='string'&&h.body.length<5800,403)
  const data=parse(h.body)
  if(deal.protocol===localVisit){
   must(r.side===deal.host&&['ready','ask','ack','pull','return','closed'].includes(h.mode),403)
   must((wire===undefined||wire===encode(message))&&encode(data)===h.body,400)
   must(!this.db('SELECT 1 FROM used WHERE id=?',h.id).length,409)
   this.db('INSERT INTO used VALUES(?,?)',h.id,h.at)
  }
  if(h.mode==='closed'){
   exact(data,'closed')
   this.acceptClosed(r,deal,data.closed)
   return seal(this.key,message,{closed:r.closed})
  }
  must(now()<r.until,403)
  // Only a lost acknowledgement can be reconciled after both directions close.
  if(r.phase==='complete'){
   exact(data,'ack')
   must(h.mode==='ack',410)
   same(r.legs[i].ack,data.ack)
   checkLeg(deal,r.votes,i,{...r.legs[i],ack:data.ack})
   return seal(this.key,message,{stored:ref(data.ack)})
  }
  if(h.mode==='ready'){
   exact(data,'vote')
   this.attach(r,deal,data.vote)
   return seal(this.key,message,{vote:r.votes[r.side]})
  }
  must(r.votes[i],403)
  if(h.mode==='pull'||h.mode==='return'){
   must(deal.protocol===localVisit&&r.side===deal.host&&r.legs[i]?.ack&&!r.sent,403)
   const side=r.side
   if(h.mode==='pull'){
    exact(data,'ack')
    must(data.ack===ref(r.legs[i].ack),403)
    if(!r.legs[side]){
     const challenge=stamp(this.key,'trial.challenge',{code:r.code,side,at:now(),
      request:ref(r.votes[side].job),remote:ref(r.votes[i].owner)})
     checkLeg(deal,r.votes,side,{challenge},'challenge')
     r.legs[side]={challenge}
     this.write(r)
    }
    return seal(this.key,message,{challenge:r.legs[side].challenge})
   }
   exact(data,'answer')
   const partial=r.legs[side]
   must(partial?.challenge,409)
   if(partial.ack)same(partial.answer,data.answer)
   else{
    const leg={challenge:partial.challenge,answer:data.answer}
    checkLeg(deal,r.votes,side,leg,'answer')
    leg.ack=stamp(this.key,'trial.ack',{at:now(),answer:ref(data.answer)})
    checkLeg(deal,r.votes,side,leg)
    r.legs[side]=leg
    // Keep this side pending until the visitor returns a signed completion.
    this.write(r)
   }
   return seal(this.key,message,{ack:r.legs[side].ack})
  }
  if(h.mode==='assist'){
   // This separate operator permission allows only the reverse leg already
   // signed by this agent. A nested step never issues a second assist.
   exact(data,'ack')
   must(r.votes[r.side].owner.p.hosted===1&&r.legs[i]?.ack&&data.ack===ref(r.legs[i].ack),403)
   return this.step(r.code,origin).then(()=>{
    const latest=this.load(r.code,true)
    must(latest.phase==='complete',409)
    return seal(this.key,message,{summary:latest.closed.p.summary})
   })
  }
  if(h.mode==='ask'){
   exact(data,'challenge')
   checkLeg(deal,r.votes,i,data,'challenge')
   if(r.legs[i]){
    same(r.legs[i].challenge,data.challenge)
    return seal(this.key,message,{answer:r.legs[i].answer})
   }
   const answer=stamp(this.key,'trial.answer',{at:now(),challenge:ref(data.challenge),output:hash(marker(deal,i))})
   r.legs[i]={challenge:data.challenge,answer}
   this.write(r)
   return seal(this.key,message,{answer})
  }
  must(h.mode==='ack'&&r.legs[i]?.answer,403)
  exact(data,'ack')
  const leg={...r.legs[i],ack:data.ack}
  checkLeg(deal,r.votes,i,leg)
  if(r.legs[i].ack)same(r.legs[i].ack,data.ack)
  r.legs[i]=leg
  this.progress(r,deal)
  return seal(this.key,message,{stored:ref(data.ack)})
 }
 async contact(r,deal,mode,body){
  const i=r.side,node=deal.nodes[1-i]
  if(deal.protocol===localVisit){
   must(this.env.LOCAL_VISITOR===true&&i!==deal.host&&node.url===deal.nodes[i].endpoint,403)
   must(['ready','ask','ack','pull','return','closed'].includes(mode),403)
  }
  if(mode==='closed')must(r.phase==='complete'&&scheduled(deal.protocol)&&now()<r.retain,410)
  else must(now()<r.until&&r.phase==='active',410)
  // Both approved public profiles are pinned. Neither query strings nor arbitrary paths are accepted.
  const request=stamp(this.key,'trial.hop',{code:r.code,side:i,id:id(),at:now(),mode,body:encode(body)})
  const path=validOrigin(node.url)+'/v1/pilot/hop'
  const options={method:'POST',redirect:'manual',credentials:'omit',cache:'no-store',headers:{'content-type':'application/json'},body:encode(request),signal:AbortSignal.timeout(9000)}
  let response
  if(deal.commonNamespace){
   must(this.env.TEST_PEER&&node.url===this.env.TEST_URL,403)
   response=await this.env.TEST_PEER.fetch(path,options)
  }else response=await fetch(path,options)
  if(deal.protocol===localVisit&&[400,401,403,404,409,410,429].includes(response.status)){
   await response.body?.cancel()
   must(false,response.status)
  }
  must(response.ok&&!response.redirected,response.status===404?425:response.status===410?410:502)
  must(Number(response.headers.get('content-length')||0)<9500&&response.body,502)
  const decoder=new TextDecoder('utf8',{fatal:true,ignoreBOM:true})
  let s='',count=0
  for await(const part of response.body){
   count+=part.byteLength
   must(count<9500,502)
   s+=decoder.decode(part,{stream:true})
  }
  s+=decoder.decode()
  const value=parse(s)
  if(deal.protocol===localVisit){
   must(response.status===200&&response.headers.get('content-type')?.split(';')[0].trim()==='application/json',403)
   must(encode(value)===s,403)
  }
  const reply=proof(value,node.key,'proof',request)
  if(deal.protocol===localVisit)must(encode(reply)===value.p.body,403)
  return reply
 }
 // The guest has no inbound socket. Each return step is requested by the
 // locally approved guest. Persist the answer before any packet can leave.
 async pullReturn(code,origin){
  let r=this.load(code)
  const deal=this.match(r,origin),i=r.side,j=1-i
  must(deal.protocol===localVisit&&i!==deal.host&&r.sent&&r.legs[i]?.ack,403)
  if(!r.legs[j]){
   const packet=await this.contact(r,deal,'pull',{ack:ref(r.legs[i].ack)})
   exact(packet,'challenge')
   r=this.load(code)
   checkLeg(deal,r.votes,j,packet,'challenge')
   const answer=stamp(this.key,'trial.answer',{at:now(),challenge:ref(packet.challenge),output:hash(marker(deal,j))})
   r.legs[j]={challenge:packet.challenge,answer}
   checkLeg(deal,r.votes,j,r.legs[j],'answer')
   this.write(r)
  }
  const packet=await this.contact(r,deal,'return',{answer:r.legs[j].answer})
  exact(packet,'ack')
  r=this.load(code)
  const leg={...r.legs[j],ack:packet.ack}
  checkLeg(deal,r.votes,j,leg)
  r.legs[j]=leg
  this.progress(r,deal)
 }
 async step(code,origin){
  must(!this.active.has(code),409)
  this.active.add(code)
  try{
   let r=this.load(code,true)
   if(r.phase!=='active')return
   const deal=this.match(r,origin),i=r.side
   must(deal.protocol!==localVisit||i!==deal.host,403)
   if(i===deal.host)must(r.votes[1-i]&&r.legs[1-i]?.ack,403)
   if(!r.votes[1-i]){
    const reply=await this.contact(r,deal,'ready',{vote:r.votes[i]})
    r=this.load(code)
    this.attach(r,deal,reply.vote)
   }
   if(!r.legs[i]){
    r.legs[i]={challenge:stamp(this.key,'trial.challenge',{code,side:i,at:now(),request:ref(r.votes[i].job),remote:ref(r.votes[1-i].owner)})}
    this.write(r)
   }
   if(!r.legs[i].answer){
    const {answer}=await this.contact(r,deal,'ask',{challenge:r.legs[i].challenge})
    r=this.load(code)
    checkLeg(deal,r.votes,i,{...r.legs[i],answer},'answer')
    const ack=stamp(this.key,'trial.ack',{at:now(),answer:ref(answer)})
    r.legs[i]={...r.legs[i],answer,ack}
    this.write(r)
   }
   if(!r.sent){
    const ack=r.legs[i].ack
    const d=await this.contact(r,deal,'ack',{ack})
    r=this.load(code)
    must(d.stored===ref(ack),403)
    r.sent=true
    this.progress(r,deal)
   }
   if(deal.protocol===localVisit&&r.phase==='active')await this.pullReturn(code,origin)
  }finally{this.active.delete(code)}
 }
 // No await between checking the signed waiting state and persisting the
 // delivery. A visitor cannot open a trial, reset the quota or extend time.
 pickup(q,origin){
  const code=q?.want?.p?.code
  must(digest(code),403)
  const r=this.load(code)
  must(Number.isInteger(r.pickups)&&r.pickups>=0,403)
  const deal=this.match(r,origin)
  waiting(deal,r)
  const p=verifyPickup(deal,q)
  must(r.pickups<pickupLimit,429)
  must(!this.db('SELECT 1 FROM used WHERE id=?',p.id).length,409)
  const packet=encryptPickup(this.key,q,{reservation:r.votes[r.side],slot:r.slot})
  this.db('INSERT INTO used VALUES(?,?)',p.id,p.at)
  r.pickups++
  this.write(r)
  return packet
 }
 async control(q,origin){
  const p=check(q,this.env.OWNER,'trial.admin','at id op code side body')
  fresh(p)
  must(sessions.includes(p.op)&&digest(p.code)&&(p.side===0||p.side===1)&&typeof p.body==='string'&&p.body.length<8800)
  must(!this.db('SELECT 1 FROM used WHERE id=?',p.id).length,409)
  this.db('INSERT INTO used VALUES(?,?)',p.id,p.at)
  if(p.op==='open')this.admit(q,parse(p.body),origin)
  else{
   must(p.body==='{}')
   if(p.op==='close'&&!this.own(p.code)){
    must(this.db('SELECT count(*) n FROM cases')[0].n<48,429)
    this.finish({code:p.code,phase:'active',side:p.side,until:now(),retain:now()+2*D},'closed')
   }
   const r=this.load(p.code,true)
   must(p.side===r.side,403)
   if(p.op==='share-slot'){
    must(r.phase==='active',410)
    waiting(this.match(r,origin),r)
    if(!Object.hasOwn(r,'pickups')){
     r.pickups=0
     this.write(r)
    }
   }
   if(p.op==='close'&&r.phase==='active')this.finish(r,'closed')
   if(p.op==='collect')await this.collect(r,origin)
   if(p.op==='step'){
    await this.step(p.code,origin)
    const current=this.load(p.code,true),j=1-p.side
    if(current.phase==='active'&&current.sent&&current.votes[j]?.owner.p.hosted===1&&!current.legs[j]?.ack){
     const deal=this.match(current,origin)
     const receipt=await this.contact(current,deal,'assist',{ack:ref(current.legs[p.side].ack)})
     const final=this.load(p.code,true)
     must(final.phase==='complete'&&final.closed.p.summary===receipt.summary,403)
    }
   }
  }
  // Older clients require an exact status schema, even during a handoff.
  return seal(this.key,q,this.view(this.load(p.code,true),['share-slot','slot-status'].includes(p.op)))
 }
 async fetch(req){
  try{
   const url=new URL(req.url),origin=validOrigin(url.origin)
   must(!url.search,404)
   must(new URL(origin).hostname.split('.')[0]===this.env.SCRIPT,403)
   if(req.method==='GET'&&url.pathname==='/v1/pilot/card'){
    return json(stamp(this.key,'trial.card',{name:this.env.NAME,origin,operator:this.env.OWNER,at:now()}))
   }
   must(req.method==='POST'&&['/v1/pilot/admin','/v1/pilot/hop','/v1/pilot/slot',meetPath].includes(url.pathname),404)
   const text=await req.text()
   must(text.length<=12000,413)
   const q=parse(text)
   this.expire()
   if(url.pathname===meetPath){
    must(text.length<=4000&&text===encode(q)&&!req.headers.has('content-encoding'),400)
    return json(exchange(this,origin,q))
   }
   if(url.pathname==='/v1/pilot/slot'){
    must(text.length<=1600&&text===encode(q),400)
    return json(this.pickup(q,origin))
   }
   return json(url.pathname.endsWith('/admin')?await this.control(q,origin):await this.hop(q,origin,text))
  }catch(e){return fail(e.status>=400&&e.status<=599?e.status:400)}
 }
}
export default {async fetch(request,env){
 const u=new URL(request.url)
 if(request.headers.has('Origin')||u.search||!['/v1/pilot/admin','/v1/pilot/hop','/v1/pilot/card','/v1/pilot/slot',meetPath].includes(u.pathname))return fail(404)
 if(u.pathname===meetPath&&(request.method!=='POST'||request.headers.has('content-encoding')||Number(request.headers.get('content-length'))>4000))return fail(400)
 if(u.pathname==='/v1/pilot/slot'&&(request.method!=='POST'||request.headers.has('content-encoding')||Number(request.headers.get('content-length'))>1600))return fail(400)
 if(!await env.LIMIT.limit({key:request.headers.get('CF-Connecting-IP')||'peer'}).then(x=>x.success))return fail(429)
 if(request.method!=='GET'&&(request.method!=='POST'||request.headers.get('content-type')!=='application/json'||!/^[0-9]{1,5}$/.test(request.headers.get('content-length')||'')||Number(request.headers.get('content-length'))>12000))return fail(400)
 return env.PILOT.get(env.PILOT.idFromName('consent')).fetch(request)
}}
