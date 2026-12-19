import {now,check,must} from './wire.mjs'
export function aggregate(samples,peers,live=true){
 const nodes=[],edges=[],missing=[],reasons=[]
 let lab=0,results=0,senders=0,unknown=0,total=0,read=0,stopped=0,pending=0
 for(const [n,target] of Object.entries(peers)){
  try{
   const p=check(samples[n],target.key,'stats','name at body')
   must(p.name===n&&(!live||Math.abs(p.at-now())<120))
   const m=JSON.parse(p.body)
   const legs=Object.keys(peers).filter(x=>x!==n).map(x=>({from:n,to:x,...m.routes[x]}))
   for(const l of legs)for(const k of ['queued','delivered','read','stopped'])must(Number.isSafeInteger(l[k])&&l[k]>=0)
   must(legs.reduce((a,r)=>a+r.queued+r.delivered+r.read+r.stopped,0)===m.total)
   for(const [key,count] of Object.entries(m.stops||{})){
    const [to,reason,time]=key.split('/')
    if(Object.hasOwn(peers,to)&&['revoked','cancelled','failed','expired'].includes(reason)&&/^\d{10}$/.test(time)&&Number.isSafeInteger(count))reasons.push({from:n,to,reason,time:Number(time),count})
   }
   for(const l of legs){read+=l.read;stopped+=l.stopped;pending+=l.queued+l.delivered}
   edges.push(...legs)
   nodes.push({name:n,at:p.at,total:m.total,key:target.key})
   lab+=m.lab;senders+=m.senders;total+=m.total;results+=m.results;unknown+=m.unreviewed
  }catch{missing.push(n)}
 }
 return {nodes,edges,missing,reasons,lab,results,senders,unknown,total,read,stopped,pending}
}
