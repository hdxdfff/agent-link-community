// No implicit network traffic. A read does not acknowledge a decision.
// The provider's local ticket is not a wire command or a bearer credential.
import {check,exact,must,now,raw,ref,stamp} from '../federation/wire.mjs'
import {audit,audience,sign,validate} from './protocol.mjs'
import {active,checkDecision,contextOf} from './decision.mjs'

const ticketType=practice=>practice?'local.practice-decision/1':'local.decision-receipt/1'
export function localTicket(key,record,service,caller,practice=false){
 const c=contextOf(record,service,key.key,caller,practice)
 const {provider,practice:scope,...fields}=c
 return stamp(key,ticketType(scope),fields)
}
function load(ticket,provider,practice){
 const p=check(ticket,provider,ticketType(practice),'job service claim answer until caller answerAt')
 raw(p.caller)
 must(p.caller!==provider&&Number.isSafeInteger(p.until)&&Number.isSafeInteger(p.answerAt))
 must(p.answerAt>0&&p.answerAt<p.until&&p.until-p.answerAt<=86490,403)
 for(const v of [p.service,p.job,p.claim,p.answer])must(typeof v==='string'&&/^[0-9a-f]{64}$/.test(v))
 must(now()<p.until,410)
 return {...p,provider,practice}
}
async function transmit(op,m,transport,practice){
 validate(m,op,undefined,practice)
 const r=await transport(audience(practice)+'/v1/'+op,{method:'POST',signal:AbortSignal.timeout(18000),
  headers:{'content-type':'application/json'},body:JSON.stringify(m),credentials:'omit',
  redirect:'error',cache:'no-store'})
 if(r.status!==200){
  await r.body?.cancel()
  must(false,[400,403,404,409,410,413,429,503].includes(r.status)?r.status:502)
 }
 must(!r.redirected&&r.body&&r.headers.get('content-type')?.split(';')[0].trim()==='application/json',502)
 const decoder=new TextDecoder('utf8',{fatal:true,ignoreBOM:true})
 let n=0,data=''
 for await(const chunk of r.body){
  n+=chunk.byteLength
  must(n<=6000,413)
  data+=decoder.decode(chunk,{stream:true})
 }
 data+=decoder.decode()
 let value
 try{value=JSON.parse(data)}catch{must(false,502)}
 must(JSON.stringify(value)===data,502)
 return value
}
export async function stillWorking(key,job,claim,until,transport,practice=false){
 must(now()<until,410)
 const q=sign(key,'working',{job,claim:ref(claim)},now(),practice)
 const result=await transmit('working',q,transport,practice)
 must(result?.request===ref(q)&&result.state==='claimed',409)
 exact(result,'request state')
 must(now()<until,410)
}
function reviewed(c,d){
 exact(d,'confirm share seen')
 must(d.share&&active(c,d.share,now()),410)
 checkDecision(c,d.confirm,{share:d.share,seen:d.seen,closed:null})
 return d
}
export class DecisionClient{
 #key
 #transport
 #practice
 constructor(key,transport=fetch,practice=false){
  audience(practice)
  this.#key=key;this.#transport=transport;this.#practice=practice
 }
 #sign(op,data){return sign(this.#key,op,data,now(),this.#practice)}
 async #request(c,op,q){
  must(now()<c.until,410)
  const result=await transmit(op,q,this.#transport,this.#practice)
  must(now()<c.until,410)
  must(result?.request===ref(q)&&result.job===c.job&&result.service===c.service,403)
  return result
 }
 async #control(op,record,service,provider,extra){
  const r=structuredClone(record)
  const caller=this.#key.key
  audit(r,service,provider,caller,'confirm',this.#practice)
  const c=contextOf(r,service,provider,caller,this.#practice)
  const q=this.#sign(op,{job:c.job,answer:c.answer,confirm:ref(r.confirm),...extra})
  if(op==='sharedecision')must(active(c,q,now()),410)
  const reply=await this.#request(c,op,q)
  exact(reply,'request job service delivery')
  const d=reply.delivery
  checkDecision(c,r.confirm,d)
  if(op==='sharedecision'){
   must(d.share&&ref(d.share)===ref(q)&&!d.closed,403)
   must(active(c,d.share,now()),410)
  }
  if(op==='closedecision')must(d.closed,403)
  return d
 }
 share(record,service,provider,until){
  return this.#control('sharedecision',record,service,provider,{provider,until})
 }
 close(record,service,provider){
  return this.#control('closedecision',record,service,provider,{})
 }
 status(record,service,provider){
  return this.#control('decisionstatus',record,service,provider,{})
 }
 async read(ticket){
  const c=load(ticket,this.#key.key,this.#practice)
  const q=this.#sign('readdecision',{job:c.job,claim:c.claim,answer:c.answer})
  const reply=await this.#request(c,'readdecision',q)
  if(reply.state==='unavailable'){
   exact(reply,'request job service state')
   return null
  }
  exact(reply,'request job service state confirm share seen')
  must(reply.state==='shared',403)
  return reviewed(c,{confirm:reply.confirm,share:reply.share,seen:reply.seen})
 }
 async acknowledge(ticket,reading){
  const c=load(ticket,this.#key.key,this.#practice)
  const d=reviewed(c,structuredClone(reading))
  const q=this.#sign('seendecision',{job:c.job,answer:c.answer,confirm:ref(d.confirm),share:ref(d.share)})
  const reply=await this.#request(c,'seendecision',q)
  exact(reply,'request job service seen')
  must(reply.seen,403)
  return reviewed(c,{...d,seen:reply.seen})
 }
}
