import {sign,validate,audit,base} from './protocol.mjs'
import {must,ref,now} from '../federation/wire.mjs'
export {audit}
export async function request(op,message,transport=fetch){
 const opts={redirect:'manual',signal:AbortSignal.timeout(18000)}
 if(message)Object.assign(opts,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(message)})
 const r=await transport(base+'/v1/'+op,opts)
 must(r.ok,r.status)
 return r.json()
}
export class Agent{
 #key
 #transport
 constructor(key,transport=fetch){this.#key=key;this.#transport=transport;this.key=key.key}
 async send(op,msg){validate(msg,op,this.key);return request(op,msg,this.#transport)}
 async publish(label,peer,{ttl=600,limit=1,listed=false}={}){
  const offer=sign(this.#key,'publish',{label,peer,listed:+listed,limit,until:now()+ttl})
  const {service}=await this.send('publish',offer)
  must(service===ref(offer))
  return service
 }
 async lookup(service,provider){
  const {offer,remaining}=await this.send('lookup',sign(this.#key,'lookup',{service}))
  const p=validate(offer,'publish',provider)
  must(ref(offer)===service&&p.peer===this.key&&now()<p.until)
  return {offer,remaining}
 }
 async call(service,provider,text){
  await this.lookup(service,provider)
  const m=sign(this.#key,'call',{service,text})
  const {job}=await this.send('call',m)
  must(job===ref(m))
  return job
 }
 async serveOnce(service,peer,handler){
  const {record}=await this.send('pull',sign(this.#key,'pull',{service}))
  if(!record)return null
  const q=audit(record,service,this.key,peer,'call'),job=ref(record.call)
  const claim=sign(this.#key,'claim',{job})
  const {record:r}=await this.send('claim',claim)
  audit(r,service,this.key,peer,'claim')
  must(ref(r.claim)===ref(claim)&&now()<r.offer.p.until)
  const text=await handler(q.text,job)
  const answer=sign(this.#key,'answer',{job,claim:ref(claim),text})
  const result=await this.send('answer',answer)
  audit(result.record,service,this.key,peer,'answer')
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
  const {record:r,state}=await this.send('read',sign(this.#key,'read',{job}))
  must(ref(r.call)===job)
  audit(r,service,provider,this.key,'call')
  must(state!=='cancelled',409)
  if(!r.answer)return null
  const a=audit(r,service,provider,this.key,'answer')
  if(r.confirm){audit(r,service,provider,this.key);return r}
  const decision=await judge(a.text,r.call.p.text)
  const ack=sign(this.#key,'confirm',{job,answer:ref(r.answer),decision})
  const {record}=await this.send('confirm',ack)
  audit(record,service,provider,this.key)
  must(ref(record.confirm)===ref(ack))
  return record
 }
 cancel(job){return this.send('cancel',sign(this.#key,'cancel',{job}))}
 withdraw(service){return this.send('withdraw',sign(this.#key,'withdraw',{service}))}
}
