// Runs in the private trial's own Durable Object. Never dials a supplied address.
import {must,now} from '../mesh/wire.mjs'
import {appointment} from './protocol.mjs'
import {copies,ownLink,response,sealOffer,validate} from './meet.mjs'

const encode=JSON.stringify,decode=JSON.parse
function start(node){
 node.db('CREATE TABLE IF NOT EXISTS meetings (link TEXT PRIMARY KEY, audience TEXT, phase TEXT, uses INTEGER, until INTEGER, retain INTEGER, offer TEXT)')
 // The offer is removed after the last permitted disclosure, on withdrawal
 // or expiry. Keep a scoped tombstone for the entire lifetime of the offer.
 node.db('DELETE FROM meetings WHERE retain<=?',now())
 node.db("UPDATE meetings SET phase='expired',offer=NULL WHERE phase='shared' AND until<=?",now())
}
function find(node,line){
 return node.db('SELECT * FROM meetings WHERE link=?',line)[0]
}
function self(node,key,origin){
 must(key.url===origin&&key.name===node.env.NAME&&key.key===node.key.key&&key.owner===node.env.OWNER,403)
}
function result(r){
 return {phase:r.phase,until:r.until,remaining:r.phase==='shared'?copies-r.uses:0}
}
function handle(node,origin,q){
 const {p,a,b,common,until,n}=validate(q)
 const read=p.op==='receive'
 const here=read?b:a,there=read?a:b
 must(here.url===origin&&here.name===node.env.NAME,403)
 if(common)must(node.env.TEST_PEER&&there.url===node.env.TEST_URL,403)
 must(!node.db('SELECT 1 FROM used WHERE id=?',p.id).length,409)
 const line=read?p.to:p.from
 const r=find(node,line)
 let answer
 if(read){
  must(r&&r.audience===p.from,403)
  must(r.phase==='shared'&&r.until>now()&&r.uses<copies,410)
  const offer=decode(r.offer)
  const info=ownLink(offer)
  self(node,info.n,origin)
  must(info.line===p.to&&info.until===r.until,403)
  answer=sealOffer(q,offer)
  node.db("UPDATE meetings SET uses=uses+1 WHERE link=?",line)
  if(r.uses+1===copies)node.db("UPDATE meetings SET phase='issued',offer=NULL WHERE link=?",line)
 }else{
  self(node,n,origin)
  must(!r||r.audience===p.to,409)
  must(now()<n.expires&&n.at<=now()+45,410)
  if(!r){
   must(p.op!=='state',404)
   must(node.db('SELECT COUNT(*) n FROM meetings')[0].n<48,429)
   if(p.op==='share'){
    must(now()+30<until,410)
    must(node.db("SELECT COUNT(*) n FROM meetings WHERE phase='shared'")[0].n<12,429)
   }
   const release=p.op==='share'
   node.db('INSERT INTO meetings VALUES(?,?,?,?,?,?,?)',line,p.to,release?'shared':'stopped',0,until,n.expires,release?encode(q.offer):null)
  }else if(p.op==='share'){
   must(r.phase==='shared'&&now()+30<r.until,410)
  }else if(p.op==='stop'){
   must(r.phase!=='matched',409)
   node.db("UPDATE meetings SET phase='stopped',offer=NULL WHERE link=?",line)
  }
  answer=result(find(node,line))
 }
 node.db('INSERT INTO used VALUES(?,?)',p.id,p.at)
 return response(node.key,q,answer)
}
export function exchange(node,origin,q){
 start(node)
 return node.store.transactionSync(()=>handle(node,origin,q))
}
// Classic file-only appointments work without any sharing records. An
// uploaded offer is never transferable to a different appointment partner.
export function beforeGrant(node,deal,i){
 if(deal.protocol!==appointment||!node.env.SCRIPT)return
 const mine=deal.entries[i]
 if(!/^al-pilot-[a-z][a-z0-9-]{1,23}-[0-9a-f]{12}$/.test(node.env.SCRIPT))return
 start(node)
 const line=ownLink(mine).line
 const r=find(node,line)
 if(!r)return
 must(r.phase!=='stopped'&&r.phase!=='matched'&&r.audience===ownLink(deal.entries[1-i]).line,403)
 return ()=>node.db("UPDATE meetings SET phase='matched',offer=NULL WHERE link=?",line)
}
