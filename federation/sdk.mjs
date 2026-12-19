import {readFileSync} from 'node:fs'
import {ack,answered,request,verifyProof,check,must,now,ask} from './wire.mjs'
export const pins=JSON.parse(readFileSync(new URL('./pins.json',import.meta.url)))
export function direction(side,info=pins){
 must(['east','west'].includes(side))
 const a=info[side],b=info[side==='east'?'west':'east']
 return {a,b,link:info.link,args:[a.relay,b.relay,b.node,info.link]}
}
export function verify(t,info=pins){
 const side=t.q.p.a===info.east.relay?'east':'west'
 const {args}=direction(side,info)
 return verifyProof(t,...args)
}
export function client(key,side='east',transport=fetch,info=pins){
 const {a,b,link,args}=direction(side,info)
 const post=async(path,body)=>{
  const r=await transport(a.url+'/v1/'+path,{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(40000)})
  must(r.ok,r.status)
  const text=await r.text();must(text.length<7500)
  return JSON.parse(text)
 }
 return {
  create:()=>request(key,a.relay,b.relay,link),
  async start(q){
   must(ask(q,a.relay,b.relay,link).key===key.key)
   const t=await post('open',{q})
   must(answered(t,...args).id===q.p.id&&t.q.sig===q.sig)
   return t
  },
  async finish(t){
   const p=answered(t,...args)
   must(p.key===key.key)
   const response=ack(key,t)
   const proof=await post('confirm',{q:t.q,ack:response})
   must(verifyProof(proof,...args).id===p.id&&proof.ack.sig===response.sig)
   return proof
  }
 }
}
export function inspect(s,side,live=true,info=pins){
 const {a,args}=direction(side,info)
 const p=check(s,a.relay,'stats','at data')
 must(!live||Math.abs(p.at-now())<120)
 const result=JSON.parse(p.data)
 if(result.proof){
  const req=verifyProof(result.proof,...args)
  must(req.key===a.node)
 }
 return result
}

export function verifyBoth(pins,left,right){
 const {a,from,b,to,link}=pins
 must(new Set([a,from,b,to]).size===4)
 function one(s,x,y,n,m){
  const p=check(s,x,'stats','at data')
  const t=JSON.parse(p.data).proof
  const q=verifyProof(t,x,y,m,link)
  must(q.key===n&&p.at>=t.done.p.at-60)
  return q
 }
 const f=one(left,a,b,from,to),r=one(right,b,a,to,from)
 must(f.id!==r.id&&f.service===r.service)
 return {forward:f.id,reverse:r.id,service:f.service}
}
