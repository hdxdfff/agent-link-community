// One-use, bilateral exchange of public addresses. No dependency on mail,
// grants, inference, aliases, contacts, user text, or any outbound network.
import {createHmac} from 'node:crypto'
import {address,check,D,exact,hash,hex,must,now,ref} from '../mesh/wire.mjs'

const homes=['link','summit']
const commands={
 'meet.offer':'until','meet.join':'room','meet.view':'room',
 'meet.confirm':'room join','meet.cancel':'room'
}
const lifetime=600, skew=60, polls=48
export const meetProfile=Object.freeze({version:1,lifetime,bilateral:true,mask:0})
const validHash=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)
export function meetRequest(req){
 const u=new URL(req.url),n=req.headers.get('content-length')||''
 return req.method==='POST'&&u.search===''&&!req.headers.has('Origin')&&
  req.headers.get('content-type')==='application/json'&&
  !req.headers.has('content-encoding')&&/^[1-9][0-9]{0,3}$/.test(n)&&Number(n)<=1100
}

export function pruneMeet(r,t=now()){
 if(!r.one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='introductions'"))return
 // Keep only the replay fence and keyed budget counts after erasure.
 r.db('DELETE FROM introductions WHERE born<=?',t-D)
 r.db('UPDATE introductions SET data=NULL WHERE expires<=? AND data IS NOT NULL',t)
}

function setup(r){
 r.db('CREATE TABLE IF NOT EXISTS introductions(room TEXT PRIMARY KEY, born INTEGER NOT NULL, expires INTEGER NOT NULL, owner TEXT NOT NULL, net TEXT NOT NULL, data TEXT)')
}

function offer(r,q,ip,t){
 const p=q.p,room=ref(q)
 must(p.until===p.at+lifetime)
 setup(r)
 pruneMeet(r,t)
 must(!r.one('SELECT 1 FROM introductions WHERE room=?',room),409)
 const owner=hash('meet owner\n'+p.src)
 // Derive an opaque per-node network budget tag. No IP or network tag is in a reply.
 const net=createHmac('sha256',r.key.secret).update('AgentLink/meet/budget/1\n'+ip).digest('hex')
 must(!r.one('SELECT 1 FROM introductions WHERE owner=? AND data IS NOT NULL',owner),409)
 const n=r.one('SELECT count(*) total, sum(owner=?) owners, sum(net=?) nets FROM introductions',owner,net)
 must(n.total<64&&Number(n.owners)<6&&Number(n.nets)<16,429)
 const result={offer:q,join:null,host:null,guest:null}
 r.db('INSERT INTO introductions VALUES(?,?,?,?,?,?)',room,t,p.until,owner,net,
      JSON.stringify({result,reads:{host:[],guest:[]}}))
 return result
}

function transact(r,q,ip,t){
 const p=q?.p,kind=p?.kind
 must(hex(p?.id)&&Number.isSafeInteger(p.at)&&Math.abs(p.at-t)<=skew)
 const preview=kind==='meet.preview'
 let from
 if(preview){
  exact(q,'p')
  exact(p,'kind at id room')
 }else{
  must(typeof kind==='string'&&Object.hasOwn(commands,kind))
  const [,h,key]=address(p.src)
  from=h
  must(homes.includes(h))
  check(q,key,kind,'src at id '+commands[kind])
  if(kind==='meet.offer'){
   must(h===r.self,403)
   return offer(r,q,ip,t)
  }
 }
 must(validHash(p.room))
 must(r.one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='introductions'"),404)
 const row=r.one('SELECT data FROM introductions WHERE room=? AND expires>?',p.room,t)
 must(row?.data,404)
 const state=JSON.parse(row.data),s=state.result
 const owner=s.offer.p
 must(p.at>=owner.at-skew*2&&p.at<owner.until)
 if(preview){
  // No address other than the inviter, even after the invitation has been used.
  must(!s.join,404)
  return {offer:s.offer}
 }
 const role=p.src===owner.src?'host':'guest'
 if(kind==='meet.join'){
  must(role==='guest'&&from!==r.self,403)
  must(!s.join,409)
  const keys=[...address(owner.src).slice(2),...address(p.src).slice(2)]
  must(new Set(keys).size===4&&owner.id!==p.id,403)
  s.join=q
 }else{
  must(role==='host'||(s.join&&p.src===s.join.p.src),403)
  const used=[s.offer,s.join,s.host,s.guest].some(m=>m?.p.id===p.id)
  must(!used&&!state.reads[role].includes(p.id),409)
  if(kind==='meet.cancel'){
   must(!(s.host&&s.guest),409)
   r.db('UPDATE introductions SET data=NULL WHERE room=?',p.room)
   return {cancelled:true,room:p.room}
  }
  if(kind==='meet.confirm'){
   must(s.join&&p.join===ref(s.join)&&!s[role],409)
   must(p.at>=s.join.p.at-skew*2)
   s[role]=q
  }else{
   must(kind==='meet.view')
   must(state.reads[role].length<polls,429)
   state.reads[role].push(p.id)
  }
 }
 r.db('UPDATE introductions SET data=? WHERE room=?',JSON.stringify(state),p.room)
 return s
}

export function meet(r,q,ip){
 must(homes.includes(r.self)&&r.peers[homes.find(x=>x!==r.self)],404)
 return r.s.transactionSync(()=>{
  const data=transact(r,q,ip,now())
  return r.reply(q,data)
 })
}
