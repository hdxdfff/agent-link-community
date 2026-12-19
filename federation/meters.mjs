import {now} from './wire.mjs'
// Count only at origin. A receiver's copy never increments the origin's counter.
export function meters(values,env,node){
 const windowStart=now()-86400,users=new Set()
 const stats={windowHours:24,originCompleted:0,originUnconfirmed:0,receivedClosed:0,
  maintainer:0,unreviewed:0,unreviewedKeys:0,modelCompleted:0,modelUnconfirmed:0,
  reviewedIndependentLinks:0,reviewedExchanges:0,reviewedModelExchanges:0}
 for(const [k,r] of values){
  if(!r.at||r.at<windowStart)continue
  if(k.startsWith('in:')){
   if(r.done)stats.receivedClosed++
   if(r.ai&&!r.done)stats.modelUnconfirmed++
  }
  if(!k.startsWith('out:'))continue
  if(!r.proof){stats.originUnconfirmed++;continue}
  const p=r.proof.q.p
  stats.originCompleted++
  if(p.service==='incident')stats.modelCompleted++
  if(p.key===node&&env.VETTED_NODE===env.NODE&&env.VETTED_RELAY===p.b&&env.NODE===r.proof.r.p.key&&env.REFERENCE&&/^https:\/\/github\.com\/hdxdfff\/agent-link-community\/issues\/[1-9][0-9]*$/.test(env.REFERENCE)){
   stats.reviewedIndependentLinks=1;stats.reviewedExchanges++
   if(p.service==='incident')stats.reviewedModelExchanges++
  }else if((env.TEST_KEYS||'').split(',').includes(p.key)||p.key===node&&env.LOCAL_PAIR==='yes')stats.maintainer++
  else{users.add(p.key);stats.unreviewed++}
 }
 stats.unreviewedKeys=users.size
 return stats
}
