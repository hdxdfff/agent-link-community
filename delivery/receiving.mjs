// Scoped browser reader for one text-only connection. Every recovery begins
// with a fresh, read-only comparison. No raw signed read is stored or replayed.
import {verifyReadback} from './received.mjs'
import {deadline} from './read-journal.mjs'
const need=(ok,kind='closed')=>{if(!ok)throw Object.assign(Error('Read state changed'),{kind})}
export function receiving({journal,channel,src,dst,grant,pins,nacl,ready,clock=()=>Math.floor(Date.now()/1000)}){
 const g={rev:grant.rev,until:grant.until,mask:grant.mask}
 const live=()=>ready()&&g.mask===1&&clock()<g.until
 const guard=()=>need(live())
 async function current(row){
  guard()
  const stored=(await journal.list(dst,g)).find(r=>r.id===row.id)
  guard()
  need(stored&&stored.tag===row.tag&&stored.scope===row.scope&&stored.rev===row.rev&&
    stored.until===row.until&&stored.saved===row.saved&&stored.attempts.length===row.attempts.length&&
    stored.attempts.every((v,i)=>v.intent===row.attempts[i].intent&&v.at===row.attempts[i].at)&&
    clock()<deadline(stored),'stale')
  return stored
 }
 async function query(row,attempt,repair){
  const {id,tag}=row,{intent}=attempt
  const usable=()=>live()&&clock()<deadline(row)
  const record=await channel.observe(g,{id,tag,intent},repair,usable)
  const expected={src,dst,id,tag,intent,repair,rev:g.rev,until:g.until,now:clock()}
  const proof=await verifyReadback(record,{pins,nacl,expected})
  need(usable()&&clock()<proof.expires&&attempt.at<=proof.checkedAt+90)
  return Object.freeze({...proof,signedAt:attempt.at})
 }
 async function inspect(row){
  const local=await current(row)
  let v
  for(const attempt of local.attempts.slice().reverse()){
   v=await query(local,attempt,0)
   if(v.match!=='different')break
  }
  const currentRow=await current(local)
  if(v.match==='pending')need(currentRow.state==='open','conflict')
  else if(v.file||v.match==='different'){
   await journal.mark(currentRow,v.file?'confirmed':'other',live)
  }
  need(live()&&clock()<v.expires&&clock()<deadline(row))
  return v
 }
 async function repair(row){
  const v=await inspect(row)
  need(v.match==='confirmed'&&!v.recorded&&clock()<v.expires,'stale')
  const local=await current(row)
  const attempt=local.attempts.find(x=>x.intent===v.intent)
  const receipt=await query(local,attempt,1)
  need(receipt.recorded&&receipt.match==='confirmed','conflict')
  return inspect(local)
 }
 // The host calls acknowledge only for a foreground message it has already
 // decrypted and displayed. A manual retry must still be in the exact inbox.
 async function acknowledge({id,tag},previous){
  guard()
  if(previous){
   need(previous.id===id&&previous.tag===tag&&previous.attempts.length<3,'stale')
   const v=await inspect(previous)
   need(v.match==='pending'&&!v.recorded&&clock()<v.expires,'stale')
   const inbox=await channel.inboxWithTags(g)
   guard()
   need(inbox.some(entry=>entry.message.id===id&&entry.tag===tag&&entry.message.type==='text'),'stale')
  }
  let lock
  const sent=await channel.acknowledge(id,async ack=>{
   lock=await journal.reserve(dst,g,{id,tag},ack,live,previous)
   return lock.held
  },live)
  guard()
  need(lock)
  if(!sent)return {sent:false,row:lock.row}
  const row=await journal.mark(lock.row,'accepted',live)
  guard()
  return {sent:true,row}
 }
 return {inspect,repair,acknowledge,current}
}
