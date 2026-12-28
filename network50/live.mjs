// Socket traffic is an invalidation hint. It never carries envelopes or authorizes reads.
import {must,now,ref} from '../federation/wire.mjs'
import {Buffer} from 'node:buffer'

export const liveFields={
 live:'name',inbox:'name',sync:'name target epoch after',confirm:'name target epoch items stage'
}
export function initLive(db){
 db.sql('CREATE TABLE IF NOT EXISTS linked52(owner TEXT PRIMARY KEY REFERENCES linked(owner) ON DELETE CASCADE,cut INTEGER NOT NULL)')
 db.sql('CREATE TABLE IF NOT EXISTS inbox52(id TEXT REFERENCES messages(id) ON DELETE CASCADE,device TEXT,epoch TEXT,seq INTEGER,PRIMARY KEY(id,device))')
 db.sql('CREATE INDEX IF NOT EXISTS forDevice ON inbox52(device,seq)')
 db.sql('CREATE TABLE IF NOT EXISTS proofs52(id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,stage TEXT,body TEXT)')
}
export function indexLine(db,id,epoch,recipientKeys){
 const {seq}=db.one('SELECT seq FROM messages WHERE id=?',id)
 for(const key of recipientKeys)db.sql('INSERT INTO inbox52 VALUES(?,?,?,?)',id,key,epoch,seq)
}
export function mailbox(db,key,cut){
 // Start with the exact receiving-device index. Joining the proof must
 // never expand this set or reveal the signer or the other message IDs.
 const rows=db.sql('SELECT i.epoch,i.seq,p.stage FROM inbox52 i LEFT JOIN proofs52 p ON i.id=p.id WHERE i.device=? AND i.seq>? ORDER BY i.seq LIMIT 10000',key,cut)
 return {inbox:rows.map(({epoch,seq,stage})=>stage==='shown'?{epoch,seq,shown:true}:{epoch,seq})}
}
// Internal, per-transaction routing only. Symbol properties never appear
// in the HTTP response. Never wake a guest for pre-attachment history.
const refreshSibling=Symbol('refreshSibling')
export function confirm(db,msg,owner,linked,cut){
 const p=msg.p
 must(['opened','shown'].includes(p.stage)&&typeof p.items==='string')
 const ids=p.items.split(',')
 must(ids.length<=20&&new Set(ids).size===ids.length)
 const body=JSON.stringify({msg,cert:owner===p.key?null:JSON.parse(linked.cert)})
 let changed=false,newest=0
 for(const id of ids){
  must(/^[0-9a-f]{64}$/.test(id))
  const line=db.one('SELECT body,seq FROM messages WHERE epoch=? AND id=? AND seq>?',p.epoch,id,cut)
  must(line,404)
  const m=JSON.parse(line.body).msg.p
  must(m.sender===p.target&&m.target===owner&&JSON.parse(m.boxes).some(([k])=>k===p.key),403)
  const old=db.one('SELECT stage FROM proofs52 WHERE id=?',id)
  if(old&&(old.stage==='shown'||old.stage===p.stage))continue
  db.sql('INSERT OR REPLACE INTO proofs52 VALUES(?,?,?)',id,p.stage,body)
  newest=Math.max(newest,line.seq)
  changed=true
 }
 const result={changed}
 if(changed&&p.stage==='shown'&&linked){
  const start=db.one('SELECT cut FROM linked52 WHERE owner=?',owner)
  if(owner!==p.key||start&&newest>start.cut)result[refreshSibling]=owner
 }
 return result
}
export function proofs(db,epoch,cut){
 const rows=db.sql('SELECT m.id,r.body FROM messages m JOIN proofs52 r ON m.id=r.id WHERE m.epoch=? AND m.seq>? ORDER BY m.seq LIMIT 100',epoch,cut)
 return rows.map(r=>({id:r.id,...JSON.parse(r.body)}))
}

export function watchAuth(req){
 const auth=req.headers.get('authorization')||''
 must(req.method==='GET'&&req.headers.get('Upgrade')?.toLowerCase()==='websocket'&&/^AgentLink [A-Za-z0-9_-]{120,1500}$/.test(auth),403)
 return {msg:JSON.parse(Buffer.from(auth.slice(10),'base64url').toString('utf8'))}
}
export function authorizeWatch(db,p,owner,linked,t){
 db.rate('live/'+p.key,t,3600,90)
 return {owner,key:p.key,cert:p.key===owner?'':ref(JSON.parse(linked.cert))}
}
function current(db,who,t){
 if(who.key===who.owner)return !!db.one('SELECT k FROM users WHERE k=?',who.owner)
 const g=db.one('SELECT cert FROM linked WHERE owner=? AND guest=? AND expires>?',who.owner,who.key,t)
 return !!g&&ref(JSON.parse(g.cert))===who.cert
}
export function accept(db,who,ws){
 const tag='device/'+who.key
 for(const old of db.ctx.getWebSockets(tag))close(old,4001)
 db.ctx.acceptWebSocket(ws,[tag,who.owner])
 ws.serializeAttachment(who)
 ws.send('ready')
}
function close(ws,code){try{ws.close(code,'')}catch{}}
export function wake(db,owner,reason,except){
 if(!owner)return
 for(const ws of db.ctx.getWebSockets(owner)){
  try{
   const who=ws.deserializeAttachment()
   if(who?.owner!==owner||!current(db,who,now())){close(ws,4003);continue}
   if(who.key!==except)ws.send(reason)
  }catch{close(ws,1011)}
 }
}
export function notify(db,op,p,result){
 switch(op){
  case 'line': if(result.duplicate)break;wake(db,p.target,'chat');wake(db,p.sender,'chat');break
  case 'confirm':
   if(!result.changed)break
   wake(db,p.target,'receipt')
   wake(db,result[refreshSibling],'receipt',p.key)
   break
  case 'attach':case 'unpair':wake(db,p.key,'devices');break
  case 'enroll':wake(db,p.prior,'devices');break
  case 'unshare':
   if(result.changed){wake(db,p.key,'contacts');wake(db,p.target,'contacts')}
   break
  case 'invite':case 'drop':case 'share':case 'hide':
   wake(db,p.key,'contacts');wake(db,p.target,'contacts');break
 }
}
