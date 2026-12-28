import {must,ref} from '../federation/wire.mjs'
import {checkDecision,contextOf,active} from './decision.mjs'

const empty=()=>({share:null,seen:null,closed:null})
const hidden=q=>({...q,state:'unavailable'})

// The caller controls publication of one specific decision. A separate
// table leaves the original record unchanged for existing clients.
export function delivery(desk,op,m,offer,item,t,practice=false){
 const p=m.p
 must(item&&['answered','closed'].includes(item.state),409)
 const record=JSON.parse(item.data)
 const c=contextOf(record,item.s,offer.p.key,offer.p.peer,practice)
 must(c.job===p.job&&c.answer===p.answer&&p.at>=c.answerAt-30,403)
 if(op==='readdecision')must(c.claim===p.claim,403)
 const q={request:ref(m),service:c.service,job:c.job}
 const row=desk.sql('SELECT body FROM decision_sharing WHERE j=? AND s=?',c.job,c.service)[0]
 const d=row?JSON.parse(row.body):empty()
 const save=()=>{
  checkDecision(c,record.confirm,d)
  desk.sql('INSERT OR REPLACE INTO decision_sharing(j,s,body) VALUES(?,?,?)',c.job,c.service,JSON.stringify(d))
 }
 if(op==='readdecision'||op==='seendecision'){
  if(!d.share||d.closed||!active(c,d.share,t)||p.at>=d.share.p.until){
   // Do not distinguish pending, unshared, expired or stopped decisions.
   if(op==='readdecision')return hidden(q)
   must(false,410)
  }
  must(item.state==='closed'&&record.confirm,409)
  checkDecision(c,record.confirm,d)
  if(op==='readdecision'){
   return {...q,state:'shared',confirm:record.confirm,share:d.share,seen:d.seen}
  }
  must(p.confirm===ref(record.confirm)&&p.share===ref(d.share)&&p.at>=d.share.p.at-30,403)
  if(!d.seen){d.seen=m;save()}
  return {...q,seen:d.seen}
 }
 must(item.state==='closed'&&record.confirm&&ref(record.confirm)===p.confirm,409)
 checkDecision(c,record.confirm,d)
 if(op==='closedecision'){
  // A tombstone can arrive before its corresponding grant. It must win
  // even if an older request is delivered after this transaction.
  if(!d.closed){d.closed=m;save()}
 }else if(op==='sharedecision'){
  must(!d.closed&&active(c,m,t),410)
  if(d.share)must(ref(d.share)===ref(m),409)
  else {d.share=m;save()}
 }else must(op==='decisionstatus',400)
 return {...q,delivery:d}
}
