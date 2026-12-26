import {must,exact,raw,hex,now,stamp,check,ref,hash} from '../federation/wire.mjs'
export const sides=['left','right']
export const models={left:'@cf/meta/llama-3.1-8b-instruct-fp8-fast',right:'@cf/mistralai/mistral-small-3.1-24b-instruct'}
export const extra={left:'@cf/qwen/qwen2.5-coder-32b-instruct',right:'@cf/openai/gpt-oss-20b'}
export function selected(plan){
 if(!Object.hasOwn(plan,'pair'))return models
 must(plan.pair==='qwen-oss')
 return extra
}
export const other=s=>{must(sides.includes(s));return s==='left'?'right':'left'}
export const jobs={
 left:{question:'A queue received 37 reports. Five duplicate reports were discarded. How many distinct reports remain?',value:'32',result:'96'},
 right:{question:'An hourly report counted 18 requests and then 6 more. What is the total?',value:'24',result:'8'}
}
export const follow=(s,n)=>{
 must(n===jobs[s].value)
 return s==='left'?'Each of '+n+' reports contains 3 rows. How many rows in total?':'Distribute '+n+' requests equally across three queues. How many requests per queue?'
}
export function digest(plan){
 const models=selected(plan)
 exact(plan,'left right id start until'+(models===extra?' pair':''))
 const {id,start,until}=plan
 must(hex(id)&&Number.isSafeInteger(start)&&Number.isSafeInteger(until)&&until-start===900)
 const keys=new Set()
 const sites=sides.map(s=>{
  const a=plan[s]
  exact(a,'url owner runtime agent')
  must(/^https:\/\/al46-[a-z0-9-]{5,38}\.[a-z0-9-]{1,63}\.workers\.dev$/.test(a.url))
  for(const k of [a.owner,a.runtime,a.agent]){raw(k);keys.add(k)}
  return [a.url,a.owner,a.runtime,a.agent,models[s],jobs[s].question,follow(s,jobs[s].value),jobs[s].value,jobs[s].result]
 })
 must(keys.size===6&&plan.left.url!==plan.right.url)
 return hash(JSON.stringify(['agent-link/46/two-synthetic-inferences-per-side',sites,id,start,until]))
}
export function consent(plan,side,owner,agent,expected){
 const d=digest(plan),at=now()
 must(d===expected&&at>=plan.start&&at<plan.until&&owner.key===plan[side].owner&&agent.key===plan[side].agent)
 const grant=stamp(owner,'allow46',{d,side,at})
 return {grant,accept:stamp(agent,'accept46',{grant:ref(grant)})}
}
export function verifyPlan(bundle){
 exact(bundle,'plan left right')
 const {plan}=bundle,d=digest(plan)
 let ready=plan.start
 for(const side of sides){
  const {grant,accept}=bundle[side]
  const p=check(grant,plan[side].owner,'allow46','d side at')
  must(p.d===d&&p.side===side&&Number.isSafeInteger(p.at)&&p.at>=plan.start&&p.at<plan.until)
  must(check(accept,plan[side].agent,'accept46','grant').grant===ref(grant))
  ready=Math.max(ready,p.at)
 }
 return {d,ready}
}
export function question(bundle,s,q){
 const {d,ready}=verifyPlan(bundle),a=bundle.plan[s],b=bundle.plan[other(s)]
 const p=check(q,a.runtime,'compute46','digest to model value at')
 must(p.digest===d&&p.to===b.runtime&&p.model===selected(bundle.plan)[s]&&p.value===jobs[s].value)
 must(Number.isSafeInteger(p.at)&&p.at>=ready&&p.at<bundle.plan.until)
 return p
}
export function result(bundle,s,q,r){
 const p=question(bundle,s,q)
 const y=other(s)
 const a=check(r,bundle.plan[y].runtime,'result46','request model value at')
 must(a.request===ref(q)&&a.model===selected(bundle.plan)[y]&&a.value===jobs[s].result)
 must(Number.isSafeInteger(a.at)&&a.at>=p.at-5&&a.at<bundle.plan.until)
 return a
}
export function audit(bundle,rows,expected){
 const {d}=verifyPlan(bundle)
 must(d===expected)
 return sides.map(s=>{
  const {q,r,receipt}=rows[s]
  const ans=result(bundle,s,q,r)
  const a=check(receipt,bundle.plan[s].runtime,'received46','result at')
  must(a.result===ref(r)&&Number.isSafeInteger(a.at)&&a.at>=ans.at-5&&a.at<bundle.plan.until)
  return {from:q.p.model,to:ans.model,input:q.p.value,result:ans.value,at:a.at}
 })
}
