import {liveFields,initLive,indexLine,mailbox,confirm,proofs,authorizeWatch} from './live.mjs'
import {raw,must,ref,hash} from '../federation/wire.mjs'
import {createPublicKey,verify} from 'node:crypto'
import {Buffer} from 'node:buffer'

export const fields51={...liveFields,
 join:'name code card',preview:'name code',attach:'name code card until',unpair:'name target',
 devices:'name',threads:'name',history:'name target epoch after',line:'name target epoch sender roster boxes'
}
export function initChat(db){
 for(const spec of [
  'pairings(code TEXT PRIMARY KEY,account TEXT,guest TEXT UNIQUE,card TEXT,expires INTEGER)',
  'linked(owner TEXT PRIMARY KEY,guest TEXT UNIQUE,cert TEXT,expires INTEGER)',
  'messages(seq INTEGER PRIMARY KEY AUTOINCREMENT,epoch TEXT,id TEXT UNIQUE,expires INTEGER,body TEXT)'
 ])db.sql('CREATE TABLE IF NOT EXISTS '+spec)
 initLive(db)
 db.sql('CREATE INDEX IF NOT EXISTS pairExpiry29 ON pairings(expires)')
 db.sql('CREATE INDEX IF NOT EXISTS deviceExpiry29 ON linked(expires)')
 db.sql('CREATE INDEX IF NOT EXISTS thread51 ON messages(epoch,seq)')
 db.sql('CREATE INDEX IF NOT EXISTS purge51 ON messages(expires)')
}
export function forget(db,a,b){
 db.history28?.clear()
 const edges=db.sql('SELECT id FROM edges WHERE (a=? AND b=?) OR (a=? AND b=?)',a,b,b,a)
 if(edges.length===2)db.sql('DELETE FROM messages WHERE epoch=?',edges.map(x=>x.id).sort().join('.'))
}
export function revoke(db,user){
 for(const x of db.sql('SELECT b FROM edges WHERE a=?',user.k))forget(db,user.k,x.b)
 db.sql('DELETE FROM linked WHERE owner=?',user.k)
 db.sql('DELETE FROM pairings WHERE account=?',user.name)
}
export function checkCard(card,k){
 const [ver,who,box,sig,...extra]=card.split('.')
 must(ver==='al49'&&!extra.length&&who===k)
 raw(box)
 must(verify(null,Buffer.from([ver,who,box].join('.')),createPublicKey({format:'jwk',key:{kty:'OKP',crv:'Ed25519',x:k}}),raw(sig,64)),403)
}
export function chat(db,op,msg,user,t,ip,syncTag){
 const p=msg.p,k=p.key,b=p.target,owner=user?.k
 must(user,404)
 const sql=db.sql,one=(q,...a)=>db.one(q,...a)
 sql('DELETE FROM pairings WHERE expires<=?',t)
 sql('DELETE FROM linked WHERE expires<=?',t)
 sql('DELETE FROM messages WHERE expires<=?',t)
 if(['join','preview','attach'].includes(op))must(typeof p.code==='string'&&/^[a-f0-9]{12}$/.test(p.code))
 if(op==='join'){
  db.rate('pair/'+ip,t,3600,25)
  checkCard(p.card,k)
  must(!one('SELECT k FROM users WHERE k=?',k)&&!one('SELECT guest FROM linked WHERE guest=?',k),409)
  sql('DELETE FROM pairings WHERE guest=?',k)
  sql('INSERT INTO pairings VALUES(?,?,?,?,?)',p.code,p.name,k,p.card,t+300)
  return {ok:true}
 }
 const device=key=>one('SELECT * FROM linked WHERE owner=?',key)
 const linked=device(owner)
 if(['preview','attach','unpair'].includes(op)){
  must(k===owner,403)
  if(op==='unpair'){
   must(linked?.guest===b,409)
   sql('DELETE FROM linked WHERE owner=?',owner)
   return {ok:true}
  }
  const v=one('SELECT * FROM pairings WHERE code=? AND account=?',p.code,p.name)
  must(v,404)
  if(op==='preview')return {card:v.card}
  must(!linked&&p.card===v.card&&!one('SELECT k FROM users WHERE k=?',v.guest),409)
  must(Number.isSafeInteger(p.until)&&p.until>t&&p.until<=p.at+2592000)
  sql('INSERT INTO linked VALUES(?,?,?,?)',owner,v.guest,JSON.stringify(msg),p.until)
  sql('INSERT INTO linked52 SELECT ?,coalesce(max(seq),0) FROM messages',owner)
  sql('DELETE FROM pairings WHERE code=?',p.code)
  return {ok:true}
 }
 must(k===owner||linked?.guest===k,403)
 if(op==='live')return authorizeWatch(db,p,owner,linked,t)
 const cut=k===owner?0:(one('SELECT cut FROM linked52 WHERE owner=?',owner)?.cut||0)
 if(op==='inbox'){
  db.rate('inbox/'+k,t,60,36)
  return mailbox(db,k,cut)
 }
 const entry=JSON.parse(user.data)
 const devices=[linked].filter(Boolean).map(d=>JSON.parse(d.cert))
 if(op==='devices')return {entry,devices}
 if(op==='threads'){
  const people=sql('SELECT u.data,x.id a,y.id b FROM edges x JOIN edges y ON x.a=y.b AND x.b=y.a JOIN users u ON x.b=u.k WHERE x.a=? ORDER BY u.name',owner)
  return {entry,devices,people:people.map(v=>({entry:JSON.parse(v.data),epoch:[v.a,v.b].sort().join('.')}))}
 }
 must(owner!==b)
 const edges=sql('SELECT id FROM edges WHERE (a=? AND b=?) OR (a=? AND b=?)',owner,b,b,owner)
 must(edges.length===2&&p.epoch===edges.map(x=>x.id).sort().join('.'),403)
 if(op==='confirm'){
  db.history28?.delete(p.epoch)
  db.rate('confirm/'+k,t,3600,1200)
  return confirm(db,msg,owner,linked,cut)
 }
 const remote=JSON.parse(one('SELECT data FROM users WHERE k=?',b).data)
 const other=device(b)
 if(other)devices.push(JSON.parse(other.cert))
 const keys=[owner,b,linked?.guest,other?.guest].filter(Boolean).sort()
 const roster=hash(JSON.stringify(keys))
 if(op==='history'||op==='sync'){
  db.rate('thread/'+k,t,60,60)
  must(Number.isSafeInteger(p.after)&&p.after>=0)
  // Cache only a shared encrypted page, never a decision, roster, device
  // certificate, or caller-specific cursor. The epoch, both directed edges,
  // cutoff, nonce, key and rate policy have been checked for THIS request.
  if(op==='sync'&&p.after===0&&cut===0){
   const history=db.history28??=new Map()
   let page=history.get(p.epoch)
   if(!page||t>=page.until){
    const rows=sql(`SELECT m.seq,m.id,m.expires,m.body,r.body receipt FROM messages m
      LEFT JOIN proofs52 r ON r.id=m.id WHERE m.epoch=? ORDER BY m.seq LIMIT 100`,p.epoch)
    // An advisory representation validator. No authority, receipt or
    // decryption state travels in it. Sequence and receipt changes matter.
    const tag=hash(JSON.stringify([p.epoch,rows.map(v=>[v.seq,v.id,v.receipt])]))
    page={until:Math.min(t+600,...rows.map(v=>v.expires)),rows,tag}
    // A small, bounded window per Durable Object; no durable cache writes.
    if(history.size>=4)history.delete(history.keys().next().value)
    history.set(p.epoch,page)
   }
   // Keep legacy callers byte-compatible. A hit still returns both freshly
   // checked identities and the current device roster, including revocations.
   const meta={entry,remote,devices,roster}
   if(typeof syncTag==='string'&&(syncTag===''||/^[0-9a-f]{64}$/.test(syncTag))){
    meta.syncTag=page.tag
    if(syncTag===page.tag)return {...meta,unchanged:true,lines:[],proofs:[]}
   }
   return {...meta,
    proofs:page.rows.filter(v=>v.receipt).map(v=>({id:v.id,...JSON.parse(v.receipt)})),
    lines:page.rows.map(v=>({seq:v.seq,...JSON.parse(v.body)}))}
  }
  const lines=sql('SELECT seq,body FROM messages WHERE epoch=? AND seq>? ORDER BY seq LIMIT 100',p.epoch,Math.max(p.after,cut))
  return {entry,remote,devices,roster,proofs:op==='sync'?proofs(db,p.epoch,cut):undefined,lines:lines.map(v=>({seq:v.seq,...JSON.parse(v.body)}))}
 }
 must(op==='line'&&p.roster===roster&&p.sender===owner,403)
 const boxes=JSON.parse(p.boxes)
 must(Array.isArray(boxes)&&boxes.length===keys.length&&JSON.stringify(boxes)===p.boxes)
 for(let i=0;i<keys.length;i++){
  const a=boxes[i]
  must(Array.isArray(a)&&a.length===2&&a[0]===keys[i]&&typeof a[1]==='string'&&/^[A-Za-z0-9_-]{65,1970}$/.test(a[1]))
 }
 db.rate('line/'+k,t,3600,600)
 db.history28?.delete(p.epoch)
 const id=ref(msg)
 sql('INSERT INTO messages(epoch,id,expires,body) VALUES(?,?,?,?)',p.epoch,id,t+604800,JSON.stringify({msg,cert:k===owner?null:JSON.parse(linked.cert)}))
 indexLine(db,id,p.epoch,other?[b,other.guest]:[b])
 sql('DELETE FROM messages WHERE epoch=? AND seq NOT IN (SELECT seq FROM messages WHERE epoch=? ORDER BY seq DESC LIMIT 100)',p.epoch,p.epoch)
 return {id}
}
