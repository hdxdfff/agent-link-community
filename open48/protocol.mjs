import {ref,now,check,raw,stamp,must,hex,id,hash,exact} from '../federation/wire.mjs'
export const base='https://agent-link-open.agentlink-lab.workers.dev'
export function audience(practice=false){
 must(typeof practice==='boolean')
 return practice?base+'/practice':base
}
// The live practice lane carries one fixed arithmetic example only.
export const example=Object.freeze({label:'sum-v1',question:'23 50',result:'73'})
export const day=86400
const fields={
 publish:'label peer listed limit until', call:'service text', pull:'service', claim:'job', answer:'job claim text',
 confirm:'job answer decision', cancel:'job', withdraw:'service', read:'job', lookup:'service',
 stop:'service job', working:'job claim', noticed:'job claim stop', answercheck:'job claim answer',
 sharedecision:'job answer confirm provider until',closedecision:'job answer confirm',
 decisionstatus:'job answer confirm',readdecision:'job claim answer',
 seendecision:'job answer confirm share'
}
export function sign(key,op,data={},at=now(),practice=false){
 return stamp(key,op+'48',{aud:audience(practice),at,nonce:id(),...data})
}
export function validate(m,op,key=m.p.key,practice=false){
 must(Object.hasOwn(fields,op))
 const p=check(m,key,op+'48','aud at nonce '+fields[op])
 must(hex(p.nonce)&&p.aud===audience(practice)&&Number.isSafeInteger(p.at),403)
 for(const name of ['service','job','claim','answer','stop','share','confirm'])if(Object.hasOwn(p,name))
  must(typeof p[name]==='string'&&/^[a-f0-9]{64}$/.test(p[name]))
 if(op==='sharedecision'){
  raw(p.provider)
  must(p.provider!==key&&Number.isSafeInteger(p.until)&&p.until>p.at&&p.until<=p.at+600)
 }
 if(op==='publish'){
  raw(p.peer)
  must(p.peer!==p.key&&Number.isSafeInteger(p.limit)&&p.limit>=1&&p.limit<=10)
  must(typeof p.label==='string'&&/^[a-z][a-z0-9-]{2,39}$/.test(p.label)&&[0,1].includes(p.listed))
  must(Number.isSafeInteger(p.until)&&p.until>p.at&&p.until<=p.at+day)
  if(practice)must(p.label===example.label&&p.listed===0&&p.limit===1&&p.until<=p.at+900,403)
 }
 if(op==='answer'||op==='call'){
  if(practice)must(p.text===(op==='call'?example.question:example.result),422)
  must(typeof p.text==='string'&&p.text.trim()&&new TextEncoder().encode(p.text).length<=2048&&
   !/[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(p.text)&&!/[\ud800-\udfff]/u.test(p.text),422)
 }
 if(op==='confirm')must(['accept','dispute'].includes(p.decision))
 return p
}
export function audit(record,service,expectedProvider,expectedCaller,stage='confirm',practice=false){
 raw(expectedProvider);raw(expectedCaller)
 const {offer,call,claim,answer,confirm}=record
 const p=validate(offer,'publish',expectedProvider,practice)
 must(ref(offer)===service&&p.peer===expectedCaller,403)
 const q=validate(call,'call',p.peer,practice),job=ref(call)
 must(q.service===service&&q.at>=p.at-30&&q.at<p.until)
 if(stage==='call')return q
 const c=validate(claim,'claim',p.key,practice)
 must(c.job===job&&c.at>=q.at-30&&c.at<p.until)
 if(stage==='claim')return c
 const a=validate(answer,'answer',p.key,practice)
 must(a.job===job&&a.claim===ref(claim)&&a.at>=c.at-30&&a.at<p.until)
 if(stage==='answer')return a
 exact(record,'offer call claim answer confirm')
 const f=validate(confirm,'confirm',p.peer,practice)
 must(f.job===job&&f.answer===ref(answer)&&f.at>=a.at-30&&f.at<p.until)
 return {service,job,decision:f.decision,provider:p.key,caller:p.peer,result:a.text,...(practice?{practice}: {})}
}
export const tag=k=>hash('48/meter/'+k)
export function retention(events,today){
 const by=new Map()
 for(const {who,d} of events){
  if(!by.has(who))by.set(who,new Set())
  by.get(who).add(d)
 }
 const summary={keys:by.size}
 for(const offset of [1,7]){
  let eligible=0,returned=0
  for(const days of by.values()){
   const target=Math.min(...days)+offset
   if(target>=today)continue
   eligible++
   if(days.has(target))returned++
  }
  summary['d'+offset]={eligible,returned,pct:eligible?Math.round(1000*returned/eligible)/10:null}
 }
 return summary
}
