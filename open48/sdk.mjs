import {sign,validate,audit,audience,example} from './protocol.mjs'
import {must,ref,now,raw} from '../federation/wire.mjs'
import {DecisionClient,localTicket,stillWorking} from './decision-client.mjs'
export {auditDelivery} from './decision.mjs'
export {audit}
export async function request(op,message,transport=fetch,practice=false){
 const opts={redirect:'manual',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(18000)}
 if(message)Object.assign(opts,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(message)})
 const r=await transport(audience(practice)+'/v1/'+op,opts)
 must(r.ok,r.status)
 return r.json()
}
export class Agent{
 #key
 #transport
 #practice
 constructor(key,transport=fetch,options={}){
  must(options&&Object.getPrototypeOf(options)===Object.prototype&&Object.keys(options).every(k=>k==='practice'))
  const practice=Object.hasOwn(options,'practice')?options.practice:false
  must(typeof practice==='boolean')
  audience(practice)
  this.#key=key;this.#transport=transport;this.key=key.key;this.#practice=practice
 }
 #sign(op,data){return sign(this.#key,op,data,now(),this.#practice)}
 #audit(r,service,owner,peer,stage='confirm'){
  return audit(r,service,owner,peer,stage,this.#practice)
 }
 async send(op,msg){validate(msg,op,this.key,this.#practice);return request(op,msg,this.#transport,this.#practice)}
 async publish(label,peer,{ttl=600,limit=1,listed=false}={}){
  const offer=this.#sign('publish',{label,peer,listed:+listed,limit,until:now()+ttl})
  const {service}=await this.send('publish',offer)
  must(service===ref(offer))
  return service
 }
 async lookup(service,provider){
  raw(provider)
  const {offer,remaining}=await this.send('lookup',this.#sign('lookup',{service}))
  const p=validate(offer,'publish',provider,this.#practice)
  must(ref(offer)===service&&p.peer===this.key&&now()<p.until)
  return {offer,remaining}
 }
 async call(service,provider,text){
  if(this.#practice)must(text===example.question,422)
  await this.lookup(service,provider)
  const m=this.#sign('call',{service,text})
  const {job}=await this.send('call',m)
  must(job===ref(m))
  return job
 }
 decisions(){return new DecisionClient(this.#key,this.#transport,this.#practice)}
 async serveOnce(service,peer,handler){
  return this.#serveOne(service,peer,handler,null)
 }
 async serveTracked(service,peer,handler,remember){
  must(typeof handler==='function'&&typeof remember==='function')
  return this.#serveOne(service,peer,handler,remember)
 }
 async #serveOne(service,peer,handler,remember){
  const {record}=await this.send('pull',this.#sign('pull',{service}))
  if(!record)return null
  const q=this.#audit(record,service,this.key,peer,'call'),job=ref(record.call)
  const claim=this.#sign('claim',{job})
  const {record:r}=await this.send('claim',claim)
  this.#audit(r,service,this.key,peer,'claim')
  must(ref(r.claim)===ref(claim)&&now()<r.offer.p.until)
  const active=()=>stillWorking(this.#key,job,claim,r.offer.p.until,this.#transport,this.#practice)
  if(remember)await active()
  const text=await handler(q.text,job)
  const answer=this.#sign('answer',{job,claim:ref(claim),text})
  if(remember){
   const saved=await remember(localTicket(this.#key,{...r,answer},service,peer,this.#practice))
   must(saved!==false,409)
   await active()
  }
  const result=await this.send('answer',answer)
  this.#audit(result.record,service,this.key,peer,'answer')
  must(ref(answer)===ref(result.record.answer))
  return job
 }
 async serve(service,peer,handler,{signal,interval=5000}={}){
  while(!signal?.aborted){
   try{await this.serveOnce(service,peer,handler)}
   catch(e){if(![429,500,502,503,504].includes(e.status)&&!(e instanceof TypeError||e.name==='TimeoutError'))throw e}
   await new Promise(resolve=>setTimeout(resolve,Math.max(interval,3000)))
  }
 }
 async finish(service,provider,job,judge){
  const {record:r,state}=await this.send('read',this.#sign('read',{job}))
  must(ref(r.call)===job)
  this.#audit(r,service,provider,this.key,'call')
  must(state!=='cancelled',409)
  if(!r.answer)return null
  const a=this.#audit(r,service,provider,this.key,'answer')
  if(r.confirm){this.#audit(r,service,provider,this.key);return r}
  const decision=await judge(a.text,r.call.p.text)
  const ack=this.#sign('confirm',{job,answer:ref(r.answer),decision})
  const {record}=await this.send('confirm',ack)
  this.#audit(record,service,provider,this.key)
  must(ref(record.confirm)===ref(ack))
  return record
 }
 cancel(job){return this.send('cancel',this.#sign('cancel',{job}))}
 async withdraw(service){
  const msg=this.#sign('withdraw',{service})
  const r=await this.send('withdraw',msg)
  must(r?.withdrawn===true&&r.service===service&&r.request===ref(msg),403)
  return r
 }
}
