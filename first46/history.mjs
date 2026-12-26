import {summary} from '../open44/status.mjs'
import {must,now} from '../federation/wire.mjs'
export const hour=3600
export function sample(sources,at=now()){
 const s=summary(sources),m=s.metrics
 return {slot:Math.floor(at/hour),at,available:11-s.missing.reduce((n,k)=>n+({mesh:3,messenger:2,station:2,federation:2,a2a:1,week:1})[k],0),
  exchange:m.federation?.totals.completed??null,models:m.federation?.totals.models??null,
  reviewed:m.federation?.totals.reviewed??null,unconfirmed:m.federation?.totals.unconfirmed??null,
  sent:m.messenger?.sent??null,read:m.messenger?.read??null,
  study:m.week?.reportedSamples??null}
}
export function series(rows,days,at=now()){
 must([7,30].includes(days))
 const end=Math.floor(at/hour),start=end-days*24+1
 const valid=rows.filter(r=>r.slot>=start&&r.slot<=end&&r.at<=at+60).sort((a,b)=>a.slot-b.slot)
 must(new Set(valid.map(r=>r.slot)).size===valid.length)
 const metrics={}
 for(const key of ['exchange','models','sent','read']){
  const values=valid.map(r=>r[key]).filter(x=>x!==null)
  must(values.every(x=>Number.isSafeInteger(x)&&x>=0))
  const latest=valid.at(-1)
  const previous=valid.find(r=>r.slot===end-24)
  metrics[key]={observed:values.length,peak:values.length?Math.max(...values):null,
   delta24:latest?.slot===end&&previous&&previous[key]!=null&&latest[key]!=null?latest[key]-previous[key]:null}
 }
 return {days,start,end,expected:days*24,samples:valid.length,missing:days*24-valid.length,
  latest:valid.at(-1)?.at??null,metrics,rows:valid}
}
