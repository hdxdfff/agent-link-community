import {must,stamp,check,verifyProof,now,ref,exact,hash,id,hex} from '../federation/wire.mjs'
import pins from '../federation/pins.json' with {type:'json'}
import {compute} from '../first46/public/tools.mjs'
export const endpoint='https://agent-link-first.agentlink-lab.workers.dev/api/run'
export function order(k,proof,service,text,server){
 return {proof,text,call:stamp(k,'call47',{at:now(),id:id(),receipt:ref(proof.receipt),service,body:hash(text),to:server})}
}
export function authorize(input,server,at=now()){
 exact(input,'proof text call')
 const {proof,call,text}=input
 const q=verifyProof(proof,pins.east.relay,pins.west.relay,pins.west.node,pins.link)
 const p=check(call,q.key,'call47','at id receipt service body to')
 must(q.service==='checksum'&&p.to===server&&p.receipt===ref(proof.receipt)&&hex(p.id),403)
 must(Number.isSafeInteger(p.at)&&p.at>=at-120&&p.at<=at+30&&proof.done.p.at<=p.at+60&&p.at-proof.done.p.at<86400,403)
 must(typeof text==='string'&&hash(text)===p.body,422)
 return p
}
export function issue(k,input,p,at=now()){
 const output=compute(p.service,input.text)
 return {output,answer:stamp(k,'answer47',{at,request:ref(input.call),result:hash(output)})}
}
export function inspect(input,response,server){
 exact(response,'output answer')
 const {answer,output}=response
 const v=check(answer,server,'answer47','at request result')
 must(Number.isSafeInteger(v.at))
 const p=authorize(input,server,v.at)
 must(v.request===ref(input.call)&&v.result===hash(output)&&compute(p.service,input.text)===output,422)
 return {service:p.service,at:v.at,output}
}
export const fingerprint=key=>hash('trial47/'+key)
export function summarize(rows,members,at=now()){
 const cohort=new Map(rows.filter(r=>r.at>at-30*86400&&r.at<=at).map(r=>[r.tag,r]))
 const confirmed=[...cohort.values()].filter(r=>r.done)
 const joined=members.available&&!members.partial?members.rows.filter(m=>cohort.get(fingerprint(m.key))?.done):null
 const n=cohort.size,c=confirmed.length,u=confirmed.filter(x=>x.used).length
 const pct=(x,y)=>x==null||!y?null:Math.round(1000*x/y)/10
 return {at,days:30,started:n,confirmed:c,used:u,listed:joined?.length??null,reviewed:joined?.filter(m=>m.reviewed).length??null,
  confirmationPct:pct(c,n),servicePct:pct(u,c),listingPct:pct(joined?.length,c)}
}
